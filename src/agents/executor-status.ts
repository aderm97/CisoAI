import { redis } from "../core/db.js";
import { Bus, Events } from "../core/bus.js";
import { type AssessmentStatus } from "./executor-types.js";
import { PAUSE_CHECK_INTERVAL_MS } from "./executor-config.js";
import { logIntelligence } from "./executor-utils.js";

/**
 * Check current assessment status from Redis
 */
export async function checkAssessmentStatus(planId: string): Promise<{
    status: AssessmentStatus;
    action: "continue" | "pause" | "stop";
}> {
    const status = await redis.get(`assessment:status:${planId}`) as AssessmentStatus | null;

    switch (status) {
        case "STOPPED": return { status, action: "stop" };
        case "PAUSED": return { status, action: "pause" };
        case "COMPLETED": return { status, action: "stop" };
        default: return { status: status || "RUNNING", action: "continue" };
    }
}

/**
 * Wait for assessment to resume (PLAY functionality)
 */
export async function waitForResume(planId: string, sessionId: string): Promise<boolean> {
    let loggedPause = false;

    while (true) {
        const { action, status: _status } = await checkAssessmentStatus(planId);

        if (action === "continue") {
            if (loggedPause) {
                await logIntelligence(sessionId, "▶️ Assessment resumed", "info");
            }
            return true;
        }

        if (action === "stop") {
            await logIntelligence(sessionId, "🛑 Assessment stopped during pause", "info");
            return false;
        }

        if (!loggedPause) {
            loggedPause = true;
            Bus.publish(Events.PROCESSING_UPDATE, {
                sessionId,
                status: "PAUSED",
                message: "Assessment paused - waiting for operator"
            });
        }

        await new Promise(r => setTimeout(r, PAUSE_CHECK_INTERVAL_MS));
    }
}

export function shouldRequireApproval(
    taskRisk: "low" | "medium" | "high",
    autoApproveRisk: "none" | "low" | "medium"
): boolean {
    if (autoApproveRisk === "none") return true;
    const levels = { low: 0, medium: 1, high: 2 };
    const threshold = levels[autoApproveRisk];
    const current = levels[taskRisk];
    return current > threshold;
}
