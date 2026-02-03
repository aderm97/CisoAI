
import { Hono } from "hono";
import { prisma, publishToFeed } from "../../core/db.js";
import { getUser, sendError, type AuthUser } from "./_shared.js";
import { logger } from "../../lib/logger.js";
import { runAssessmentV2 } from "../../cisoai/bridge.js";

declare module 'hono' {
    interface ContextVariableMap {
        user: AuthUser;
    }
}

const revalidation = new Hono();

/**
 * List findings for revalidation
 */
revalidation.get("/findings", async (c) => {
    const user = getUser(c);

    try {
        const findings = await prisma.finding.findMany({
            where: {
                assessment: { organizationId: user.organizationId },
                status: { in: ["OPEN", "CONFIRMED"] }
            },
            include: {
                assessment: {
                    select: { id: true, name: true, target: true }
                },
                assignedTo: {
                    select: { id: true, name: true, email: true }
                },
                attachments: true
            },
            orderBy: { createdAt: "desc" }
        });

        return c.json(findings);
    } catch (err) {
        logger.error({ err }, "Error listing revalidation findings");
        return sendError(c, 500, "DATABASE_ERROR", "Failed to list findings");
    }
});

/**
 * Triage a finding
 */
revalidation.post("/findings/:id/triage", async (c) => {
    const id = c.req.param("id");
    const user = getUser(c);
    const body = await c.req.json<{ triageStatus: string, assignedToId?: string }>();

    try {
        const updated = await prisma.finding.updateMany({
            where: {
                id,
                assessment: { organizationId: user.organizationId }
            },
            data: {
                triageStatus: body.triageStatus,
                assignedToId: body.assignedToId,
                status: body.triageStatus === "CONFIRMED" ? "CONFIRMED" :
                    body.triageStatus === "FALSE_POSITIVE" ? "FALSE_POSITIVE" : "OPEN"
            }
        });

        if (updated.count === 0) {
            return sendError(c, 404, "FINDING_NOT_FOUND", "Finding not found or denied");
        }

        const finding = await prisma.finding.findUnique({
            where: { id },
            include: { assessment: true }
        });

        if (finding) {
            await publishToFeed(finding.assessmentId, {
                type: "REMEDIATION",
                title: `Finding Triaged: ${finding.title}`,
                description: `Triage status: ${body.triageStatus}. Assigned to: ${body.assignedToId || 'Unassigned'}`,
                department: "Security Ops",
                impact: "LOW"
            });
        }

        return c.json({ success: true, triageStatus: body.triageStatus });
    } catch (err) {
        logger.error({ err, id }, "Error triaging finding");
        return sendError(c, 500, "DATABASE_ERROR", "Failed to triage finding");
    }
});

/**
 * Close a finding
 */
revalidation.post("/findings/:id/close", async (c) => {
    const id = c.req.param("id");
    const user = getUser(c);
    const body = await c.req.json<{ closureReason: string, closureJustification: string }>();

    try {
        const finding = await prisma.finding.findFirst({
            where: {
                id,
                assessment: { organizationId: user.organizationId }
            }
        });

        if (!finding) {
            return sendError(c, 404, "FINDING_NOT_FOUND", "Finding not found or denied");
        }

        const updated = await prisma.finding.update({
            where: { id },
            data: {
                status: "CLOSED",
                resolvedAt: new Date(),
                closureReason: body.closureReason,
                closureJustification: body.closureJustification
            },
            include: { assessment: true }
        });

        await publishToFeed(updated.assessmentId, {
            type: "REMEDIATION",
            title: `Finding Closed: ${updated.title}`,
            description: `Reason: ${body.closureReason}. Justification: ${body.closureJustification.substring(0, 50)}...`,
            department: "Compliance",
            impact: "LOW"
        });

        return c.json(updated);
    } catch (err) {
        logger.error({ err, id }, "Error closing finding");
        return sendError(c, 500, "DATABASE_ERROR", "Failed to close finding");
    }
});

/**
 * Start intelligent retest
 */
revalidation.post("/findings/:id/retest", async (c) => {
    const id = c.req.param("id");
    const user = getUser(c);

    try {
        const finding = await prisma.finding.findFirst({
            where: {
                id,
                assessment: { organizationId: user.organizationId }
            },
            include: { assessment: true }
        });

        if (!finding) {
            return sendError(c, 404, "FINDING_NOT_FOUND", "Finding not found or denied");
        }

        // Logic for intelligent retest using V2 agent system
        // We trigger a "revalidation" scan type
        const v2Result = await runAssessmentV2(
            finding.assessmentId,
            user.organizationId,
            finding.assessment.target,
            [finding.asset],
            "revalidation" // Pass special type for revalidation
        );

        return c.json({
            success: v2Result.success,
            message: "Revalidation scan initiated",
            summary: v2Result.summary
        });
    } catch (err) {
        logger.error({ err, id }, "Error starting retest");
        return sendError(c, 500, "RETEST_ERROR", "Failed to start retest");
    }
});

export default revalidation;





