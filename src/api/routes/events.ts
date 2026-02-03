/**
 * Events API Routes
 * 
 * Real-time security events and threat feed
 */

import { Hono } from "hono";
import { prisma } from "../../core/db.js";
import { logger } from "../../lib/logger.js";
import { getUser, sendError, type AuthUser } from "./_shared.js";

declare module 'hono' {
    interface ContextVariableMap {
        user: AuthUser;
    }
}

const events = new Hono();

// =============================================================================
// Routes
// =============================================================================

/**
 * Get recent threat events for dashboard feed
 * GET /api/events/threats?limit=10
 */
events.get("/threats", async (c) => {
    const user = getUser(c);
    const orgId = user.organizationId;
    const limit = parseInt(c.req.query("limit") || "10");

    try {
        // Fetch recent findings (last 24 hours) as threat events
        const recentFindings = await prisma.finding.findMany({
            where: {
                assessment: { organizationId: orgId },
                createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) }
            },
            orderBy: { createdAt: "desc" },
            take: Math.min(limit, 50),
            select: {
                id: true,
                title: true,
                severity: true,
                asset: true,
                createdAt: true
            }
        });

        // Fetch recent assessment activities
        const recentAssessments = await prisma.assessment.findMany({
            where: {
                organizationId: orgId,
                updatedAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) }
            },
            orderBy: { updatedAt: "desc" },
            take: 5,
            select: {
                id: true,
                name: true,
                status: true,
                target: true,
                updatedAt: true,
                createdAt: true
            }
        });

        // Convert to unified event format
        const findingEvents = recentFindings.map(f => ({
            id: `finding-${f.id}`,
            timestamp: f.createdAt.toISOString(),
            severity: f.severity.toLowerCase() as "critical" | "high" | "medium" | "low" | "info",
            message: `${f.severity} finding: ${f.title}`,
            source: f.asset || "Unknown Asset"
        }));

        const assessmentEvents = recentAssessments.map(a => ({
            id: `assessment-${a.id}`,
            timestamp: a.updatedAt.toISOString(),
            severity: a.status === "IN_PROGRESS" ? "info" as const : "low" as const,
            message: a.status === "IN_PROGRESS"
                ? `Scan in progress: ${a.name}`
                : `${a.status}: ${a.name}`,
            source: a.target
        }));

        // Combine and sort by timestamp
        const allEvents = [...findingEvents, ...assessmentEvents]
            .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
            .slice(0, limit);

        return c.json(allEvents);
    } catch (err) {
        logger.error({ err }, "Failed to fetch threat events");
        return sendError(c, 500, "DATABASE_ERROR", "Failed to fetch threat events");
    }
});

export default events;





