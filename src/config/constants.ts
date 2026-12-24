/**
 * CisoAI Configuration Constants
 * 
 * Centralized configuration for all magic numbers and constants.
 */

// =============================================================================
// AI / Executor Configuration
// =============================================================================

export const EXECUTOR = {
    /** Default model for standard reasoning */
    DEFAULT_MODEL: "claude-3-haiku-20240307",
    /** Sonnet model for deep thinking */
    SONNET_MODEL: "claude-sonnet-4-20250514",
    /** Maximum tokens for reasoning output */
    MAX_TOKENS: 4096,
    /** API retry configuration */
    MAX_RETRIES: 3,
    RETRY_BASE_DELAY_MS: 1000,
    /** Tool execution timeout (60 seconds) */
    TOOL_TIMEOUT_MS: 60_000,
    /** Maximum input length for sanitization */
    MAX_INPUT_LENGTH: 500,
    /** Pause check interval (ms) */
    PAUSE_CHECK_INTERVAL_MS: 2000,
} as const;

// =============================================================================
// Tool Execution Configuration
// =============================================================================

export const TOOL = {
    /** Default command timeout (5 minutes) */
    DEFAULT_TIMEOUT_MS: 300_000,
    /** Maximum output size in bytes (1MB) */
    MAX_OUTPUT_SIZE: 1_000_000,
} as const;

// =============================================================================
// Rate Limiting Configuration
// =============================================================================

export const RATE_LIMIT = {
    /** Default window in seconds */
    DEFAULT_WINDOW_SECONDS: 60,
    /** Default max requests per window */
    DEFAULT_MAX_REQUESTS: 60,
    /** Health check interval for Redis */
    HEALTH_CHECK_INTERVAL_MS: 5000,
} as const;

// =============================================================================
// Security Configuration
// =============================================================================

export const SECURITY = {
    /** Sensitive keys to redact from logs */
    SENSITIVE_KEYS: [
        "password",
        "token",
        "secret",
        "key",
        "apiKey",
        "auth",
        "credential",
        "authorization",
    ],
    /** Blocked dangerous commands */
    BLOCKED_COMMANDS: [
        "rm", "mkfs", "dd", "fdisk", "parted", "wipefs",
        "init", "shutdown", "reboot", "poweroff", "halt",
        "passwd", "useradd", "userdel", "groupadd",
    ],
} as const;

// =============================================================================
// Intensity Presets
// =============================================================================

export const INTENSITY_PRESETS = {
    stealth: { maxLoops: 15, phaseTimeout: 10 * 60 * 1000 },
    balanced: { maxLoops: 10, phaseTimeout: 5 * 60 * 1000 },
    aggressive: { maxLoops: 6, phaseTimeout: 3 * 60 * 1000 },
    extreme: { maxLoops: 4, phaseTimeout: 2 * 60 * 1000 },
} as const;

// =============================================================================
// Thinking Configuration
// =============================================================================

export const THINKING_CONFIG = {
    standard: {
        model: EXECUTOR.DEFAULT_MODEL,
        temperature: 0.3,
        thinking: null,
    },
    deep: {
        model: EXECUTOR.SONNET_MODEL,
        temperature: 1,
        thinking: { type: "enabled" as const, budget_tokens: 5000 },
    },
    ultrathink: {
        model: EXECUTOR.SONNET_MODEL,
        temperature: 1,
        thinking: { type: "enabled" as const, budget_tokens: 16000 },
    },
} as const;

// =============================================================================
// API Configuration
// =============================================================================

export const API = {
    /** API version prefix */
    VERSION: "v1",
    /** Default pagination limit */
    DEFAULT_PAGE_LIMIT: 50,
    /** Maximum pagination limit */
    MAX_PAGE_LIMIT: 100,
} as const;

// =============================================================================
// Server Configuration
// =============================================================================

export const SERVER = {
    /** Default port */
    DEFAULT_PORT: 3001,
    /** Heartbeat interval (ms) */
    HEARTBEAT_INTERVAL_MS: 5000,
} as const;



