import { MAX_INPUT_LENGTH, SENSITIVE_KEYS } from "./executor-config.js";
import { logger } from "../lib/logger.js";
import { redis } from "../core/db.js";

export function sanitizeInput(input: string, maxLength = MAX_INPUT_LENGTH): string {
    if (!input || typeof input !== "string") return "";

    let sanitized = input
        .replace(/[`$\\]/g, "")
        .replace(/[\r\n]+/g, " ")
        .replace(/<[^>]*>/g, "")
        .replace(/\{[\s\S]*?\}/g, "")
        .replace(/ignore\s+(previous|all|above)\s+(instructions?|prompts?)/gi, "[FILTERED]")
        .replace(/system\s*:\s*/gi, "[FILTERED]")
        .replace(/assistant\s*:\s*/gi, "[FILTERED]")
        .replace(/human\s*:\s*/gi, "[FILTERED]")
        .replace(/<\/?prompt>/gi, "[FILTERED]")
        .replace(/\[\[(.*?)\]\]/g, "[FILTERED]")
        .slice(0, maxLength)
        .trim();

    return sanitized;
}

export function redactSensitive(obj: any): any {
    if (typeof obj !== 'object' || obj === null) return obj;

    const redacted = Array.isArray(obj) ? [...obj] : { ...obj };

    for (const key of Object.keys(redacted)) {
        if (SENSITIVE_KEYS.some(s => key.toLowerCase().includes(s))) {
            redacted[key] = "[REDACTED]";
        } else if (typeof redacted[key] === 'object') {
            redacted[key] = redactSensitive(redacted[key]);
        }
    }

    return redacted;
}

export async function logIntelligence(
    sessionId: string,
    text: string,
    type: "info" | "output" | "thinking" = "info"
) {
    const prefix = type === "thinking" ? "[CisoAI-Thinking]" : "[CisoAI-Intelligence]";
    logger.info(`[INTEL] ${text}`);
    await redis.publish("live-console", JSON.stringify({
        sessionId,
        type,
        content: `${prefix} ${text}`,
        timestamp: new Date().toISOString()
    }));
}
