/**
 * CisoAI Rate Limiting Middleware
 * 
 * Redis-backed rate limiter for API protection.
 * SECURITY: Fail-closed behavior - denies requests if Redis is unavailable.
 */

import { createMiddleware } from "hono/factory";
import Redis from "ioredis";
import { logger } from "../../lib/logger.js";
import { sendError } from "../routes/_shared.js";

// @ts-ignore: IORedis ESM/CJS interop
const redis = new Redis(process.env.REDIS_URL || "redis://localhost:6379");

// Track Redis health for circuit breaker
let redisHealthy = true;
let lastHealthCheck = 0;
const HEALTH_CHECK_INTERVAL_MS = 5000;

// Check Redis connectivity
async function checkRedisHealth(): Promise<boolean> {
    const now = Date.now();
    if (now - lastHealthCheck < HEALTH_CHECK_INTERVAL_MS) {
        return redisHealthy;
    }

    try {
        await redis.ping();
        redisHealthy = true;
        lastHealthCheck = now;
        return true;
    } catch {
        redisHealthy = false;
        lastHealthCheck = now;
        return false;
    }
}

interface RateLimitOptions {
    windowSeconds?: number;
    maxRequests?: number;
    keyPrefix?: string;
    failOpen?: boolean; // Explicitly opt-in to fail-open (NOT recommended)
}

/**
 * Fixed-window rate limiter using Redis
 * 
 * SECURITY: Fail-closed by default - returns 503 if Redis is unavailable
 */
export const rateLimit = (options: RateLimitOptions = {}) => {
    const windowSeconds = options.windowSeconds || 60;
    const maxRequests = options.maxRequests || 60;
    const keyPrefix = options.keyPrefix || "ratelimit:";
    const failOpen = options.failOpen === true; // Explicit opt-in only

    return createMiddleware(async (c, next) => {
        // PERFORMANCE: Skip rate limiting in development mode if explicitly allowed
        if (process.env.NODE_ENV === "development" && process.env.ALLOW_DEV_AUTH === "true") {
            return await next();
        }

        // Use IP address or user ID as key
        const user = c.get("user") as any;
        const identifier = user?.id || c.req.header("x-forwarded-for") || "anonymous";
        const key = `${keyPrefix}${identifier}`;

        try {
            // Quick health check
            if (!await checkRedisHealth()) {
                throw new Error("Redis unhealthy");
            }

            const current = await redis.get(key);
            const count = current ? parseInt(current) : 0;

            if (count >= maxRequests) {
                const ttl = await redis.ttl(key);
                c.header("X-RateLimit-Limit", maxRequests.toString());
                c.header("X-RateLimit-Remaining", "0");
                c.header("X-RateLimit-Reset", ttl.toString());
                c.header("Retry-After", (ttl > 0 ? ttl : windowSeconds).toString());

                logger.warn({ key, count, path: c.req.path }, "🚫 Rate limit exceeded");

                return sendError(c, 429, "RATE_LIMIT_EXCEEDED", "Too many requests. Please try again later.", {
                    limit: maxRequests,
                    current: count,
                    retryAfter: ttl > 0 ? ttl : windowSeconds
                });
            }

            const multi = redis.multi();
            multi.incr(key);
            if (!current) {
                multi.expire(key, windowSeconds);
            }

            const results = await multi.exec();
            const newCount = results ? (results[0][1] as number) : count + 1;

            c.header("X-RateLimit-Limit", maxRequests.toString());
            c.header("X-RateLimit-Remaining", Math.max(0, maxRequests - newCount).toString());

            return await next();
        } catch (err) {
            logger.error({ err, key, path: c.req.path }, "Rate limit check failed");

            // SECURITY: Fail-closed by default
            if (failOpen) {
                logger.warn("Rate limiter in FAIL-OPEN mode - allowing request");
                return await next();
            }

            // Return 503 Service Unavailable when rate limiting infrastructure fails
            return sendError(c, 503, "SERVICE_UNAVAILABLE", "Rate limiting service temporarily unavailable. Please try again.", {
                retryAfter: 30
            });
        }
    });
};

// Export for testing
export { checkRedisHealth };





