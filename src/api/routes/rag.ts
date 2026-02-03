/**
 * RAG API Routes
 *
 * Provides:
 * - POST /api/rag/query - Query the security knowledge base
 * - POST /api/rag/ingest - Manually trigger ingestion
 * - GET /api/rag/health - Check RAG system health
 */

import { Hono } from "hono";
import { z } from "zod";
import { verifyAuth } from "../middleware/auth.js";
import { getUser, sendError } from "./_shared.js";
import { queryRAG, ingestAssessment } from "../../cisoai/intelligence/rag.js";
import { checkPineconeHealth } from "../../cisoai/intelligence/pinecone.js";
import { prisma } from "../../core/db.js";
import { logger } from "../../lib/logger.js";

// =============================================================================
// Route Setup
// =============================================================================

export const rag = new Hono();

// =============================================================================
// Schemas
// =============================================================================

const querySchema = z.object({
    query: z.string().min(1).max(2000),
    filters: z
        .object({
            severity: z.array(z.string()).optional(),
            assessmentType: z.string().optional(),
            dateRange: z
                .object({
                    start: z.string().datetime(),
                    end: z.string().datetime(),
                })
                .optional(),
        })
        .optional(),
    topK: z.number().min(1).max(50).optional(),
    conversationHistory: z
        .array(
            z.object({
                role: z.enum(["user", "assistant"]),
                content: z.string(),
            })
        )
        .optional(),
});

const ingestSchema = z.object({
    assessmentId: z.string().uuid(),
});

// =============================================================================
// Routes
// =============================================================================

/**
 * POST /api/rag/query
 * Query the security knowledge base
 */
rag.post("/query", verifyAuth, async (c) => {
    const user = getUser(c);

    if (!user?.organizationId) {
        return sendError(c, 400, "ORG_REQUIRED", "Organization context required");
    }

    // Parse and validate body
    let body;
    try {
        const rawBody = await c.req.json();
        body = querySchema.parse(rawBody);
    } catch (err: any) {
        return sendError(c, 400, "VALIDATION_ERROR", "Invalid request body", { error: err.message });
    }

    try {
        logger.info(`[RAG API] Query from user ${user.id}: "${body.query.slice(0, 50)}..."`);

        const response = await queryRAG({
            organizationId: user.organizationId,
            query: body.query,
            filters: body.filters
                ? {
                    severity: body.filters.severity,
                    assessmentType: body.filters.assessmentType,
                    dateRange: body.filters.dateRange
                        ? {
                            start: new Date(body.filters.dateRange.start),
                            end: new Date(body.filters.dateRange.end),
                        }
                        : undefined,
                }
                : undefined,
            topK: body.topK,
            conversationHistory: body.conversationHistory,
        });

        return c.json({
            success: true,
            data: response,
        });
    } catch (error: any) {
        logger.error({ error }, "[RAG API] Query failed");
        return sendError(c, 500, "RAG_QUERY_ERROR", "Failed to process query", { message: error.message });
    }
});

/**
 * POST /api/rag/ingest
 * Manually trigger ingestion for an assessment
 */
rag.post("/ingest", verifyAuth, async (c) => {
    const user = getUser(c);

    if (!user?.organizationId) {
        return sendError(c, 400, "ORG_REQUIRED", "Organization context required");
    }

    // Parse and validate body
    let body;
    try {
        const rawBody = await c.req.json();
        body = ingestSchema.parse(rawBody);
    } catch (err: any) {
        return sendError(c, 400, "VALIDATION_ERROR", "Invalid request body", { error: err.message });
    }

    const { assessmentId } = body;

    try {
        // Fetch assessment with findings
        const assessment = await prisma.assessment.findUnique({
            where: { id: assessmentId },
            include: {
                findings: true,
            },
        });

        if (!assessment) {
            return sendError(c, 404, "NOT_FOUND", "Assessment not found");
        }

        // Verify organization access
        if (assessment.organizationId !== user.organizationId) {
            return sendError(c, 403, "FORBIDDEN", "Access denied");
        }

        // Ingest to RAG
        const result = await ingestAssessment(
            {
                id: assessment.id,
                title: assessment.name || `Assessment ${assessment.id}`,
                type: assessment.type,
                target: assessment.target,
                summary: (assessment.plan as any)?.objective?.description,
                completedAt: assessment.completedAt || undefined,
            },
            assessment.findings.map((f) => ({
                id: f.id,
                title: f.title,
                description: f.description,
                severity: f.severity.toLowerCase(),
                evidence: typeof f.evidence === "string" ? f.evidence : JSON.stringify(f.evidence),
                remediation: f.remediation || undefined,
                asset: f.asset,
            })),
            user.organizationId
        );

        logger.info(`[RAG API] Ingested assessment ${assessmentId}: ${result.chunksIngested} chunks`);

        return c.json({
            success: true,
            data: result,
        });
    } catch (error: any) {
        logger.error({ error }, "[RAG API] Ingestion failed");
        return sendError(c, 500, "INGEST_ERROR", "Failed to ingest assessment", { message: error.message });
    }
});

/**
 * POST /api/rag/backfill
 * Sync all completed assessments for the organization into the knowledge base
 */
rag.post("/backfill", verifyAuth, async (c) => {
    const user = getUser(c);

    if (!user?.organizationId) {
        return sendError(c, 400, "ORG_REQUIRED", "Organization context required");
    }

    try {
        logger.info(`[RAG API] Starting Intelligence Sync for org ${user.organizationId}`);

        // Fetch all COMPLETED assessments with findings for this org
        const assessments = await prisma.assessment.findMany({
            where: {
                organizationId: user.organizationId,
                status: "COMPLETED",
            },
            include: {
                findings: true,
            },
        });

        logger.info(`[RAG API] Found ${assessments.length} assessments to sync`);

        let totalIngested = 0;
        const results = [];

        for (const assessment of assessments) {
            if (assessment.findings.length === 0) continue;

            try {
                const result = await ingestAssessment(
                    {
                        id: assessment.id,
                        title: assessment.name || `Assessment ${assessment.id}`,
                        type: assessment.type,
                        target: assessment.target,
                        summary: (assessment.plan as any)?.objective?.description,
                        completedAt: assessment.completedAt || undefined,
                    },
                    assessment.findings.map((f: any) => ({
                        id: f.id,
                        title: f.title,
                        description: f.description,
                        severity: f.severity.toLowerCase(),
                        evidence: typeof f.evidence === "string" ? f.evidence : JSON.stringify(f.evidence),
                        remediation: f.remediation || undefined,
                        asset: f.asset,
                    })),
                    user.organizationId
                );
                totalIngested++;
                results.push({ id: assessment.id, status: "success", chunks: result.chunksIngested });
            } catch (err: any) {
                logger.error({ err, assessmentId: assessment.id }, "[RAG API] Sync failed for assessment");
                results.push({ id: assessment.id, status: "error", error: err.message });
            }
        }

        return c.json({
            success: true,
            data: {
                assessmentsProcessed: assessments.length,
                ingestedCount: totalIngested,
                details: results
            }
        });
    } catch (error: any) {
        logger.error({ error }, "[RAG API] Backfill failed");
        return sendError(c, 500, "BACKFILL_ERROR", "Failed to synchronize intelligence knowledge base", { message: error.message });
    }
});

/**
 * GET /api/rag/health
 * Check RAG system health
 */
rag.get("/health", async (c) => {
    try {
        const pineconeStatus = await checkPineconeHealth();

        return c.json({
            success: true,
            data: {
                pinecone: pineconeStatus,
                status: pineconeStatus.healthy ? "operational" : "degraded",
            },
        });
    } catch (error: any) {
        return c.json({
            success: false,
            data: {
                pinecone: { healthy: false, message: error.message },
                status: "down",
            },
        });
    }
});

export default rag;





