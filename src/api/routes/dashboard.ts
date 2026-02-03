/**
 * Dashboard API Routes
 * 
 * Dashboard statistics and report generation
 */

import { Hono } from "hono";
import { prisma } from "../../core/db.js";
import { logger } from "../../lib/logger.js";
import { getUser, verifyAssessmentOwnership, ApiError, sendError, type AuthUser } from "./_shared.js";

declare module 'hono' {
    interface ContextVariableMap {
        user: AuthUser;
    }
}

const dashboard = new Hono();

// =============================================================================
// Routes
// =============================================================================

/**
 * Get dashboard statistics
 * GET /api/dashboard/stats
 * Returns aggregated stats for user's organization
 */
dashboard.get("/stats", async (c) => {
    const user = getUser(c);
    const orgId = user.organizationId;

    try {
        const [
            totalAssessments,
            inProgressAssessments,
            totalFindings,
            criticalFindings,
            totalAssets,
            allAssessments
        ] = await Promise.all([
            prisma.assessment.count({ where: { organizationId: orgId } }),
            prisma.assessment.count({ where: { organizationId: orgId, status: "IN_PROGRESS" } }),
            prisma.finding.count({
                where: { assessment: { organizationId: orgId } }
            }),
            prisma.finding.count({
                where: { assessment: { organizationId: orgId }, severity: "CRITICAL", status: "OPEN" }
            }),
            prisma.asset.count({ where: { organizationId: orgId } }),
            prisma.assessment.findMany({
                where: { organizationId: orgId },
                select: { stats: true } as any
            })
        ]);

        // Calculate security score (100 - penalties)
        const criticalPenalty = Math.min(criticalFindings * 10, 50);
        const findingsPenalty = Math.min(totalFindings * 2, 30);
        const securityScore = Math.max(0, 100 - criticalPenalty - findingsPenalty);

        // Get severity breakdown
        const severityBreakdown = await prisma.finding.groupBy({
            by: ["severity"],
            where: {
                assessment: { organizationId: orgId },
                status: "OPEN"
            },
            _count: { severity: true }
        });

        // Get recent assessments
        const recentAssessments = await prisma.assessment.findMany({
            where: { organizationId: orgId },
            orderBy: { createdAt: "desc" },
            take: 5,
            select: {
                id: true,
                name: true,
                target: true,
                status: true,
                createdAt: true
            }
        });

        // Get top findings
        const topFindings = await prisma.finding.findMany({
            where: {
                assessment: { organizationId: orgId },
                severity: { in: ["CRITICAL", "HIGH"] },
                status: "OPEN"
            },
            orderBy: { createdAt: "desc" },
            take: 5,
            select: {
                id: true,
                title: true,
                severity: true,
                asset: true
            }
        });

        // Get active breaches (critical findings from last 7 days)
        const activeBreach = await prisma.finding.findFirst({
            where: {
                assessment: { organizationId: orgId },
                severity: "CRITICAL",
                status: "OPEN",
                createdAt: { gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) }
            },
            orderBy: { createdAt: "desc" },
            select: {
                id: true,
                title: true,
                description: true,
                asset: true,
                createdAt: true
            }
        });

        // Calculate Mean Time To Resolve (MTTR)
        const resolvedFindings = await prisma.finding.findMany({
            where: {
                assessment: { organizationId: orgId },
                status: "RESOLVED",
                resolvedAt: { not: null }
            },
            select: {
                createdAt: true,
                resolvedAt: true
            }
        });

        const mttr = resolvedFindings.length > 0
            ? resolvedFindings.reduce((sum, finding) => {
                const days = (finding.resolvedAt!.getTime() - finding.createdAt.getTime()) / (1000 * 60 * 60 * 24);
                return sum + days;
            }, 0) / resolvedFindings.length
            : 0;

        // Calculate Security Score Change (Compare with 7 days ago)
        const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
        const [historicalTotal, historicalCritical] = await Promise.all([
            prisma.finding.count({
                where: { assessment: { organizationId: orgId }, createdAt: { lt: sevenDaysAgo } }
            }),
            prisma.finding.count({
                where: { assessment: { organizationId: orgId }, severity: "CRITICAL", status: "OPEN", createdAt: { lt: sevenDaysAgo } }
            })
        ]);

        const historicalCriticalPenalty = Math.min(historicalCritical * 10, 50);
        const historicalFindingsPenalty = Math.min(historicalTotal * 2, 30);
        const historicalScore = Math.max(0, 100 - historicalCriticalPenalty - historicalFindingsPenalty);

        const securityScoreChange = securityScore - historicalScore;

        return c.json({
            securityScore,
            securityScoreChange,
            totalAssessments,
            inProgressAssessments,
            totalFindings,
            criticalFindings,
            totalAssets,
            mttr: Math.round(mttr * 10) / 10, // Round to 1 decimal place
            severityBreakdown: severityBreakdown.reduce((acc, item) => {
                acc[item.severity] = item._count.severity;
                return acc;
            }, {} as Record<string, number>),
            recentAssessments,
            topFindings,
            activeBreach,
            totalRejections: (allAssessments as any[]).reduce((sum, a) => sum + ((a.stats?.rejectionCount || 0) as number), 0)
        });
    } catch (err) {
        logger.error({ err }, "Failed to fetch dashboard stats");
        return sendError(c, 500, "DATABASE_ERROR", "Failed to fetch dashboard statistics");
    }
});

// =============================================================================
// Report Configuration
// =============================================================================

/**
 * Get report configuration
 * GET /api/dashboard/reports/:id/config
 */
dashboard.get("/reports/:id/config", async (c) => {
    const id = c.req.param("id");
    const user = getUser(c);
    logger.debug({ id, orgId: user.organizationId }, "Fetching report config");

    try {
        const isOwner = await verifyAssessmentOwnership(id, user.organizationId);
        if (!isOwner) {
            logger.warn({ id, orgId: user.organizationId }, "Report config access denied: Not owner");
            throw new ApiError(404, "NOT_FOUND", "Assessment not found");
        }

        const config = await prisma.reportConfig.findUnique({
            where: { assessmentId: id },
        });

        return c.json({
            title: config?.title || "",
            companyLogoUrl: config?.companyLogoUrl || "",
            executiveSummary: config?.executiveSummary || "",
            includeFullLogs: false,
        });
    } catch (err) {
        if (err instanceof ApiError) throw err;
        logger.error({ err, id }, "Failed to fetch report config");
        return sendError(c, 500, "DATABASE_ERROR", "Failed to fetch report configuration");
    }
});

/**
 * Update report configuration
 * PUT /api/dashboard/reports/:id/config
 */
dashboard.put("/reports/:id/config", async (c) => {
    const id = c.req.param("id");
    const user = getUser(c);
    const body = await c.req.json();
    logger.info({ id, orgId: user.organizationId, body }, "Updating report config");

    try {
        const isOwner = await verifyAssessmentOwnership(id, user.organizationId);
        if (!isOwner) {
            logger.warn({ id, orgId: user.organizationId }, "Report config update denied: Not owner");
            throw new ApiError(404, "NOT_FOUND", "Assessment not found");
        }

        const { title, companyLogoUrl, executiveSummary } = body;

        const config = await prisma.reportConfig.upsert({
            where: { assessmentId: id },
            create: {
                assessmentId: id,
                title,
                companyLogoUrl,
                executiveSummary,
            },
            update: {
                title,
                companyLogoUrl,
                executiveSummary,
            },
        });

        logger.info({ id, configId: config.id }, "Report config updated successfully");
        return c.json({ success: true, config });
    } catch (err) {
        if (err instanceof ApiError) throw err;
        logger.error({ err, id }, "Failed to save report config");
        return sendError(c, 500, "DATABASE_ERROR", "Failed to save report configuration");
    }
});

/**
 * Get assessment report
 * GET /api/dashboard/assessment/:id/report
 * Query param: format=html|pdf|docx
 */
dashboard.get("/assessment/:id/report", async (c) => {
    const id = c.req.param("id");
    const format = c.req.query("format") || "html";
    const user = getUser(c);

    try {
        // IDOR Prevention
        const isOwner = await verifyAssessmentOwnership(id, user.organizationId);
        if (!isOwner) {
            throw new ApiError(404, "REPORT_NOT_FOUND", "Assessment report not found or permission denied");
        }

        // Fetch assessment data
        const assessment = await prisma.assessment.findUnique({
            where: { id },
            include: {
                organization: true,
                findings: true
            }
        });

        if (!assessment) {
            throw new ApiError(404, "ASSESSMENT_NOT_FOUND", "Assessment not found");
        }

        // Get report config if exists
        const reportConfig = await prisma.reportConfig.findUnique({
            where: { assessmentId: id }
        });

        // Import the new generator
        const { ReportGenerator } = await import("../../cisoai/reports/generator.js");

        const generator = new ReportGenerator(
            {
                id: assessment.id,
                name: assessment.name,
                target: assessment.target,
                type: assessment.type,
                status: assessment.status,
                createdAt: assessment.createdAt,
                organization: { name: assessment.organization.name },
                findings: assessment.findings.map((f: any) => ({
                    id: f.id,
                    title: f.title,
                    severity: f.severity,
                    description: f.description,
                    remediation: f.remediation,
                    evidence: f.evidence ? (typeof f.evidence === 'string' ? f.evidence : JSON.stringify(f.evidence)) : undefined,
                    asset: f.asset,
                    category: f.category,
                    cwe: f.cwe,
                    cvss: f.cvss,
                })),
            },
            {
                title: reportConfig?.title || undefined,
                companyLogoUrl: reportConfig?.companyLogoUrl || undefined,
                executiveSummary: reportConfig?.executiveSummary || undefined,
            }
        );

        if (format === "html") {
            const html = generator.generateHTML();
            return c.html(html);
        }

        if (format === "pdf") {
            const buffer = await generator.generatePDF();
            c.header("Content-Type", "application/pdf");
            c.header("Content-Disposition", `attachment; filename="report-${id}.pdf"`);
            return c.body(new Uint8Array(buffer));
        }

        if (format === "docx") {
            const buffer = await generator.generateDOCX();
            c.header("Content-Type", "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
            c.header("Content-Disposition", `attachment; filename="report-${id}.docx"`);
            return c.body(new Uint8Array(buffer));
        }

        throw new ApiError(400, "INVALID_FORMAT", "Invalid report format. Use: html, pdf, or docx");
    } catch (err) {
        if (err instanceof ApiError) throw err;
        logger.error({ err, id }, "Report generation failed");
        return sendError(c, 500, "REPORT_ERROR", "Failed to generate assessment report");
    }
});

export default dashboard;





