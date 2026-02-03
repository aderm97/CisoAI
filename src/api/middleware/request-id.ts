/**
 * Request ID Tracing Middleware
 * 
 * Adds unique request IDs for distributed tracing and log correlation.
 */

import { createMiddleware } from "hono/factory";
import { randomUUID } from "crypto";

// Request ID header name (standard header)
export const REQUEST_ID_HEADER = "X-Request-ID";

// Correlation ID header (for distributed tracing)
export const CORRELATION_ID_HEADER = "X-Correlation-ID";

declare module "hono" {
    interface ContextVariableMap {
        requestId: string;
        correlationId: string;
    }
}

/**
 * Request ID middleware
 * 
 * - Generates unique request ID for each request
 * - Preserves correlation ID from upstream services
 * - Adds IDs to response headers for client debugging
 */
export const requestId = () => {
    return createMiddleware(async (c, next) => {
        // Generate or use provided request ID
        const requestId = c.req.header(REQUEST_ID_HEADER) || randomUUID();

        // Use correlation ID from upstream or create new one
        const correlationId = c.req.header(CORRELATION_ID_HEADER) || requestId;

        // Store in context for use by handlers and loggers
        c.set("requestId", requestId);
        c.set("correlationId", correlationId);

        // Add to response headers
        c.header(REQUEST_ID_HEADER, requestId);
        c.header(CORRELATION_ID_HEADER, correlationId);

        await next();
    });
};

/**
 * Get request ID from context (for use in handlers)
 */
export function getRequestId(c: { get: (key: string) => string | undefined }): string {
    return c.get("requestId") || "unknown";
}

/**
 * Get correlation ID from context (for use in handlers)
 */
export function getCorrelationId(c: { get: (key: string) => string | undefined }): string {
    return c.get("correlationId") || "unknown";
}





