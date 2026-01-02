import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import pg from "pg";
import Redis from "ioredis";
import dotenv from "dotenv";
import { EventEmitter } from "events";

dotenv.config();

// Local fallback for pub/sub when Redis is unavailable
const localEvents = new EventEmitter();
localEvents.setMaxListeners(100);

// Prisma Client for PostgreSQL persistence using the v7 Adapter pattern
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const adapter = new PrismaPg(pool);

export const prisma = new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === "development" ? ["query", "error", "warn"] : ["error"],
});

// Redis Client for real-time pub/sub and caching
const redisUrl = process.env.REDIS_URL || "redis://127.0.0.1:6380";
export const redis = new Redis(redisUrl, {
    family: 4, // Force IPv4
    maxRetriesPerRequest: 3,
    retryStrategy(times) {
        const delay = Math.min(times * 50, 2000);
        return delay;
    },
    reconnectOnError(err) {
        return true;
    }
});

// Handle Redis connection errors to prevent process crash
redis.on("error", (err) => {
    if (process.env.NODE_ENV === "development") {
        // Silently log during dev, or use a more subtle warning
        // but DON'T let it crash the process with unhandled error
    } else {
        console.error("[REDIS] ❌ Error:", err.message);
    }
});

// Safe Pub/Sub Utilities that fall back to local events if Redis is disconnected
export const safePublish = async (channel: string, message: string) => {
    // 1. Always publish to local listeners
    localEvents.emit(channel, message);

    // 2. Try publishing to Redis if connected
    if (redis.status === "ready") {
        try {
            await redis.publish(channel, message);
        } catch (error) {
            console.warn(`[REDIS] Publish failed for ${channel}, using local fallback.`);
        }
    }
};

export const safeSubscribe = (channel: string, callback: (message: string) => void) => {
    // 1. Subscribe to local events
    localEvents.on(channel, callback);

    // 2. Subscribe to Redis if status is ready
    let redisSub: Redis | null = null;
    if (redis.status === "ready") {
        redisSub = new Redis(redisUrl);
        redisSub.subscribe(channel);
        redisSub.on("message", (chan, msg) => {
            if (chan === channel) {
                // To avoid duplicate events if local was also emitted in the same process,
                // we'd normally deduplicate, but for dev fallback, double-firing is safer than no firing.
                // In production, redis is the source of truth.
                callback(msg); // FIXED: actually call the callback! 
            }
        });
    }

    return () => {
        localEvents.off(channel, callback);
        if (redisSub) {
            redisSub.quit();
        }
    };
};

// Internal bridge to ensure Bus events are also cross-process when Redis is up
export const bridgeBusToRedis = (bus: any) => {
    // This will be implemented in bus.ts to avoid circular deps
};

// Helper for publishing to the Security Feed
export const publishToFeed = async (assessmentId: string, data: {
    type: "DISCOVERY" | "INTELLIGENCE" | "REMEDIATION" | "SCAN";
    title: string;
    description: string;
    department?: string;
    impact?: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";
    metadata?: any;
}) => {
    try {
        // 1. Persist to Postgres
        let feedItem;
        try {
            feedItem = await prisma.feedItem.create({
                data: {
                    assessmentId,
                    type: data.type,
                    title: data.title,
                    description: data.description,
                    department: data.department || "General",
                    impact: data.impact || "MEDIUM",
                    metadata: data.metadata || {},
                },
            });
        } catch (dbErr) {
            console.warn("[DB] Persistence failed, operating in MEMORY-ONLY feed mode.");
            feedItem = {
                id: `mem-${Date.now()}`,
                assessmentId,
                ...data,
                createdAt: new Date()
            };
        }

        // 2. Use safePublish for real-time UI updates
        await safePublish("security-feed", JSON.stringify(feedItem));

        return feedItem;
    } catch (error) {
        console.error("[DB] Failed to publish to feed:", error);
        return null;
    }
};

// Shutdown handler
export const closeConnections = async () => {
    await prisma.$disconnect();
    await redis.quit();
};

