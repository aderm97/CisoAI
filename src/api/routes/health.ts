/**
 * CisoAI Health Check Routes
 * 
 * Provides liveness and readiness probes for Kubernetes/Docker health checks.
 */

import { Hono } from "hono";
import { prisma, redis } from "../../core/db.js";
import { logger } from "../../lib/logger.js";

const health = new Hono();

interface HealthStatus {
    status: "healthy" | "degraded" | "unhealthy";
    version: string;
    timestamp: string;
    uptime: number;
}

interface ReadinessStatus extends HealthStatus {
    checks: {
        database: { status: "connected" | "disconnected"; latencyMs?: number };
        redis: { status: "connected" | "disconnected"; latencyMs?: number };
        anthropic: { status: "configured" | "missing" };
    };
}

const startTime = Date.now();
const VERSION = process.env.npm_package_version || "2.0.0";

/**
 * Liveness Probe
 * GET /api/health/live
 * 
 * Simple check that the process is running.
 * Used by orchestrators to determine if the container should be restarted.
 */
health.get("/health/live", (c) => {
    const response: HealthStatus = {
        status: "healthy",
        version: VERSION,
        timestamp: new Date().toISOString(),
        uptime: Math.floor((Date.now() - startTime) / 1000),
    };
    return c.json(response);
});

/**
 * Readiness Probe
 * GET /api/health/ready
 * 
 * Checks all dependencies to determine if the service can handle traffic.
 * Used by load balancers to determine if traffic should be routed.
 */
health.get("/health/ready", async (c) => {
    const checks: ReadinessStatus["checks"] = {
        database: { status: "disconnected" },
        redis: { status: "disconnected" },
        anthropic: { status: "missing" },
    };

    let overallHealthy = true;

    // Check Database
    try {
        const dbStart = Date.now();
        await prisma.$queryRaw`SELECT 1`;
        checks.database = {
            status: "connected",
            latencyMs: Date.now() - dbStart,
        };
    } catch (err) {
        logger.error({ err }, "Database health check failed");
        checks.database = { status: "disconnected" };
        overallHealthy = false;
    }

    // Check Redis
    try {
        const redisStart = Date.now();
        await redis.ping();
        checks.redis = {
            status: "connected",
            latencyMs: Date.now() - redisStart,
        };
    } catch (err) {
        logger.error({ err }, "Redis health check failed");
        checks.redis = { status: "disconnected" };
        overallHealthy = false;
    }

    // Check Anthropic API Key
    if (process.env.ANTHROPIC_API_KEY) {
        checks.anthropic = { status: "configured" };
    } else {
        checks.anthropic = { status: "missing" };
        // Not a hard failure - mock mode might be enabled
    }

    const response: ReadinessStatus = {
        status: overallHealthy ? "healthy" : "degraded",
        version: VERSION,
        timestamp: new Date().toISOString(),
        uptime: Math.floor((Date.now() - startTime) / 1000),
        checks,
    };

    return c.json(response, overallHealthy ? 200 : 503);
});

/**
 * Startup Probe
 * GET /api/health/startup
 * 
 * Used during container startup to determine when the app is ready.
 * More lenient than readiness - allows time for initialization.
 */
health.get("/health/startup", async (c) => {
    // Just check if we can respond - actual deps checked by readiness
    return c.json({
        status: "started",
        version: VERSION,
        timestamp: new Date().toISOString(),
    });
});

/**
 * Legacy health endpoint (backwards compatibility)
 * GET /api/health
 */
health.get("/health", (c) => {
    return c.json({
        status: "ok",
        version: VERSION,
        timestamp: new Date().toISOString(),
    });
});

export default health;





