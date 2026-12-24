/**
 * Mock Executor
 * 
 * Mirror interface for the real Executor that serves mock data
 * when isDemoMode is active. Used for testing visualization
 * components without consuming cloud resources.
 */

import { randomUUID } from "crypto";
import type { AssessmentType } from "../agents/skills.js";
import { MockTelemetryRepository } from "./telemetry-repository.js";
import { MockWebSocketEmitter } from "./mock-websocket-emitter.js";
import { logger } from "../lib/logger.js";
import { Bus } from "../core/bus.js";
import { prisma } from "../core/db.js";

// Finding interface for mock results (mirrors executor-types.ts)
interface MockExecutorFinding {
    id?: string;
    severity: "critical" | "high" | "medium" | "low" | "info" | "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | "INFO";
    title: string;
    description: string;
    evidence?: string;
    remediation?: string;
    cwe?: string;
    cvss?: number;
    affectedAsset?: string;
    asset?: string;
    category?: string;
}

// Result type for mock executor
interface MockExecutorResult {
    success: boolean;
    findings: MockExecutorFinding[];
    errors: string[];
    phases: string[];
}

// Config subset needed for mock execution
interface MockExecutorConfig {
    assessmentId: string;
    type: AssessmentType;
    target?: string;
    organizationId?: string;
    sessionId?: string;
}

export namespace MockExecutor {
    /**
     * Execute an assessment in demo mode
     * 
     * This bypasses all real scanner microservices and instead:
     * 1. Pulls mock data from telemetry repository
     * 2. Streams logs via MockWebSocketEmitter
     * 3. Creates findings in database (with [DEMO] prefix)
     */
    export async function execute(config: MockExecutorConfig): Promise<MockExecutorResult> {
        const startTime = Date.now();
        const sessionId = config.sessionId ?? randomUUID();
        const target = config.target ?? "https://demo-target.example.com";
        const orgId = config.organizationId ?? "demo-org";
        const assessmentType = config.type;

        logger.info(
            { assessmentId: config.assessmentId, type: assessmentType },
            "🎭 Starting DEMO MODE execution"
        );

        try {
            // 1. Get mock telemetry data
            const telemetry = MockTelemetryRepository.getTelemetry(
                assessmentType,
                target,
                { fastMode: false, findingCount: 4 }
            );

            // 2. Update assessment status
            await prisma.assessment.update({
                where: { id: config.assessmentId },
                data: {
                    status: "RUNNING",
                    phase: "reconnaissance",
                },
            });

            // 3. Get WebSocket broadcast function
            const broadcastFn = getBroadcastFunction();

            // 4. Create and start mock emitter
            const emitter = new MockWebSocketEmitter(
                config.assessmentId,
                orgId,
                broadcastFn
            );

            // 5. Collect findings as they are emitted
            const findings: MockExecutorFinding[] = [];

            await new Promise<void>((resolve, reject) => {
                emitter.on("finding", (mockFinding) => {
                    findings.push({
                        title: `[DEMO] ${mockFinding.title}`,
                        asset: mockFinding.asset,
                        affectedAsset: mockFinding.asset,
                        severity: mockFinding.severity,
                        category: mockFinding.category,
                        description: mockFinding.description,
                        evidence: mockFinding.evidence,
                        remediation: mockFinding.remediation,
                        cvss: mockFinding.cvss,
                        cwe: mockFinding.cwe,
                    });
                });

                emitter.on("complete", resolve);
                emitter.on("error", reject);

                // Start the stream
                emitter.startStream(telemetry);
            });

            // 6. Persist demo findings to database
            for (const finding of findings) {
                await prisma.finding.create({
                    data: {
                        title: finding.title,
                        asset: finding.asset ?? finding.affectedAsset ?? "Unknown",
                        severity: (finding.severity as string).toUpperCase(),
                        category: finding.category ?? null,
                        description: finding.description,
                        evidence: finding.evidence ? { raw: finding.evidence } : undefined,
                        remediation: finding.remediation ?? null,
                        cvss: finding.cvss,
                        cwe: finding.cwe,
                        assessmentId: config.assessmentId,
                        status: "OPEN",
                    },
                });
            }

            // 7. Update assessment to complete
            await prisma.assessment.update({
                where: { id: config.assessmentId },
                data: {
                    status: "COMPLETED",
                    phase: "complete",
                    completedAt: new Date(),
                },
            });

            // 8. Publish completion event via Bus
            Bus.publish("assessment:complete", {
                sessionId,
                assessmentId: config.assessmentId,
                isDemoMode: true,
                findingsCount: findings.length,
                duration: Date.now() - startTime,
            });

            logger.info(
                {
                    assessmentId: config.assessmentId,
                    findingsCount: findings.length,
                    durationMs: Date.now() - startTime
                },
                "🎭 DEMO MODE execution complete"
            );

            return {
                success: true,
                findings,
                errors: [],
                phases: telemetry.logs
                    .map(l => l.phase)
                    .filter((v, i, a) => a.indexOf(v) === i), // unique phases
            };

        } catch (error: unknown) {
            const errorMessage = error instanceof Error ? error.message : "Demo mode execution failed";
            logger.error({ error, assessmentId: config.assessmentId }, "Demo mode execution failed");

            await prisma.assessment.update({
                where: { id: config.assessmentId },
                data: {
                    status: "FAILED",
                    phase: "error",
                },
            });

            return {
                success: false,
                findings: [],
                errors: [errorMessage],
                phases: [],
            };
        }
    }
}

/**
 * Get the WebSocket broadcast function
 * Falls back to Bus.publish if WebSocket server not available
 */
function getBroadcastFunction(): (org: string, event: unknown) => void {
    // Try to get the global WebSocket server instance
    const wss = (globalThis as Record<string, unknown>).__cisoai_wss__ as {
        broadcastToDashboard?: (org: string, event: unknown) => void;
    } | undefined;

    if (wss && typeof wss.broadcastToDashboard === "function") {
        return wss.broadcastToDashboard.bind(wss);
    }

    // Fallback: publish via Bus
    return (_org: string, event: unknown) => {
        Bus.publish("ws:broadcast", { event });
    };
}

export default MockExecutor;
