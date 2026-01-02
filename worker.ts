import { Worker, Job } from "bullmq";
import { Executor, type ExecutorConfig } from "./executor.js";
import { redis, prisma } from "./db.js";
import { Bus, Events } from "./bus.js";
import { Tool } from "./tool.js";
import { Skills } from "./skills.js";
import dotenv from "dotenv";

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
    console.log("🚀 Initializing CisoAI Worker systems...");
    Bus.init();
    await Tool.registerAll();
    await Skills.init();

    console.log(`👷 Assessment Worker starting with connection: ${JSON.stringify(connection)}`);

    const worker = new Worker<ExecutorConfig>(
        "assessment-queue",
        async (job: Job<ExecutorConfig>) => {
            const { sessionId, plan, target } = job.data;

            console.log(`[Worker] 📥 RECEIVED job ${job.id} for assessment ${plan.id} (Target: ${target})`);

            // Bridge local Bus events to global Redis channel using plan.id (assessmentId)
            // This allows the API server to pick up progress events and send them via SSE
            const unsub = Bus.subscribeSession(plan.id, async (msg) => {
                await redis.publish(`session-events:${plan.id}`, JSON.stringify(msg));
            });

            try {
                // Update status to IN_PROGRESS
                await prisma.assessment.update({
                    where: { id: plan.id },
                    data: { status: "IN_PROGRESS" }
                });

                const result = await Executor.execute(job.data);
                console.log(`[Worker] Job ${job.id} completed. Findings: ${result.findings.length}`);

                // Update status to COMPLETED
                await prisma.assessment.update({
                    where: { id: plan.id },
                    data: { status: "COMPLETED" }
                });

                // Publish completion event to SSE stream
                await redis.publish(`session-events:${plan.id}`, JSON.stringify({
                    topic: "agent:complete",
                    data: {
                        sessionId: plan.id,
                        planId: plan.id,
                        status: "COMPLETED",
                        findingsCount: result.findings.length,
                        phasesCompleted: result.phasesCompleted,
                        duration: result.duration
                    },
                    timestamp: new Date().toISOString()
                }));
                console.log(`[Worker] Published completion event for assessment: ${plan.id}`);

                return result;
            } catch (error: any) {
                console.error(`[Worker] Job ${job.id} failed:`, error);

                // Update status to FAILED
                try {
                    await prisma.assessment.update({
                        where: { id: plan.id },
                        data: { status: "FAILED" }
                    });
                } catch (dbErr) {
                    console.error("[Worker] Failed to update assessment status to FAILED:", dbErr);
                }

                await redis.publish(`session-events:${plan.id}`, JSON.stringify({
                    topic: Events.AGENT_ERROR,
                    data: { sessionId: plan.id, message: error.message },
                    timestamp: new Date().toISOString()
                }));
                throw error;
            } finally {
                unsub();
            }
        },
        { connection, concurrency: 5 }
    );

    worker.on("completed", (job) => {
        console.log(`[Worker] Job ${job.id} has completed!`);
    });

    worker.on("failed", (job, err) => {
        console.log(`[Worker] Job ${job?.id} has failed with ${err.message}`);
    });

    // Graceful shutdown handler
    let isShuttingDown = false;
    const shutdown = async (signal: string) => {
        if (isShuttingDown) return;
        isShuttingDown = true;
        console.log(`\n[Worker] ⏳ Received ${signal}, shutting down gracefully...`);

        // Give worker 5 seconds to close gracefully
        const forceExitTimeout = setTimeout(() => {
            console.log("[Worker] ⚠️ Force exiting after timeout");
            process.exit(0);
        }, 5000);

        try {
            await worker.close();
            clearTimeout(forceExitTimeout);
            console.log("[Worker] ✅ Worker closed gracefully");
            process.exit(0);
        } catch (err) {
            console.error("[Worker] Error during shutdown:", err);
            clearTimeout(forceExitTimeout);
            process.exit(1);
        }
    };

    process.on("SIGINT", () => shutdown("SIGINT"));
    process.on("SIGTERM", () => shutdown("SIGTERM"));
}

startWorker().catch(err => {
    console.error("🔥 Failed to start worker:", err);
    process.exit(1);
});
