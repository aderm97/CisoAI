/**
 * TYGR Security API Server
 * 
 * HTTP server with SSE streaming for real-time UI updates
 * 
 * Route modules are in ./routes/* for better organization
 */

// Load environment variables
import dotenv from "dotenv";
dotenv.config();
import { validateEnvironment } from "../lib/env-validation.js";

// Validate environment before any initialization
validateEnvironment();

import { Hono } from "hono";
import { cors } from "hono/cors";
import { logger as honoLogger } from "hono/logger";
import { logger } from "../lib/logger.js";
import { serve } from "@hono/node-server";

import { Bus } from "../core/bus.js";
import { Skills } from "../agents/skills.js";
import { Tool } from "../agents/tool.js";
import { prisma } from "../core/db.js";
import { MedusaXWebSocketServer } from "../core/websocket-server.js";
import { verifyAuth } from "./middleware/auth.js";
import { securityHeaders } from "./middleware/security-headers.js";
import { requestId } from "./middleware/request-id.js";
import { registerRoutes } from "./routes/index.js";
import { ApiError, sendError } from "./routes/_shared.js";
import { isCisoAIError } from "../lib/errors.js";

interface AuthUser {
    id: string;
    email: string;
    name: string;
    role: string;
    organizationId: string;
}

declare module 'hono' {
    interface ContextVariableMap {
        user: AuthUser;
    }
}

// =============================================================================
// Error Handlers
// =============================================================================

process.on("uncaughtException", (err) => {
    logger.error({ err }, "🔥 UNCAUGHT EXCEPTION");
});

process.on("unhandledRejection", (reason) => {
    logger.error({ reason }, "🔥 UNHANDLED REJECTION");
});

if (!process.env.ANTHROPIC_API_KEY && process.env.MOCK_MODE !== "true") {
    logger.warn("⚠️  WARNING: ANTHROPIC_API_KEY is not set. Planner will fail in real mode.");
}

// =============================================================================
// App Setup
// =============================================================================

const app = new Hono();

// =============================================================================
// Middleware Chain
// =============================================================================

// 1. Request ID (for distributed tracing)
app.use("*", requestId());

// 2. Request logging
app.use("*", honoLogger());

// 3. Security headers
app.use("*", securityHeaders());

// 4. CORS for UI (environment-configurable)
const ALLOWED_ORIGINS = (process.env.CORS_ORIGINS || "http://localhost:3000,http://localhost:3001,http://localhost:3002").split(",");
app.use("/*", cors({
    origin: ALLOWED_ORIGINS,
    allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization", "x-session-id", "X-Request-ID", "X-Correlation-ID"],
    exposeHeaders: ["X-Request-ID", "X-Correlation-ID", "X-RateLimit-Limit", "X-RateLimit-Remaining", "X-RateLimit-Reset"],
}));

// Auth Middleware - Protects all /api/* routes except public ones
app.use("/api/*", async (c, next) => {
    const path = c.req.path;

    // Public endpoints (no auth required)
    const publicPaths = [
        "/api/health",
        "/api/health/live",
        "/api/health/ready",
        "/api/health/startup",
        "/api/auth/verify",  // Login endpoint must be public
        "/api/skills",
        "/api/assessment/types"
    ];

    const isPublic = publicPaths.some(p => path === p || path.startsWith(p + "/"));
    console.log(`[AUTH DEBUG] Path: ${path}, isPublic: ${isPublic}`);

    if (isPublic) {
        await next();
        return;
    }

    return verifyAuth(c, next);
});

// =============================================================================
// Global Error Handler
// =============================================================================

/**
 * GLOBAL ERROR HANDLER
 * Catches all errors and returns standardized response
 */
app.onError((err, c) => {
    // Get request ID for error correlation
    const requestId = c.get("requestId") || "unknown";

    // Handle CisoAIError (new centralized error types)
    if (isCisoAIError(err)) {
        logger.warn({ err, requestId, path: c.req.path }, "Request failed with CisoAIError");
        return c.json(err.toJSON(), err.statusCode as any);
    }

    // Handle legacy ApiError
    if (err instanceof ApiError) {
        logger.warn({ err, requestId, path: c.req.path }, "Request failed with ApiError");
        return sendError(c, err.statusCode, err.errorCode, err.message, err.details);
    }

    // Handle standard errors
    logger.error({ err, requestId, path: c.req.path }, "🔥 Global Error Handler Caught Exception");

    // In production, don't leak implementation details
    const message = process.env.NODE_ENV === "production"
        ? "An internal server error occurred"
        : err.message;

    return sendError(c, 500, "INTERNAL_ERROR", message, { requestId });
});

// GET /api/feed - Historical security feed
app.get("/api/feed", async (c) => {
    const items = await prisma.feedItem.findMany({
        orderBy: { createdAt: 'desc' },
        take: 100
    });
    return c.json(items);
});

// =============================================================================
// Register Modular Routes
// =============================================================================

registerRoutes(app);

// =============================================================================
// Initialize Systems
// =============================================================================

async function initializeSystems() {
    logger.info("🚀 Initializing TYGR Security Enterprise systems...");

    // 1. Bus Initialization
    try {
        Bus.init();
    } catch (err) {
        logger.warn("⚠️  Bus initialization failed, some real-time features may be degraded.");
    }

    // 2. Tool & Skill Registration
    try {
        await Tool.registerAll();
        await Skills.init();
    } catch (err) {
        logger.error({ err }, "❌ Critical: Tool/Skill initialization failed");
    }

    // 3. Database Connection & Seeding
    try {
        await prisma.$connect();
        logger.info("✅ Database Connected (Prisma)");

        // Seed Default Org
        await prisma.organization.upsert({
            where: { slug: "default" },
            update: {},
            create: {
                id: "default-org",
                name: "TYGR Security Operations",
                slug: "default"
            }
        });
        logger.info("✅ Default Organization Seeded");
    } catch (err) {
        logger.error({ err }, "❌ Database Connection Failed. Platform will run in EPHEMERAL MODE.");
        logger.warn("💡 Tip: Run 'npm run infra:up' to start Postgres/Redis via Docker.");
    }

    logger.info("✅ Systems initialization phase complete");
}

// =============================================================================
// Start Server
// =============================================================================

const PORT = parseInt(process.env.PORT || "3001");

initializeSystems().then(() => {
    try {
        const server = serve({ fetch: app.fetch, port: PORT, hostname: "0.0.0.0" }, () => {
            console.log(`
╔══════════════════════════════════════════════════════════════════╗
║            🛡️  TYGR Security + MedusaX Platform              ║
╚══════════════════════════════════════════════════════════════════╝

  📍 Server running at: http://localhost:${PORT}

  Route Modules:
    routes/health.ts        - Health probes (liveness/readiness/startup)
    routes/assessments.ts   - Assessment CRUD, planning, execution
    routes/findings.ts      - Finding CRUD, triage, export
    routes/assets.ts        - Asset management (MedusaX)
    routes/workspace.ts     - Workspace ops (ADMIN)
    routes/integrations.ts  - Jira/ServiceNow
    routes/dashboard.ts     - Stats, reports

  WebSocket Endpoints:
    WS   /ws/shell/:assessmentId  AI Shell connection
    WS   /ws/dashboard/:orgId     Dashboard live updates

`);
            new MedusaXWebSocketServer(server);
        });

        process.on("unhandledRejection", (reason, promise) => {
            logger.error({ promise, reason }, "Unhandled Rejection");
        });

        process.on("uncaughtException", (err) => {
            if ((err as any).code === "EADDRINUSE") {
                logger.error({ port: PORT }, "PORT CONFLICT: Port is already in use. Run: npm run cleanup");
                process.exit(1);
            }
            logger.error({ err }, "Uncaught Exception");
            process.exit(1);
        });

    } catch (err: any) {
        if (err.code === "EADDRINUSE") {
            logger.error({ port: PORT }, "Failed to start: Port is in use");
            process.exit(1);
        }
        throw err;
    }
});

export default app;



