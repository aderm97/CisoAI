/**
 * Integrations API Routes
 * 
 * Jira/ServiceNow integration configuration
 */

import { Hono } from "hono";
import { prisma } from "../../core/db.js";
import { IntegrationManager } from "../../integrations/manager.js";
import { getUser, ApiError, type AuthUser } from "./_shared.js";
import { encryptJson } from "../../cisoai/core/crypto.js";
declare module 'hono' {
    interface ContextVariableMap {
        user: AuthUser;
    }
}

const integrations = new Hono();

// =============================================================================
// Routes
// =============================================================================

/**
 * List integrations for user's organization
 * GET /api/integrations
 */
integrations.get("/", async (c) => {
    const user = getUser(c);

    const configs = await prisma.integration.findMany({
        where: { organizationId: user.organizationId },
        select: {
            id: true,
            type: true,
            isEnabled: true,
            createdAt: true,
            updatedAt: true
            // Note: config (credentials) is NOT returned
        }
    });

    return c.json(configs);
});

/**
 * Create/Update integration
 * POST /api/integrations
 * SECURITY: Uses user's org, stores encrypted credentials
 */
integrations.post("/", async (c) => {
    const user = getUser(c);
    const body = await c.req.json();

    try {
        const integration = await prisma.integration.upsert({
            where: {
                id: body.id || "new-integration"
            },
            create: {
                organizationId: user.organizationId,
                type: body.type,
                config: encryptJson(body.config),
                isEnabled: body.isEnabled ?? true
            },
            update: {
                config: encryptJson(body.config),
                isEnabled: body.isEnabled
            }
        });

        return c.json({
            id: integration.id,
            type: integration.type,
            isEnabled: integration.isEnabled
        });
    } catch (err) {
        const errorMessage = err instanceof Error ? err.message : String(err);
        return c.json({ error: errorMessage }, 500);
    }
});

/**
 * Delete integration
 * DELETE /api/integrations/:id
 */
integrations.delete("/:id", async (c) => {
    const id = c.req.param("id");
    const user = getUser(c);

    // IDOR Prevention
    const existing = await prisma.integration.findFirst({
        where: { id, organizationId: user.organizationId }
    });

    if (!existing) {
        throw new ApiError(404, "INTEGRATION_NOT_FOUND", "Integration not found");
    }

    await prisma.integration.delete({ where: { id } });

    return c.json({ success: true });
});

/**
 * Test integration connectivity
 * POST /api/integrations/:id/test
 */
integrations.post("/:id/test", async (c) => {
    const id = c.req.param("id");
    const user = getUser(c);

    const integration = await prisma.integration.findFirst({
        where: { id, organizationId: user.organizationId }
    });

    if (!id) {
        throw new ApiError(400, "MISSING_ID", "Integration ID is required");
    }

    if (!integration) {
        return c.json({ error: "Integration not found" }, 404);
    }

    try {
        // Test by attempting to get the provider
        const provider = await IntegrationManager.getProvider(
            user.organizationId,
            integration.type as "JIRA" | "SERVICENOW"
        );
        return c.json({
            success: provider !== null,
            message: provider ? "Connection successful" : "Provider not configured"
        });
    } catch (err) {
        const errorMessage = err instanceof Error ? err.message : String(err);
        return c.json({ success: false, error: errorMessage });
    }
});

export default integrations;





