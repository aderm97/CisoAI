import { PrismaClient } from "@prisma/client";
import Redis from "ioredis";
import dotenv from "dotenv";
import { logger } from "../lib/logger.js";

dotenv.config();

// Prisma Client for PostgreSQL persistence
export const prisma = new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"], // Reduced log verbosity
});

// Redis Client for real-time pub/sub and caching
const redisUrl = process.env.REDIS_URL || "redis://127.0.0.1:6380";
// @ts-ignore: IORedis ESM/CJS interop issue
export const redis = new Redis(redisUrl, {
    family: 4, // Force IPv4
    maxRetriesPerRequest: null, // BullMQ recommendation
    retryStrategy(times: number) {
        return Math.min(times * 50, 2000);
    },
    reconnectOnError() {
        return true;
    }
});

// Dedicated Subscriber Client
// @ts-ignore
const redisSub = new Redis(redisUrl, { family: 4 });

const subscribers = new Map<string, Set<(message: string) => void>>();

redisSub.on("message", (channel: string, message: string) => {
    const callbacks = subscribers.get(channel);
    if (callbacks) {
        callbacks.forEach(callback => callback(message));
    }
});

// Handle Redis connection errors to prevent process crash
redis.on("error", (err: Error) => {
    if (process.env.NODE_ENV === "development") {
        // Silently log during dev, or use a more subtle warning
        // but DON'T let it crash the process with unhandled error
    } else {
        logger.error({ err: err.message }, "[REDIS] Error");
    }
});

// Safe Pub/Sub Utilities
export const safePublish = async (channel: string, message: string) => {
    if (redis.status === "ready") {
        try {
            await redis.publish(channel, message);
            return true;
        } catch (error) {
            logger.warn({ channel, error }, "[REDIS] Publish failed");
            return false;
        }
    }
    logger.error({ channel }, "[REDIS] Cannot publish: client not ready");
    return false;
};

export const safeSubscribe = (channel: string, callback: (message: string) => void) => {
    if (!subscribers.has(channel)) {
        subscribers.set(channel, new Set());
        redisSub.subscribe(channel).catch((err: Error) => {
            logger.error({ channel, err }, "[REDIS] Subscription failed");
        });
    }

    subscribers.get(channel)!.add(callback);

    return () => {
        const callbacks = subscribers.get(channel);
        if (callbacks) {
            callbacks.delete(callback);
            if (callbacks.size === 0) {
                subscribers.delete(channel);
                redisSub.unsubscribe(channel).catch(() => { });
            }
        }
    };
};

// Internal bridge to ensure Bus events are also cross-process when Redis is up
export const bridgeBusToRedis = (_bus: any) => {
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
            logger.warn("[DB] Persistence failed, operating in MEMORY-ONLY feed mode");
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
        logger.error({ error }, "[DB] Failed to publish to feed");
        return null;
    }
};

// Shutdown handler
export const closeConnections = async () => {
    await prisma.$disconnect();
    await redis.quit();
    await redisSub.quit();
};




