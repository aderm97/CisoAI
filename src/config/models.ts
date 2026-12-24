/**
 * CisoAI Centralized Model Configuration
 *
 * SECURITY: Single source of truth for all AI model identifiers
 * to ensure consistency and simplify security audits.
 */

// =============================================================================
// Model Identifiers
// =============================================================================

/** Fast, cost-effective model for utility tasks */
export const MODEL_FAST = "claude-3-haiku-20240307";

/** Balanced model for complex reasoning and agentic tasks */
export const MODEL_BALANCED = "claude-sonnet-4-20250514";

/** Latest Sonnet for streaming and interactive shell */
export const MODEL_STREAMING = "claude-sonnet-4-5-20250929";

// =============================================================================
// Default Configuration
// =============================================================================

export const AI_CONFIG = {
    /** Default model for most operations */
    defaultModel: MODEL_BALANCED,

    /** Model for executor reasoning loops */
    executorModel: MODEL_BALANCED,

    /** Model for interactive shell */
    shellModel: MODEL_STREAMING,

    /** Model for fast operations like tool analysis */
    fastModel: MODEL_FAST,

    /** Default max tokens */
    maxTokens: 8192,

    /** Default temperature */
    temperature: 0.7,
} as const;



