/**
 * MITRE ATT&CK Asset Routes
 * 
 * API endpoints for asset threat modeling and ATT&CK coverage.
 */

import { Hono } from "hono";
import { prisma } from "../../core/db.js";
import { logger } from "../../lib/logger.js";
import { getUser, ApiError, type AuthUser } from "./_shared.js";
import { selectTTPsForAsset, initializeAssetThreatModel, getSkillsForTechnique } from "../../cisoai/mitre/selector-kimi.js";
import { generateCoverageMatrix, generateExecutiveSummary } from "../../cisoai/mitre/reporter.js";

// Extend Hono context
declare module 'hono' {
    interface ContextVariableMap {
        user: AuthUser;
    }
}

const mitre = new Hono();

// =============================================================================
// Asset Creation with Threat Model
// =============================================================================

/**
 * POST /api/mitre/assets
 * Create a new asset and initialize its threat model
 */
mitre.post("/assets", async (c) => {
    const user = getUser(c);
    const data = await c.req.json();

    const { name, target, type, environment } = data;

    if (!name || !target || !type) {
        throw new ApiError(400, "MISSING_FIELDS", "Missing required fields: name, target, type");
    }

    // Create asset
    const asset = await prisma.asset.create({
        data: {
            name,
            target,
            type,
            environment,
            organizationId: user.organizationId,
        },
    });

    // Initialize threat model (AI-driven TTP selection)
    try {
        await initializeAssetThreatModel(asset.id, {
            assetType: type,
            target,
            environment,
        });
    } catch (err: any) {
        logger.error({ err, assetId: asset.id }, "Failed to initialize threat model");
        // Don't fail the request, just log
    }

    const threatModel = await prisma.assetTTP.findMany({
        where: { assetId: asset.id },
        include: { technique: true },
    });

    return c.json({
        asset,
        threatModel,
        message: `Asset created with ${threatModel.length} TTPs selected`,
    });
});

// =============================================================================
// Threat Model Retrieval
// =============================================================================

/**
 * GET /api/mitre/assets/:id/threat-model
 * Get the threat model (AssetTTP matrix) for an asset
 */
mitre.get("/assets/:id/threat-model", async (c) => {
    const id = c.req.param("id");
    const user = getUser(c);

    const asset = await prisma.asset.findFirst({
        where: { id, organizationId: user.organizationId },
        include: {
            assetTTPs: {
                include: {
                    technique: true,
                },
                orderBy: {
                    status: "asc",
                },
            },
        },
    });

    if (!asset) {
        throw new ApiError(404, "ASSET_NOT_FOUND", "Asset not found");
    }

    return c.json({
        asset: {
            id: asset.id,
            name: asset.name,
            target: asset.target,
            type: asset.type,
        },
        threatModel: asset.assetTTPs,
    });
});

// =============================================================================
// Update TTP Status
// =============================================================================

/**
 * PATCH /api/mitre/assets/:assetId/ttps/:techniqueId
 * Update the status of a TTP test
 */
mitre.patch("/assets/:assetId/ttps/:techniqueId", async (c) => {
    const { assetId, techniqueId } = c.req.param();
    const user = getUser(c);
    const data = await c.req.json();
    const { status, coverage, evidence, findingId } = data;

    // Verify ownership
    const asset = await prisma.asset.findFirst({
        where: { id: assetId, organizationId: user.organizationId },
    });
    if (!asset) {
        throw new ApiError(404, "ASSET_NOT_FOUND", "Asset not found");
    }

    const assetTTP = await prisma.assetTTP.updateMany({
        where: {
            assetId,
            techniqueId,
        },
        data: {
            status,
            coverage,
            evidence,
            findingId,
            testedAt: ["TESTED", "VULNERABLE"].includes(status) ? new Date() : undefined,
        },
    });

    return c.json({ success: true, updated: assetTTP.count });
});

// =============================================================================
// Coverage Matrix & Reporting
// =============================================================================

/**
 * GET /api/mitre/assets/:id/coverage
 * Generate ATT&CK coverage matrix
 */
mitre.get("/assets/:id/coverage", async (c) => {
    const id = c.req.param("id");
    const user = getUser(c);

    // Verify ownership
    const asset = await prisma.asset.findFirst({
        where: { id, organizationId: user.organizationId },
    });
    if (!asset) {
        throw new ApiError(404, "ASSET_NOT_FOUND", "Asset not found");
    }

    const matrix = await generateCoverageMatrix(id);
    return c.json(matrix);
});

/**
 * GET /api/mitre/assets/:id/executive-summary
 * Generate executive summary
 */
mitre.get("/assets/:id/executive-summary", async (c) => {
    const id = c.req.param("id");
    const user = getUser(c);

    // Verify ownership
    const asset = await prisma.asset.findFirst({
        where: { id, organizationId: user.organizationId },
    });
    if (!asset) {
        throw new ApiError(404, "ASSET_NOT_FOUND", "Asset not found");
    }

    const summary = await generateExecutiveSummary(id);
    return c.json({ summary });
});

// =============================================================================
// TTP Selection (for UI preview before creating asset)
// =============================================================================

/**
 * POST /api/mitre/select-ttps
 * Preview TTP selection for asset context (no asset creation)
 */
mitre.post("/select-ttps", async (c) => {
    const context = await c.req.json();
    const ttps = await selectTTPsForAsset(context);
    return c.json({ ttps });
});

/**
 * GET /api/mitre/techniques/:id/skills
 * Get mapped skills for a technique
 */
mitre.get("/techniques/:id/skills", async (c) => {
    const id = c.req.param("id");
    const skills = await getSkillsForTechnique(id);
    return c.json({ techniqueId: id, skills });
});

// =============================================================================
// Run Assessment Workflow
// =============================================================================

import { executeAssetAssessment, getAssessmentProgress, getAssetAssessmentHistory } from "../../cisoai/mitre/assessment-executor.js";

/**
 * POST /api/mitre/assets/:id/run-assessment
 * Trigger a full MITRE-based assessment for an asset
 */
mitre.post("/assets/:id/run-assessment", async (c) => {
    const id = c.req.param("id");
    const user = getUser(c);

    // Verify ownership
    const asset = await prisma.asset.findFirst({
        where: { id, organizationId: user.organizationId },
        include: { _count: { select: { assetTTPs: true } } },
    });

    if (!asset) {
        throw new ApiError(404, "ASSET_NOT_FOUND", "Asset not found");
    }

    if (asset._count.assetTTPs === 0) {
        throw new ApiError(400, "NO_TTPS", "No TTPs defined for this asset. Initialize threat model first.");
    }

    logger.info({ assetId: id, ttpCount: asset._count.assetTTPs }, "Starting MITRE assessment");

    const result = await executeAssetAssessment(id, user.organizationId);

    return c.json({
        success: true,
        assessmentId: result.assessmentId,
        message: `Assessment started for ${asset.name} with ${asset._count.assetTTPs} TTPs`,
    });
});

/**
 * GET /api/mitre/assets/:id/assessment-status
 * Get current assessment progress
 */
mitre.get("/assets/:assetId/assessment-status/:assessmentId", async (c) => {
    const { assetId, assessmentId } = c.req.param();
    const user = getUser(c);

    // Verify ownership
    const asset = await prisma.asset.findFirst({
        where: { id: assetId, organizationId: user.organizationId },
    });
    if (!asset) {
        throw new ApiError(404, "ASSET_NOT_FOUND", "Asset not found");
    }

    const progress = getAssessmentProgress(assessmentId);

    if (!progress) {
        // Check database for completed assessment
        const assessment = await prisma.assessment.findFirst({
            where: { id: assessmentId, assetId },
            include: { _count: { select: { findings: true } } },
        });

        if (assessment) {
            return c.json({
                assessmentId,
                assetId,
                status: assessment.status,
                completedAt: assessment.completedAt,
                findings: assessment._count.findings,
            });
        }

        throw new ApiError(404, "ASSESSMENT_NOT_FOUND", "Assessment not found");
    }

    return c.json(progress);
});

/**
 * GET /api/mitre/assets/:id/assessments
 * Get assessment history for an asset
 */
mitre.get("/assets/:id/assessments", async (c) => {
    const id = c.req.param("id");
    const user = getUser(c);

    // Verify ownership
    const asset = await prisma.asset.findFirst({
        where: { id, organizationId: user.organizationId },
    });
    if (!asset) {
        throw new ApiError(404, "ASSET_NOT_FOUND", "Asset not found");
    }

    const history = await getAssetAssessmentHistory(id, user.organizationId);

    return c.json({ assessments: history });
});

export default mitre;





