/**
 * Assessments API Routes
 * 
 * Main entry point for assessment routes, routing to specialized modules.
 */

import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { logger } from "../../lib/logger.js";
import { prisma, safeSubscribe } from "../../core/db.js";
import { Events } from "../../core/bus.js";
import { enqueueAssessment } from "../../core/queue.js";
import { verifyAuth } from "../middleware/auth.js";
import {
    getUser,
    verifyAssessmentOwnership,
    activeClients,
    type AuthUser,
    type SSEClient
} from "./_shared.js";

import assessmentsList from "./assessments-list.js";
import assessmentsOps from "./assessments-ops.js";
import assessmentsReports from "./assessments-reports.js";

declare module 'hono' {
    interface ContextVariableMap {
        user: AuthUser;
    }
}

const assessments = new Hono();

// Route to specialized modules
assessments.route("/", assessmentsList);
assessments.route("/", assessmentsOps);
assessments.route("/", assessmentsReports);

/**
 * Execute assessment with SSE streaming
 * GET /api/assessment/execute/:planId
 */
assessments.get("/assessment/execute/:planId", verifyAuth, async (c) => {
    const planId = c.req.param("planId");
    const scanIntensity = c.req.query("intensity") as any;
    const user = getUser(c);

    if (!(await verifyAssessmentOwnership(planId, user.organizationId))) {
        return c.json({ error: "Forbidden" }, 403);
    }

    const assessment = await prisma.assessment.findUnique({
        where: { id: planId },
        include: { organization: true, findings: true }
    });

    if (!assessment) return c.json({ error: "Not found" }, 404);

    return streamSSE(c, async (stream) => {
        const sendEvent = (event: string, data: unknown) => {
            stream.writeSSE({ event, data: JSON.stringify(data) });
        };

        const unsubscribers: (() => void)[] = [];

        // Register client mapping
        const client: SSEClient = { sessionId: planId, send: sendEvent };
        if (!activeClients.has(planId)) activeClients.set(planId, []);
        activeClients.get(planId)!.push(client);

        // Subscription logic
        const unsubSession = safeSubscribe(`session-events:${planId}`, (msg) => {
            const topicToEvent: any = { [Events.PLAN_PHASE_START]: "phase:started", [Events.PLAN_PHASE_COMPLETE]: "phase:completed", [Events.AGENT_TOOL_CALL]: "agent:tool_call", [Events.AGENT_TOOL_RESULT]: "agent:tool_output", [Events.FINDING_DISCOVERED]: "finding:discovered", [Events.HEARTBEAT]: "heartbeat", [Events.AGENT_COMPLETE]: "assessment:completed", [Events.AGENT_ERROR]: "error", [Events.APPROVAL_REQUIRED]: "approval:required" };
            const m = JSON.parse(msg);
            if (topicToEvent[m.topic]) sendEvent(topicToEvent[m.topic], m.data);
        });
        unsubscribers.push(unsubSession);

        const unsubFeed = safeSubscribe("security-feed", (msg) => sendEvent("feed:item", JSON.parse(msg)));
        unsubscribers.push(unsubFeed);

        // Execution logic
        try {
            if (assessment.status === "COMPLETED") {
                for (const f of assessment.findings) sendEvent("finding:discovered", f);
                sendEvent("assessment:completed", { planId, findingsCount: assessment.findings.length, isPlayback: true });
                await stream.close();
                return;
            }

            await enqueueAssessment({
                sessionId: planId,
                plan: assessment.plan as any,
                target: assessment.target,
                interactive: true,
                autoApproveRisk: "medium",
                scanIntensity: scanIntensity || "balanced"
            });
        } catch (err) { logger.error({ err }, "Execution trigger failed"); }

        try { while (!stream.closed) await new Promise(r => setTimeout(r, 1000)); }
        finally { unsubscribers.forEach(u => u()); }
    });
});

export default assessments;
