/**
 * Environment Variable Validation
 * 
 * Validates required environment variables at startup.
 * Exits with fatal error if required vars are missing.
 */

import { logger } from "./logger.js";

interface EnvConfig {
    required: string[];
    optional: { name: string; fallback?: string }[];
}

const ENV_CONFIG: EnvConfig = {
    required: [
        "DATABASE_URL",
        // AUTH_SECRET checked separately (can be NEXTAUTH_SECRET)
    ],
    optional: [
        { name: "REDIS_URL", fallback: "redis://127.0.0.1:6379" },
        { name: "ANTHROPIC_API_KEY" },
        { name: "CORS_ORIGINS" },
        { name: "PORT", fallback: "3001" }
    ]
};

/**
 * Validate required environment variables at startup.
 * Exits process with code 1 if critical vars are missing.
 */
export function validateEnvironment(): void {
    const missing: string[] = [];

    // Special handling for AUTH_SECRET (can be NEXTAUTH_SECRET)
    if (!process.env.AUTH_SECRET && !process.env.NEXTAUTH_SECRET) {
        missing.push("AUTH_SECRET (or NEXTAUTH_SECRET)");
    }

    // Check other required vars
    for (const key of ENV_CONFIG.required) {
        if (!process.env[key]) {
            missing.push(key);
        }
    }

    if (missing.length > 0) {
        logger.fatal({ missing }, "Missing required environment variables - cannot start server");
        process.exit(1);
    }

    // Log optional vars status
    for (const opt of ENV_CONFIG.optional) {
        if (!process.env[opt.name]) {
            if (opt.fallback) {
                logger.warn({ var: opt.name, fallback: opt.fallback }, "Using default value for optional env var");
            } else if (opt.name === "ANTHROPIC_API_KEY") {
                logger.warn({ var: opt.name }, "ANTHROPIC_API_KEY not set - AI planning will fail unless MOCK_MODE=true");
            }
        }
    }

    logger.info("Environment validation passed");
}




