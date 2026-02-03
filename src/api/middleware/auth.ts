
import { createMiddleware } from "hono/factory";
import { jwtDecrypt } from "jose";
import hkdf from "@panva/hkdf";
import { sendError } from "../routes/_shared.js";
import { logger } from "../../lib/logger.js";

// The secret must match AUTH_SECRET / NEXTAUTH_SECRET in Frontend .env
// SECURITY FIX: Removed weak default fallback - require explicit secret
const AUTH_SECRET = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
if (!AUTH_SECRET) {
    logger.fatal("AUTH_SECRET or NEXTAUTH_SECRET must be set in environment");
    // Don't throw on module load, but verifySessionToken will fail
}

// NextAuth v5 cookie name (adjust if using __Secure- prefix in production)
const SESSION_COOKIE_NAME = "authjs.session-token";

/**
 * Derive encryption key using HKDF as Auth.js v5 does
 * - Hash: SHA-256
 * - Salt: cookie name
 * - Info: "Auth.js Generated Encryption Key (<salt>)"
 * - Output: 64 bytes (512 bits) for A256CBC-HS512
 */
async function getDerivedEncryptionKey(secret: string, salt: string): Promise<Uint8Array> {
    const encoder = new TextEncoder();
    const info = `Auth.js Generated Encryption Key (${salt})`;

    return new Uint8Array(
        await (hkdf as any)(
            "sha256",
            encoder.encode(secret),
            encoder.encode(salt),
            encoder.encode(info),
            64 // 64 bytes = 512 bits for A256CBC-HS512
        )
    );
}

export async function verifySessionToken(token: string) {
    // SECURITY: Fail fast if no secret configured
    if (!AUTH_SECRET) {
        throw new Error("Authentication secret not configured");
    }

    // 1. Derive the encryption key using HKDF (Auth.js v5 compatible)
    const encryptionKey = await getDerivedEncryptionKey(AUTH_SECRET, SESSION_COOKIE_NAME);

    // 2. Decrypt the JWE token
    const { payload } = await jwtDecrypt(token, encryptionKey, {
        clockTolerance: 15,
    });

    // 3. Return User
    return {
        id: payload.sub as string || payload.id as string,
        email: payload.email as string,
        name: payload.name as string,
        role: (payload.role as string) || "ANALYST",
        organizationId: (payload.organizationId as string) || "default-org"
    };
}

export const verifyAuth = createMiddleware(async (c, next) => {
    // 1. Check for X-User-Info header (from trusted Next.js proxy)
    const userInfoHeader = c.req.header("X-User-Info");
    if (userInfoHeader) {
        try {
            const user = JSON.parse(userInfoHeader);
            if (user.id && user.email && user.organizationId) {
                logger.info({ userId: user.id, email: user.email }, "Auth via X-User-Info header (proxy)");
                c.set("user", user);
                return await next();
            }
        } catch (err) {
            logger.warn({ err }, "Invalid X-User-Info header format");
        }
    }

    // 2. Fallback: Check for Authorization Bearer token
    const authHeader = c.req.header("Authorization");
    logger.info({ hasAuthHeader: !!authHeader, headerStart: authHeader?.substring(0, 20) }, "Auth check started");

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
        logger.warn({ authHeader: authHeader?.substring(0, 50) }, "Missing or invalid Bearer token");
        return sendError(c, 401, "AUTH_REQUIRED", "Missing or invalid Bearer token");
    }

    const token = authHeader.split(" ")[1];
    logger.info({ tokenLength: token?.length, tokenStart: token?.substring(0, 20) }, "Token extracted");

    try {
        const user = await verifySessionToken(token);
        logger.info({ userId: user.id, email: user.email }, "Auth successful via JWT");
        c.set("user", user);
        return await next();

    } catch (err) {
        logger.error({ err, errMessage: (err as Error).message }, "Auth token verification FAILED");
        return sendError(c, 401, "AUTH_INVALID", "Invalid or expired session token");
    }
});

// Middleware factory for Role-Based Access Control
export const requireRole = (allowedRoles: string[]) => createMiddleware(async (c, next) => {
    const user = c.get("user");
    if (!user) {
        return sendError(c, 401, "AUTH_REQUIRED", "User context missing");
    }

    if (!allowedRoles.includes(user.role)) {
        return sendError(c, 403, "FORBIDDEN", "Insufficient privileges", {
            required: allowedRoles,
            current: user.role
        });
    }

    return await next();
});





