import { Worker, Job } from "bullmq";
import { Executor } from "../agents/executor.js";
import { type ExecutorConfig } from "../agents/executor-types.js";
import { redis, prisma } from "../core/db.js";
import { Bus, Events } from "../core/bus.js";
import { Tool } from "../agents/tool.js";
import { Skills } from "../agents/skills.js";
import { logger } from "../lib/logger.js";
import dotenv from "dotenv";

// V2 Agent System (multi-agent orchestration)
import { shouldUseAgentV2, runAssessmentV2 } from "../cisoai/bridge.js";
import { ingestAssessment } from "../cisoai/intelligence/rag.js";

dotenv.config();

const connection = {
    host: process.env.REDIS_HOST || "localhost",
    port: parseInt(process.env.REDIS_PORT || "6380"),
};

/**
 * Assessment Worker
 * Consumes jobs from the assessment-queue and executes them using the Executor.
 */
async function startWorker() {
    logger.info("Initializing CisoAI Worker systems");
    Bus.init();
    await Tool.registerAll();
    await Skills.init();

    logger.info({ connection }, "Assessment Worker starting");

    const worker = new Worker<ExecutorConfig>(
        "assessment-queue",
        async (job: Job<ExecutorConfig>) => {
            const { plan, target } = job.data;
            const isDemoMode = (job.data as any).isDemoMode ?? false;
            const assessmentId = (job.data as any).assessmentId ?? plan?.id;

            if (!target && !isDemoMode) {
                logger.warn({ jobId: job.id }, "Job missing target, skipping execution");
                return;
            }

            logger.info({
                jobId: job.id,
                assessmentId,
                target,
                isDemoMode
            }, isDemoMode ? "🎭 RECEIVED demo job" : "RECEIVED job");

            // Bridge local Bus events to global Redis channel
            const sessionId = assessmentId || plan?.id || job.id;
            const unsub = Bus.subscribeSession(sessionId!, async (msg) => {
                await redis.publish(`session-events:${sessionId}`, JSON.stringify(msg));
            });

            try {
                // Update status to IN_PROGRESS
                if (assessmentId) {
                    await prisma.assessment.update({
                        where: { id: assessmentId },
                        data: { status: "IN_PROGRESS" }
                    });
                }

                let result;

                // Demo mode takes precedence
                if (isDemoMode) {
                    logger.info({ assessmentId }, "🎭 Using demo mode executor");
                    result = await Executor.execute({
                        ...job.data,
                        assessmentId,
                        isDemoMode: true,
                        target: target || "https://demo-target.example.com",
                        interactive: false,
                        autoApproveRisk: "medium",
                    });
                }
                // Check if V2 agent system should be used
                else if (plan && shouldUseAgentV2(plan.objective?.type)) {
                    logger.info({ assessmentId: plan.id }, "Using V2 multi-agent system");

                    const v2Result = await runAssessmentV2(
                        assessmentId!,
                        plan.organizationId || "default-org",
                        target!,
                        [target!], // scope
                        plan.objective?.type || "external-vapt"
                    );

                    // Convert V2 result to V1 format for compatibility
                    result = {
                        success: v2Result.success,
                        planId: assessmentId!,
                        findings: [], // V2 persists findings directly
                        phasesCompleted: 6,
                        tasksCompleted: 0,
                        tasksSkipped: 0,
                        duration: 0,
                        errors: v2Result.success ? [] : [String((v2Result.summary as any)?.error)],
                        thinkingMode: "standard",
                    };
                } else {
                    logger.info({ assessmentId }, "Using V1 executor");
                    result = await Executor.execute(job.data);
                }

                logger.info({ jobId: job.id, findingsCount: result.findings?.length ?? 0, isDemoMode }, "Job completed");

                // Update status to COMPLETED
                if (assessmentId) {
                    await prisma.assessment.update({
                        where: { id: assessmentId },
                        data: { status: "COMPLETED", completedAt: new Date() }
                    });

                    // =================================================================
                    // RAG AUTO-INGESTION
                    // =================================================================
                    try {
                        const fullAssessment = await prisma.assessment.findUnique({
                            where: { id: assessmentId },
                            include: { findings: true }
                        });

                        if (fullAssessment && fullAssessment.findings.length > 0) {
                            logger.info({ assessmentId }, "🚀 Triggering automatic RAG ingestion");
                            await ingestAssessment(
                                {
                                    id: fullAssessment.id,
                                    title: fullAssessment.name || `Assessment ${fullAssessment.id}`,
                                    type: fullAssessment.type,
                                    target: fullAssessment.target,
                                    summary: (fullAssessment.plan as any)?.objective?.description,
                                    completedAt: fullAssessment.completedAt || undefined,
                                },
                                fullAssessment.findings.map((f: any) => ({
                                    id: f.id,
                                    title: f.title,
                                    description: f.description,
                                    severity: f.severity.toLowerCase(),
                                    evidence: typeof f.evidence === "string" ? f.evidence : JSON.stringify(f.evidence),
                                    remediation: f.remediation || undefined,
                                    asset: f.asset,
                                })),
                                fullAssessment.organizationId
                            );
                            logger.info({ assessmentId }, "✅ RAG ingestion complete");
                        }
                    } catch (ragErr) {
                        logger.error({ ragErr, assessmentId }, "⚠️ RAG auto-ingestion failed (continuing)");
                        // Don't fail the job if RAG fails
                    }
                    // =================================================================

                    // Publish completion event to SSE stream
                    await redis.publish(`session-events:${assessmentId}`, JSON.stringify({
                        topic: "agent:complete",
                        data: {
                            sessionId: assessmentId,
                            planId: assessmentId,
                            status: "COMPLETED",
                            findingsCount: result.findings.length,
                            phasesCompleted: result.phasesCompleted,
                            duration: result.duration
                        },
                        timestamp: new Date().toISOString()
                    }));
                    logger.info({ assessmentId }, "Published completion event");
                }

                return result;
            } catch (error: any) {
                logger.error({ jobId: job.id, error: error.message }, "Job failed");

                // Update status to FAILED
                if (assessmentId) {
                    try {
                        await prisma.assessment.update({
                            where: { id: assessmentId },
                            data: { status: "FAILED" }
                        });
                    } catch (dbErr) {
                        logger.error({ err: dbErr }, "Failed to update assessment status to FAILED");
                    }

                    await redis.publish(`session-events:${assessmentId}`, JSON.stringify({
                        topic: Events.AGENT_ERROR,
                        data: { sessionId: assessmentId, message: error.message },
                        timestamp: new Date().toISOString()
                    }));
                }
                throw error;
            } finally {
                unsub();
            }
        },
        { connection, concurrency: 5 }
    );

    worker.on("completed", (job) => {
        logger.info({ jobId: job.id }, "Job has completed");
    });

    worker.on("failed", (job, err) => {
        logger.warn({ jobId: job?.id, error: err.message }, "Job failed");
    });

    // Graceful shutdown handler
    let isShuttingDown = false;
    const shutdown = async (signal: string) => {
        if (isShuttingDown) return;
        isShuttingDown = true;
        logger.info({ signal }, "Shutting down gracefully");

        // Give worker 5 seconds to close gracefully
        const forceExitTimeout = setTimeout(() => {
            logger.warn("Force exiting after timeout");
            process.exit(0);
        }, 5000);

        try {
            await worker.close();
            clearTimeout(forceExitTimeout);
            logger.info("Worker closed gracefully");
            process.exit(0);
        } catch (err) {
            logger.error({ err }, "Error during shutdown");
            clearTimeout(forceExitTimeout);
            process.exit(1);
        }
    };

    process.on("SIGINT", () => shutdown("SIGINT"));
    process.on("SIGTERM", () => shutdown("SIGTERM"));
}

startWorker().catch(err => {
    logger.fatal({ err }, "Failed to start worker");
    process.exit(1);
});




