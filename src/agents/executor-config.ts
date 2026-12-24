import { type ThinkingConfig } from "./executor-types.js";

export const DEFAULT_MODEL = "claude-3-haiku-20240307";
export const SONNET_MODEL = "claude-sonnet-4-20250514";
export const MAX_TOKENS = 20000;
export const MAX_RETRIES = 3;
export const RETRY_BASE_DELAY_MS = 1000;
export const TOOL_TIMEOUT_MS = 60000;
export const MAX_INPUT_LENGTH = 500;
export const SENSITIVE_KEYS = ["password", "token", "secret", "key", "apiKey", "auth", "credential"];
export const PAUSE_CHECK_INTERVAL_MS = 2000;

export const THINKING_CONFIG: Record<"standard" | "deep" | "ultrathink", ThinkingConfig> = {
    standard: {
        model: DEFAULT_MODEL,
        temperature: 0.3,
        thinking: null
    },
    deep: {
        model: SONNET_MODEL,
        temperature: 1,
        thinking: { type: "enabled", budget_tokens: 5000 }
    },
    ultrathink: {
        model: SONNET_MODEL,
        temperature: 1,
        thinking: { type: "enabled", budget_tokens: 16000 }
    }
};

export const INTENSITY_PRESETS = {
    stealth: { maxLoops: 15, phaseTimeout: 10 * 60 * 1000 },
    balanced: { maxLoops: 10, phaseTimeout: 5 * 60 * 1000 },
    aggressive: { maxLoops: 6, phaseTimeout: 3 * 60 * 1000 },
    extreme: { maxLoops: 4, phaseTimeout: 2 * 60 * 1000 }
} as const;
