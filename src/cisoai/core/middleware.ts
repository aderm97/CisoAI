/**
 * CisoAI Middleware Pipeline
 *
 * Pluggable middleware system for Claude API with:
 * - Logging middleware
 * - Metrics tracking (tokens, latency, costs)
 * - Rate limiting
 * - Caching (optional)
 */

import { randomUUID } from "crypto";
import {
    type Middleware,
    type MiddlewareContext,
    type MiddlewareNext,
    type StreamEvent,
} from "./types.js";

// =============================================================================
// Middleware Pipeline
// =============================================================================

export class MiddlewarePipeline {
    private middlewares: Middleware[] = [];

    /**
     * Add middleware to the pipeline
     */
    use(middleware: Middleware): this {
        this.middlewares.push(middleware);
        return this;
    }

    /**
     * Execute the pipeline with the given context and final handler
     */
    async execute(
        ctx: MiddlewareContext,
        handler: () => Promise<AsyncIterable<StreamEvent>>
    ): Promise<AsyncIterable<StreamEvent>> {
        // Build middleware chain from end to start
        let current: MiddlewareNext = handler;

        for (let i = this.middlewares.length - 1; i >= 0; i--) {
            const middleware = this.middlewares[i];
            const next = current;
            current = () => middleware.process(ctx, next);
        }

        return current();
    }

    /**
     * Get list of middleware names
     */
    getMiddlewareNames(): string[] {
        return this.middlewares.map(m => m.name);
    }
}

// =============================================================================
// Logging Middleware
// =============================================================================

export class LoggingMiddleware implements Middleware {
    name = "LoggingMiddleware";
    private logger: typeof console;

    constructor(logger: typeof console = console) {
        this.logger = logger;
    }

    async process(
        ctx: MiddlewareContext,
        next: MiddlewareNext
    ): Promise<AsyncIterable<StreamEvent>> {
        const { sessionId, requestId, model, messages } = ctx;

        this.logger.log(
            `[${this.name}] Request ${requestId} | Session: ${sessionId} | Model: ${model} | Messages: ${messages.length}`
        );

        const startTime = Date.now();
        let eventCount = 0;
        let toolCallCount = 0;
        let errorCount = 0;

        try {
            const stream = await next();

            // Wrap the stream to count events
            async function* wrappedStream(): AsyncIterable<StreamEvent> {
                for await (const event of stream) {
                    eventCount++;
                    if (event.type === "tool_use") toolCallCount++;
                    if (event.type === "error") errorCount++;
                    yield event;
                }
            }

            return wrappedStream();
        } finally {
            const duration = Date.now() - startTime;
            this.logger.log(
                `[${this.name}] Request ${requestId} completed | Duration: ${duration}ms | Events: ${eventCount} | Tools: ${toolCallCount} | Errors: ${errorCount}`
            );
        }
    }
}

// =============================================================================
// Metrics Middleware
// =============================================================================

export interface MetricsData {
    requestId: string;
    sessionId: string;
    model: string;
    startTime: number;
    endTime?: number;
    duration?: number;
    inputTokens?: number;
    outputTokens?: number;
    cacheReadTokens?: number;
    cacheWriteTokens?: number;
    toolCalls: number;
    errors: number;
    estimatedCost?: number;
}

export type MetricsCallback = (metrics: MetricsData) => void;

export class MetricsMiddleware implements Middleware {
    name = "MetricsMiddleware";
    private callback: MetricsCallback;
    private costPerInputToken: number;
    private costPerOutputToken: number;

    constructor(
        callback: MetricsCallback,
        options: { costPerInputToken?: number; costPerOutputToken?: number } = {}
    ) {
        this.callback = callback;
        this.costPerInputToken = options.costPerInputToken ?? 0.000003; // Claude 3.5 Sonnet default
        this.costPerOutputToken = options.costPerOutputToken ?? 0.000015;
    }

    async process(
        ctx: MiddlewareContext,
        next: MiddlewareNext
    ): Promise<AsyncIterable<StreamEvent>> {
        const metrics: MetricsData = {
            requestId: ctx.requestId,
            sessionId: ctx.sessionId,
            model: ctx.model,
            startTime: ctx.startTime,
            toolCalls: 0,
            errors: 0,
        };

        const stream = await next();
        const self = this;

        async function* wrappedStream(): AsyncIterable<StreamEvent> {
            try {
                for await (const event of stream) {
                    if (event.type === "tool_use") metrics.toolCalls++;
                    if (event.type === "error") metrics.errors++;

                    // Extract token usage from complete event
                    if (event.type === "complete" && typeof event.data === "object") {
                        const data = event.data as Record<string, unknown>;
                        const usage = data.usage as Record<string, number> | undefined;
                        if (usage) {
                            metrics.inputTokens = usage.input_tokens;
                            metrics.outputTokens = usage.output_tokens;
                            metrics.cacheReadTokens = usage.cache_read_input_tokens;
                            metrics.cacheWriteTokens = usage.cache_creation_input_tokens;
                        }
                    }

                    yield event;
                }
            } finally {
                metrics.endTime = Date.now();
                metrics.duration = metrics.endTime - metrics.startTime;

                // Calculate estimated cost
                if (metrics.inputTokens && metrics.outputTokens) {
                    metrics.estimatedCost =
                        metrics.inputTokens * self.costPerInputToken +
                        metrics.outputTokens * self.costPerOutputToken;
                }

                self.callback(metrics);
            }
        }

        return wrappedStream();
    }
}

// =============================================================================
// Rate Limit Middleware
// =============================================================================

export class RateLimitMiddleware implements Middleware {
    name = "RateLimitMiddleware";
    private requestCounts: Map<string, { count: number; resetTime: number }> = new Map();
    private maxRequestsPerMinute: number;

    constructor(options: { maxRequestsPerMinute?: number } = {}) {
        this.maxRequestsPerMinute = options.maxRequestsPerMinute ?? 60;
    }

    async process(
        ctx: MiddlewareContext,
        next: MiddlewareNext
    ): Promise<AsyncIterable<StreamEvent>> {
        const now = Date.now();
        const key = ctx.sessionId;

        // Check request rate limit
        const requestData = this.requestCounts.get(key) ?? { count: 0, resetTime: now + 60000 };

        if (now > requestData.resetTime) {
            requestData.count = 0;
            requestData.resetTime = now + 60000;
        }

        if (requestData.count >= this.maxRequestsPerMinute) {
            const waitTime = requestData.resetTime - now;
            throw new Error(`Rate limit exceeded. Try again in ${Math.ceil(waitTime / 1000)}s`);
        }

        requestData.count++;
        this.requestCounts.set(key, requestData);

        return next();
    }

    /**
     * Reset rate limits for a session
     */
    reset(sessionId: string): void {
        this.requestCounts.delete(sessionId);
    }

    /**
     * Get current rate limit status
     */
    getStatus(sessionId: string): { requests: number; resetIn: number } {
        const now = Date.now();
        const data = this.requestCounts.get(sessionId);

        if (!data || now > data.resetTime) {
            return { requests: 0, resetIn: 60 };
        }

        return {
            requests: data.count,
            resetIn: Math.ceil((data.resetTime - now) / 1000),
        };
    }
}

// =============================================================================
// Tool Interceptor Middleware
// =============================================================================

export type ToolExecutor = (
    toolCall: { id: string; name: string; input: unknown }
) => Promise<{ content: string; isError?: boolean }>;

export class ToolInterceptorMiddleware implements Middleware {
    name = "ToolInterceptorMiddleware";
    private executor: ToolExecutor;

    constructor(executor: ToolExecutor) {
        this.executor = executor;
    }

    async process(
        _ctx: MiddlewareContext,
        next: MiddlewareNext
    ): Promise<AsyncIterable<StreamEvent>> {
        const stream = await next();
        const self = this;

        async function* wrappedStream(): AsyncIterable<StreamEvent> {
            for await (const event of stream) {
                yield event;

                // When we see a tool_use, execute it and yield the result
                if (event.type === "tool_use") {
                    const toolCall = event.data as { id: string; name: string; input: unknown };

                    try {
                        const result = await self.executor(toolCall);

                        yield {
                            type: "tool_result",
                            data: {
                                toolUseId: toolCall.id,
                                content: result.content,
                                isError: result.isError,
                            },
                            timestamp: Date.now(),
                        };
                    } catch (error) {
                        yield {
                            type: "tool_result",
                            data: {
                                toolUseId: toolCall.id,
                                content: `Error executing tool: ${error}`,
                                isError: true,
                            },
                            timestamp: Date.now(),
                        };
                    }
                }
            }
        }

        return wrappedStream();
    }
}

// =============================================================================
// Default Pipeline Factory
// =============================================================================

export function createDefaultPipeline(options: {
    logger?: typeof console;
    metricsCallback?: MetricsCallback;
    toolExecutor?: ToolExecutor;
    rateLimits?: { maxRequestsPerMinute?: number; maxTokensPerMinute?: number };
}): MiddlewarePipeline {
    const pipeline = new MiddlewarePipeline();

    // Logging is always first
    pipeline.use(new LoggingMiddleware(options.logger));

    // Rate limiting before API calls
    if (options.rateLimits) {
        pipeline.use(new RateLimitMiddleware(options.rateLimits));
    }

    // Metrics tracking
    if (options.metricsCallback) {
        pipeline.use(new MetricsMiddleware(options.metricsCallback));
    }

    // Tool execution interception
    if (options.toolExecutor) {
        pipeline.use(new ToolInterceptorMiddleware(options.toolExecutor));
    }

    return pipeline;
}

// =============================================================================
// Utility: Create Middleware Context
// =============================================================================

export function createMiddlewareContext(
    sessionId: string,
    model: string,
    messages: MiddlewareContext["messages"],
    tools?: MiddlewareContext["tools"]
): MiddlewareContext {
    return {
        sessionId,
        requestId: randomUUID(),
        startTime: Date.now(),
        model,
        messages,
        tools,
        metadata: {},
    };
}



