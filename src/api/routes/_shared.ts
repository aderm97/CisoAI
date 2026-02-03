/**
 * Shared Types and Utilities for Route Modules
 */

import { Context } from "hono";
import { prisma, redis } from "../../core/db.js";

// =============================================================================
// Types
// =============================================================================

/** User context from JWT (set by verifyAuth middleware) */
export interface AuthUser {
    id: string;
    email: string;
    name: string;
    role: string;
    organizationId: string;
}

/** SSE Client for real-time streaming */
export interface SSEClient {
    sessionId: string;
    send: (event: string, data: unknown) => void;
}

/** Standard API Error response structure */
export interface ApiErrorResponse {
    success: false;
    error: {
        code: string;
        message: string;
        details?: any;
    };
}

/** Custom Error class for API specific errors */
export class ApiError extends Error {
    constructor(
        public statusCode: number,
        public errorCode: string,
        message: string,
        public details?: any
    ) {
        super(message);
        this.name = "ApiError";
    }
}

// =============================================================================
// State (shared across routes)
// =============================================================================

/** Active SSE clients by session ID */
export const activeClients = new Map<string, SSEClient[]>();

// =============================================================================
// Helpers
// =============================================================================

/**
 * Send a standardized JSON error response
 */
export function sendError(c: Context, statusCode: number, errorCode: string, message: string, details?: any) {
    return c.json({
        success: false,
        error: {
            code: errorCode,
            message,
            details: details || null
        }
    }, statusCode as any);
}

/** Default user for when auth is disabled (development mode only) */
const DEFAULT_USER: AuthUser = {
    id: "default-user",
    email: "admin@tygr.ai",
    name: "Admin User",
    role: "ADMIN",
    organizationId: "default-org"
};

/**
 * Get authenticated user from context
 * SECURITY: Only falls back to DEFAULT_USER when explicitly in dev mode
 */
export function getUser(c: Context): AuthUser {
    const user = c.get("user");

    // In production, require authenticated user
    if (!user) {
        // Only allow fallback in explicit development mode
        if (process.env.NODE_ENV === "development" && process.env.ALLOW_DEV_AUTH === "true") {
            return DEFAULT_USER;
        }
        // In production or when ALLOW_DEV_AUTH is not set, throw error
        throw new Error("Authentication required: User context not set");
    }

    return user;
}

/**
 * Verify that an assessment belongs to the user's organization
 * Used for IDOR prevention
 */
export async function verifyAssessmentOwnership(
    id: string,
    organizationId: string
): Promise<boolean> {
    const count = await prisma.assessment.count({
        where: { id, organizationId }
    });
    return count > 0;
}

/**
 * Broadcast event to SSE clients for a session
 */
export async function broadcastToSession(
    sessionId: string,
    topic: string,
    data: Record<string, unknown>
): Promise<void> {
    await redis.publish(`session-events:${sessionId}`, JSON.stringify({
        topic,
        data: { sessionId, ...data },
        timestamp: new Date().toISOString()
    }));
}

/**
 * Common pagination parameters
 */
export interface PaginationParams {
    limit: number;
    offset: number;
}

export function getPagination(c: Context, defaultLimit = 50): PaginationParams {
    const limit = Math.min(parseInt(c.req.query("limit") || String(defaultLimit)), 100);
    const offset = parseInt(c.req.query("offset") || "0");
    return { limit, offset };
}





