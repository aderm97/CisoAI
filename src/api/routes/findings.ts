/**
 * Findings API Routes
 * 
 * Finding CRUD, triage, and export operations
 * All endpoints check user's organization for IDOR prevention
 */

import { Hono } from "hono";
import { prisma, publishToFeed } from "../../core/db.js";
import { IntegrationManager } from "../../integrations/manager.js";
import { getUser, getPagination, sendError, ApiError, type AuthUser } from "./_shared.js";
import { logger } from "../../lib/logger.js";

declare module 'hono' {
    interface ContextVariableMap {
        user: AuthUser;
    }
}

const findings = new Hono();

// =============================================================================
// Routes
// =============================================================================

/**
 * List findings for user's organization
 * GET /api/findings
 * Query params: severity, status, limit, offset
 */
findings.get("/", async (c) => {
    const user = getUser(c);
    const { limit, offset } = getPagination(c);
    const severity = c.req.query("severity")?.split(",");
    const status = c.req.query("status");

    const where: any = {
        assessment: { organizationId: user.organizationId }
    };

    if (severity?.length) {
        where.severity = { in: severity };
    }
    if (status) {
        where.status = status;
    }

    try {
        const [findings, total] = await Promise.all([
            prisma.finding.findMany({
                where,
                orderBy: { createdAt: "desc" },
                take: limit,
                skip: offset,
                include: {
                    assessment: {
                        select: { id: true, name: true, target: true }
                    }
                }
            }),
            prisma.finding.count({ where })
        ]);

        return c.json({ findings, total, limit, offset });
    } catch (err) {
        logger.error({ err }, "Error listing findings");
        return sendError(c, 500, "DATABASE_ERROR", "Failed to list findings");
    }
});

/**
 * Get single finding
 * GET /api/findings/:id
 * SECURITY: Verify organization ownership
 */
findings.get("/:id", async (c) => {
    const id = c.req.param("id");
    const user = getUser(c);

    try {
        const finding = await prisma.finding.findFirst({
            where: {
                id,
                assessment: { organizationId: user.organizationId }
            },
            include: {
                assessment: {
                    select: { id: true, name: true, target: true }
                }
            }
        });

        if (!finding) {
            throw new ApiError(404, "FINDING_NOT_FOUND", "Finding not found");
        }

        return c.json(finding);
    } catch (err) {
        if (err instanceof ApiError) throw err;
        logger.error({ err, id }, "Error fetching finding");
        return sendError(c, 500, "DATABASE_ERROR", "Failed to retrieve finding");
    }
});

/**
 * Update finding (triage)
 * PUT /api/findings/:id
 * SECURITY: Verify ownership, whitelist fields
 */
findings.put("/:id", async (c) => {
    const id = c.req.param("id");
    const user = getUser(c);

    try {
        const body = await c.req.json();

        // IDOR Prevention
        const finding = await prisma.finding.findFirst({
            where: {
                id,
                assessment: { organizationId: user.organizationId }
            },
            include: { assessment: true }
        });

        if (!finding) {
            throw new ApiError(404, "FINDING_NOT_FOUND", "Finding not found");
        }

        // Input Validation: Only allow valid status values
        const VALID_STATUSES = ["OPEN", "CONFIRMED", "FALSE_POSITIVE", "FIXED", "ACCEPTED"];
        if (body.status && !VALID_STATUSES.includes(body.status)) {
            throw new ApiError(400, "INVALID_STATUS", "Invalid finding status", { validStatuses: VALID_STATUSES });
        }

        // Mass Assignment Prevention: Whitelist fields
        const updated = await prisma.finding.update({
            where: { id },
            data: {
                status: body.status,
                remediation: body.remediation,
                triageNote: body.triageNote
            },
            include: { assessment: true }
        });

        // Notify via feed
        await publishToFeed(updated.assessmentId, {
            type: "REMEDIATION",
            title: `Finding Triaged: ${updated.title}`,
            description: `Status updated to ${body.status} for ${(updated as any).assessment.target}`,
            department: "Security Ops",
            impact: "LOW",
            metadata: { findingId: updated.id, status: body.status }
        });

        return c.json(updated);
    } catch (err) {
        if (err instanceof ApiError) throw err;
        logger.error({ err, id }, "Error updating finding");
        return sendError(c, 500, "DATABASE_ERROR", "Failed to update finding");
    }
});

/**
 * Export finding to integrations (Jira, ServiceNow)
 * POST /api/findings/:id/export
 */
findings.post("/:id/export", async (c) => {
    const id = c.req.param("id");
    const user = getUser(c);

    try {
        const body = await c.req.json();
        const { providerId } = body;

        const finding = await prisma.finding.findFirst({
            where: {
                id,
                assessment: { organizationId: user.organizationId }
            },
            include: { assessment: true }
        });

        if (!finding) {
            throw new ApiError(404, "FINDING_NOT_FOUND", "Finding not found");
        }

        if (!providerId) {
            throw new ApiError(400, "MISSING_PROVIDER", "Integration provider ID is required");
        }

        const externalId = await IntegrationManager.exportFinding(providerId, finding as any);

        return c.json({
            success: true,
            externalId,
            message: `Finding exported successfully to ${providerId}`
        });
    } catch (err) {
        if (err instanceof ApiError) throw err;
        logger.error({ err, id }, "Error exporting finding");
        return sendError(c, 500, "EXPORT_ERROR", "Failed to export finding to external system");
    }
});

export default findings;





