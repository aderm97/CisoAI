import { Hono } from "hono";
import { randomUUID } from "crypto";
import { logger } from "../../lib/logger.js";
import { prisma, redis, publishToFeed } from "../../core/db.js";
import { Events } from "../../core/bus.js";
import { Planner, type AssessmentObjective } from "../../agents/planner.js";
import { Permission } from "../../agents/permission.js";
import { rateLimit } from "../middleware/ratelimit.js";
import { requireRole } from "../middleware/auth.js";
import { AssessmentPlanSchema } from "../../lib/validation.js";
import { getUser, verifyAssessmentOwnership } from "./_shared.js";

const assessmentsOps = new Hono();

function inferAssetType(assessmentType: string): string {
    const typeMap: Record<string, string> = {
        "external-vapt": "network-device",
        "internal-vapt": "network-device",
        "web-app-pentest": "web-app",
        "api-security": "api",
        "threat-model": "generic",
        "red-team": "windows-ad",
    };
    return typeMap[assessmentType] || "generic";
}

assessmentsOps.post("/assessment/plan", rateLimit({ maxRequests: 10, windowSeconds: 60, keyPrefix: "rl:plan:" }), async (c) => {
    const rawBody = await c.req.json();
    const result = AssessmentPlanSchema.safeParse(rawBody);
    if (!result.success) return c.json({ error: "Invalid input", details: result.error.errors }, 400);
    const body = result.data as AssessmentObjective;
    const sessionId = c.req.header("x-session-id") || randomUUID();
    const user = getUser(c);

    try {
        const plan = await Planner.createPlan(sessionId, body);
        let assetId: string | null = null;
        try {
            let asset = await prisma.asset.findFirst({ where: { target: plan.objective.target, organizationId: user.organizationId } });
            if (!asset) {
                asset = await prisma.asset.create({ data: { name: plan.objective.name || `Asset: ${plan.objective.target}`, target: plan.objective.target, type: inferAssetType(plan.objective.type), environment: "production", organizationId: user.organizationId } });
                try {
                    const { initializeAssetThreatModel } = await import("../../cisoai/mitre/selector.js");
                    await initializeAssetThreatModel(asset.id, { assetType: asset.type, target: asset.target, environment: asset.environment || "production" });
                } catch (ttpErr) { logger.error({ ttpErr, assetId: asset.id }, "Failed to initialize MITRE threat model"); }
            }
            assetId = asset.id;
        } catch (assetErr) { logger.error({ assetErr }, "Auto-asset creation failed"); }

        const assessment = await prisma.assessment.create({
            data: {
                id: plan.id,
                target: plan.objective.target,
                name: plan.objective.name || `Scan: ${plan.objective.target}`,
                type: plan.objective.type,
                status: "PENDING",
                organizationId: user.organizationId,
                assetId: assetId,
                isDemoMode: body.isDemoMode ?? false,
                plan: plan as any
            }
        });
        await publishToFeed(assessment.id, { type: "SCAN", title: "Assessment Plan Created", description: `Plan ready for ${assessment.target}.`, department: "Strategic Planning", impact: "LOW" });
        return c.json({ planId: assessment.id, sessionId, phases: plan.phases.length, riskLevel: plan.riskLevel, status: assessment.status, assetId });
    } catch (error) { logger.error({ error }, "Plan creation error"); return c.json({ error: (error as any).message }, 500); }
});

assessmentsOps.post("/assessment/:id/pause", async (c) => {
    const id = c.req.param("id");
    const user = getUser(c);
    if (!(await verifyAssessmentOwnership(id, user.organizationId))) return c.json({ error: "Denied" }, 404);
    await redis.set(`assessment:status:${id}`, "PAUSED");
    await redis.publish(`session-events:${id}`, JSON.stringify({ topic: Events.PROCESSING_UPDATE, data: { sessionId: id, status: "PAUSED" } }));
    return c.json({ status: "paused" });
});

assessmentsOps.post("/assessment/:id/resume", async (c) => {
    const id = c.req.param("id");
    const user = getUser(c);
    if (!(await verifyAssessmentOwnership(id, user.organizationId))) return c.json({ error: "Denied" }, 404);
    await redis.del(`assessment:status:${id}`);
    await redis.publish(`session-events:${id}`, JSON.stringify({ topic: Events.PROCESSING_UPDATE, data: { sessionId: id, status: "RESUMING" } }));
    return c.json({ status: "resumed" });
});

assessmentsOps.post("/assessment/:id/stop", async (c) => {
    const id = c.req.param("id");
    const user = getUser(c);
    if (!(await verifyAssessmentOwnership(id, user.organizationId))) return c.json({ error: "Denied" }, 404);
    await redis.set(`assessment:status:${id}`, "STOPPED");
    await prisma.assessment.update({ where: { id }, data: { status: "STOPPED" } });
    await redis.publish(`session-events:${id}`, JSON.stringify({ topic: Events.PROCESSING_UPDATE, data: { sessionId: id, status: "STOPPED" } }));
    return c.json({ status: "stopped" });
});

assessmentsOps.post("/approval/:id", rateLimit({ maxRequests: 5, windowSeconds: 60, keyPrefix: "rl:approval:" }), requireRole(["MANAGER", "ADMIN"]), async (c) => {
    const approvalId = c.req.param("id");
    const { approved } = await c.req.json<{ approved: boolean }>();
    if (approved) Permission.approve(approvalId, "Human Operator");
    else Permission.deny(approvalId, "Human Denied");
    return c.json({ status: "ok", approved });
});

// =============================================================================
// POST /assessment/:id/start - Start assessment execution
// =============================================================================

assessmentsOps.post("/assessment/:id/start", async (c) => {
    const id = c.req.param("id");
    const user = getUser(c);
    const body = await c.req.json().catch(() => ({})) as { isDemoMode?: boolean };
    const isDemoMode = body.isDemoMode ?? false;

    try {
        // Verify assessment exists and ownership
        const assessment = await prisma.assessment.findFirst({
            where: { id, organizationId: user.organizationId }
        });

        if (!assessment) {
            return c.json({ error: "Assessment not found" }, 404);
        }

        if (assessment.status === "RUNNING") {
            return c.json({ error: "Assessment is already running" }, 400);
        }

        // Update status to RUNNING
        await prisma.assessment.update({
            where: { id },
            data: { status: "RUNNING", phase: "initialization" }
        });

        // Import queue and add job
        const { assessmentQueue } = await import("../../core/queue.js");

        const job = await assessmentQueue.add(
            isDemoMode ? "demo-assessment" : "assessment-execution",
            {
                assessmentId: id,
                target: assessment.target,
                type: assessment.type,
                organizationId: user.organizationId,
                createdById: user.id,
                isDemoMode,
                plan: assessment.plan,
            } as any,
            { priority: isDemoMode ? 10 : 1 }
        );

        logger.info({ assessmentId: id, jobId: job.id, isDemoMode }, "Assessment execution queued");

        await publishToFeed(id, {
            type: "SCAN",
            title: isDemoMode ? "Demo Assessment Started" : "Assessment Started",
            description: `${isDemoMode ? "[DEMO] " : ""}Assessment execution initiated for ${assessment.target}`,
            department: "Security Operations",
            impact: "MEDIUM"
        });

        return c.json({
            success: true,
            assessmentId: id,
            jobId: job.id,
            isDemoMode,
            status: "RUNNING"
        });

    } catch (error) {
        logger.error({ error, id }, "Failed to start assessment");
        return c.json({ error: (error as any).message }, 500);
    }
});

export default assessmentsOps;
