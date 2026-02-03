/**
 * Security Headers Middleware
 * 
 * Adds security headers to all responses following OWASP recommendations.
 */

import { createMiddleware } from "hono/factory";

interface SecurityHeadersOptions {
    /** Enable HSTS (requires HTTPS) */
    enableHSTS?: boolean;
    /** Custom CSP directives */
    contentSecurityPolicy?: string;
    /** Frame ancestors (X-Frame-Options replacement) */
    frameAncestors?: string;
}

/**
 * Security headers middleware
 * Adds OWASP-recommended security headers to all responses.
 */
export const securityHeaders = (options: SecurityHeadersOptions = {}) => {
    const {
        enableHSTS = process.env.NODE_ENV === "production",
        contentSecurityPolicy = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' ws: wss:;",
        frameAncestors = "'self'",
    } = options;

    return createMiddleware(async (c, next) => {
        await next();

        // Prevent MIME type sniffing
        c.header("X-Content-Type-Options", "nosniff");

        // Prevent clickjacking
        c.header("X-Frame-Options", "DENY");
        c.header("Content-Security-Policy", `frame-ancestors ${frameAncestors};`);

        // XSS Protection (legacy, but still useful for older browsers)
        c.header("X-XSS-Protection", "1; mode=block");

        // Referrer Policy
        c.header("Referrer-Policy", "strict-origin-when-cross-origin");

        // Permissions Policy (disable dangerous features)
        c.header(
            "Permissions-Policy",
            "camera=(), microphone=(), geolocation=(), interest-cohort=()"
        );

        // Content Security Policy
        c.header("Content-Security-Policy", contentSecurityPolicy);

        // HSTS (only in production with HTTPS)
        if (enableHSTS) {
            c.header(
                "Strict-Transport-Security",
                "max-age=31536000; includeSubDomains; preload"
            );
        }

        // Prevent sensitive information caching
        if (c.req.path.includes("/api/")) {
            c.header("Cache-Control", "no-store, no-cache, must-revalidate, private");
            c.header("Pragma", "no-cache");
        }
    });
};





