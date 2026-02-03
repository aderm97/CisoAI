/**
 * Assets API Routes
 * 
 * MedusaX integration for asset management
 * All endpoints check user's organization for IDOR prevention
 */

import { Hono } from "hono";
import { prisma } from "../../core/db.js";
import { getUser, ApiError, type AuthUser } from "./_shared.js";

// Extend Hono context
declare module 'hono' {
    interface ContextVariableMap {
        user: AuthUser;
    }
}

const assets = new Hono();

// =============================================================================
// Routes
// =============================================================================

/**
 * List assets for user's organization
 * GET /api/assets
 */
assets.get("/", async (c) => {
    const user = getUser(c);
    const assets = await prisma.asset.findMany({
        where: { organizationId: user.organizationId },
        orderBy: { createdAt: "desc" }
    });
    return c.json(assets);
});

/**
 * Create asset
 * POST /api/assets
 * SECURITY: Uses user's org, whitelist fields (mass assignment prevention)
 */
assets.post("/", async (c) => {
    const user = getUser(c);
    const data = await c.req.json();

    // Mass Assignment Prevention: Whitelist allowed fields
    const asset = await prisma.asset.create({
        data: {
            name: data.name,
            target: data.target,
            type: data.type,
            environment: data.environment,
            isExcluded: data.isExcluded ?? false,
            organizationId: user.organizationId // Always use authenticated user's org
        }
    });

    // Initialize Threat Model (Kimi K2)
    // Fire-and-forget but log errors (or await if critical path)
    // User requested "ensure... generated correctly", so we await to catch immediate errors
    try {
        const { initializeAssetThreatModel } = await import("../../cisoai/mitre/selector-kimi.js");
        await initializeAssetThreatModel(asset.id, {
            assetType: asset.type,
            target: asset.target,
            environment: asset.environment || "Production"
        });
    } catch (error) {
        // Don't fail the request, but log it
        console.error(`Failed to initialize threat model for asset ${asset.id}:`, error);
    }

    return c.json(asset);
});

/**
 * Update asset
 * PUT /api/assets/:id
 * SECURITY: Verify ownership before update
 */
assets.put("/:id", async (c) => {
    const id = c.req.param("id");
    const user = getUser(c);
    const data = await c.req.json();

    // IDOR Prevention: Check that asset belongs to user's org
    const existing = await prisma.asset.findFirst({
        where: { id, organizationId: user.organizationId }
    });
    if (!existing) {
        return c.json({ error: "Asset not found" }, 404);
    }

    // Mass Assignment Prevention: Only allow specific fields
    const asset = await prisma.asset.update({
        where: { id },
        data: {
            name: data.name,
            target: data.target,
            type: data.type,
            environment: data.environment,
            isExcluded: data.isExcluded
            // Note: organizationId is NOT updatable
        }
    });

    return c.json(asset);
});

/**
 * Delete asset
 * DELETE /api/assets/:id
 * SECURITY: Verify ownership before delete
 */
assets.delete("/:id", async (c) => {
    const id = c.req.param("id");
    const user = getUser(c);

    // IDOR Prevention: Check that asset belongs to user's org
    const existing = await prisma.asset.findFirst({
        where: { id, organizationId: user.organizationId }
    });
    if (!existing) {
        throw new ApiError(404, "ASSET_NOT_FOUND", "Asset not found");
    }

    // Manual Cleanup of related data (Cascade Delete simulation)
    // 1. Delete associated Threat Model entries
    await prisma.assetTTP.deleteMany({ where: { assetId: id } });

    // 2. Delete from AssessmentAsset join table
    await prisma.assessmentAsset.deleteMany({ where: { assetId: id } });

    // 3. Nullify links in Assessments
    await prisma.assessment.updateMany({
        where: { assetId: id },
        data: { assetId: null }
    });

    // 4. Finally delete the Asset
    await prisma.asset.delete({ where: { id } });

    return c.json({ success: true });
});

export default assets;





