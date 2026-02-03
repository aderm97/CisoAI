/**
 * CisoAI Core Module Index
 *
 * Exports all core types and classes for the multi-agent security platform.
 */

// Types
export * from "./types.js";

// Middleware
export {
    MiddlewarePipeline,
    LoggingMiddleware,
    MetricsMiddleware,
    RateLimitMiddleware,
    ToolInterceptorMiddleware,
    createDefaultPipeline,
    createMiddlewareContext,
    type MetricsData,
    type MetricsCallback,
    type ToolExecutor,
} from "./middleware.js";

// Client
export {
    CisoAIClient,
    createClient,
    createSecurityClient,
    type CisoAIClientConfig,
    type StreamRequest,
} from "./client.js";

// Streaming
export {
    SSEParser,
    ResponseAccumulator,
    parseSSEStream,
    type SSEParserOptions,
    type AccumulatedResponse,
} from "./streaming.js";



