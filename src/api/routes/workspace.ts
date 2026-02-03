/**
 * Workspace API Routes
 * 
 * MedusaX workspace management (ADMIN only)
 * SECURITY: All workspace endpoints require ADMIN role (RCE prevention)
 * SECURITY: Users can only access their own organization's workspace
 */

import { Hono } from "hono";
import { requireRole } from "../middleware/auth.js";
import { WorkspaceOrchestrator } from "../../core/workspace.js";
import { CommandSchema } from "../../lib/validation.js";
import { getUser, sendError, ApiError, type AuthUser } from "./_shared.js";
import { logger } from "../../lib/logger.js";

declare module 'hono' {
    interface ContextVariableMap {
        user: AuthUser;
    }
}

const workspace = new Hono();

// =============================================================================
// Helper
// =============================================================================

/**
 * Verify user is accessing their own organization's workspace
 */
function verifyOrgAccess(c: any, requestedOrgId: string): { allowed: boolean; user: AuthUser } {
    const user = getUser(c);
    const allowed = requestedOrgId === user.organizationId;
    return { allowed, user };
}

// =============================================================================
// Routes
// =============================================================================

/**
 * Get workspace status
 * GET /api/workspace/:orgId/status
 * ADMIN only, own org only
 */
workspace.get("/:orgId/status", requireRole(["ADMIN"]), async (c) => {
    const requestedOrgId = c.req.param("orgId");
    const { allowed, user } = verifyOrgAccess(c, requestedOrgId);

    if (!allowed) {
        throw new ApiError(403, "FORBIDDEN", "Cannot access other organization's workspace");
    }

    try {
        const status = await WorkspaceOrchestrator.getStatus(user.organizationId);
        return c.json(status);
    } catch (err) {
        logger.error({ err, orgId: user.organizationId }, "Error getting workspace status");
        return sendError(c, 500, "WORKSPACE_ERROR", "Failed to get workspace status");
    }
});

/**
 * Start workspace
 * POST /api/workspace/:orgId/start
 * ADMIN only, own org only
 */
workspace.post("/:orgId/start", requireRole(["ADMIN"]), async (c) => {
    const requestedOrgId = c.req.param("orgId");
    const { allowed, user } = verifyOrgAccess(c, requestedOrgId);

    if (!allowed) {
        throw new ApiError(403, "FORBIDDEN", "Cannot access other organization's workspace");
    }

    try {
        await WorkspaceOrchestrator.ensureWorkspace(user.organizationId);
        return c.json({ status: "started" });
    } catch (err) {
        logger.error({ err, orgId: user.organizationId }, "Error starting workspace");
        return sendError(c, 500, "WORKSPACE_ERROR", "Failed to start workspace");
    }
});

/**
 * Stop workspace
 * POST /api/workspace/:orgId/stop
 * ADMIN only, own org only
 */
workspace.post("/:orgId/stop", requireRole(["ADMIN"]), async (c) => {
    const requestedOrgId = c.req.param("orgId");
    const { allowed, user } = verifyOrgAccess(c, requestedOrgId);

    if (!allowed) {
        throw new ApiError(403, "FORBIDDEN", "Cannot access other organization's workspace");
    }

    try {
        await WorkspaceOrchestrator.stopWorkspace(user.organizationId);
        return c.json({ status: "stopped" });
    } catch (err) {
        logger.error({ err, orgId: user.organizationId }, "Error stopping workspace");
        return sendError(c, 500, "WORKSPACE_ERROR", "Failed to stop workspace");
    }
});

/**
 * Execute command in workspace
 * POST /api/workspace/:orgId/exec
 * ADMIN only - CRITICAL: RCE endpoint
 * SECURITY: Zod validated input + Admin Role + Org Check
 */
workspace.post("/:orgId/exec", requireRole(["ADMIN"]), async (c) => {
    const requestedOrgId = c.req.param("orgId");
    const { allowed, user } = verifyOrgAccess(c, requestedOrgId);

    if (!allowed) {
        throw new ApiError(403, "FORBIDDEN", "Cannot execute in other organization's workspace");
    }

    try {
        const rawBody = await c.req.json();

        // Validate input with Zod
        const result = CommandSchema.safeParse(rawBody);
        if (!result.success) {
            throw new ApiError(400, "INVALID_INPUT", "Invalid command format", result.error.errors);
        }
        const { command } = result.data;

        const execResult = await WorkspaceOrchestrator.execCommandSync(user.organizationId, command);
        return c.json(execResult);
    } catch (err) {
        if (err instanceof ApiError) throw err;
        logger.error({ err, orgId: user.organizationId }, "Error executing workspace command");
        return sendError(c, 500, "EXECUTION_ERROR", "Failed to execute command in workspace");
    }
});

/**
 * List files in workspace
 * GET /api/workspace/:orgId/files
 * SECURITY: ADMIN only, own org only
 */
workspace.get("/:orgId/files", requireRole(["ADMIN"]), async (c) => {
    const requestedOrgId = c.req.param("orgId");
    const { allowed, user } = verifyOrgAccess(c, requestedOrgId);

    if (!allowed) {
        throw new ApiError(403, "FORBIDDEN", "Cannot access other organization's workspace");
    }

    try {
        const path = c.req.query("path") || ".";
        const files = await WorkspaceOrchestrator.listFiles(user.organizationId, path);
        return c.json({ files });
    } catch (err) {
        logger.error({ err, orgId: user.organizationId }, "Error listing workspace files");
        return sendError(c, 500, "WORKSPACE_ERROR", "Failed to list workspace files");
    }
});

/**
 * Read file from workspace
 * GET /api/workspace/:orgId/files/*
 * SECURITY: ADMIN only, org check
 */
workspace.get("/:orgId/files/*", requireRole(["ADMIN"]), async (c) => {
    const requestedOrgId = c.req.param("orgId");
    const filePath = c.req.param("*") || "";
    const { allowed, user } = verifyOrgAccess(c, requestedOrgId);

    if (!allowed) {
        throw new ApiError(403, "FORBIDDEN", "Cannot access other organization's workspace");
    }

    try {
        const content = await WorkspaceOrchestrator.readFile(user.organizationId, filePath);
        return c.text(content);
    } catch (err) {
        logger.error({ err, orgId: user.organizationId, filePath }, "Error reading workspace file");
        return sendError(c, 500, "WORKSPACE_ERROR", "Failed to read workspace file");
    }
});

export default workspace;





