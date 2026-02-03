/**
 * CisoAI Streaming Client
 *
 * Main client for Claude API with:
 * - Streaming responses token-by-token
 * - Tool use interception mid-stream
 * - Middleware pipeline integration
 * - Retry logic with exponential backoff
 */

import Anthropic from "@anthropic-ai/sdk";
import {
    type StreamEvent,
    type ToolCall,
    type ToolResult,
    type ToolDefinition,
    type Message,
} from "./types.js";
import {
    MiddlewarePipeline,
    createDefaultPipeline,
    createMiddlewareContext,
    type MetricsCallback,
    type ToolExecutor,
} from "./middleware.js";

// =============================================================================
// Configuration
// =============================================================================

const DEFAULT_MODEL = "claude-sonnet-4-20250514";
const MAX_RETRIES = 3;
const RETRY_BASE_DELAY_MS = 1000;
const MAX_TOKENS = 8192;

// =============================================================================
// Client Configuration
// =============================================================================

export interface CisoAIClientConfig {
    /** Anthropic API key (defaults to ANTHROPIC_API_KEY env) */
    apiKey?: string;
    /** Default model to use */
    model?: string;
    /** Maximum tokens for output */
    maxTokens?: number;
    /** Custom middleware pipeline */
    pipeline?: MiddlewarePipeline;
    /** Enable logging middleware */
    enableLogging?: boolean;
    /** Metrics callback */
    onMetrics?: MetricsCallback;
    /** Tool executor for automatic tool execution */
    toolExecutor?: ToolExecutor;
    /** Rate limit settings */
    rateLimits?: { maxRequestsPerMinute?: number; maxTokensPerMinute?: number };
}

export interface StreamRequest {
    sessionId: string;
    messages: Message[];
    systemPrompt?: string;
    tools?: ToolDefinition[];
    temperature?: number;
    maxTokens?: number;
    /** Enable extended thinking */
    thinking?: { type: "enabled"; budget_tokens: number };
}

// =============================================================================
// CisoAI Client
// =============================================================================

export class CisoAIClient {
    private anthropic: Anthropic;
    private model: string;
    private maxTokens: number;
    private pipeline: MiddlewarePipeline;

    constructor(config: CisoAIClientConfig = {}) {
        this.anthropic = new Anthropic({
            apiKey: config.apiKey,
        });
        this.model = config.model ?? DEFAULT_MODEL;
        this.maxTokens = config.maxTokens ?? MAX_TOKENS;

        // Set up middleware pipeline
        if (config.pipeline) {
            this.pipeline = config.pipeline;
        } else {
            this.pipeline = createDefaultPipeline({
                logger: config.enableLogging !== false ? console : undefined,
                metricsCallback: config.onMetrics,
                toolExecutor: config.toolExecutor,
                rateLimits: config.rateLimits,
            });
        }
    }

    /**
     * Stream responses from Claude with middleware processing
     */
    async *stream(request: StreamRequest): AsyncGenerator<StreamEvent> {
        const ctx = createMiddlewareContext(
            request.sessionId,
            this.model,
            request.messages,
            request.tools
        );

        const self = this;

        // Create the raw stream handler
        const handler = async () => self.createRawStream(request);

        // Execute through middleware pipeline
        const processedStream = await this.pipeline.execute(ctx, handler);

        for await (const event of processedStream) {
            yield event;
        }
    }

    /**
     * Create raw stream from Anthropic API
     */
    private async createRawStream(request: StreamRequest): Promise<AsyncIterable<StreamEvent>> {
        const self = this;

        async function* generate(): AsyncIterable<StreamEvent> {
            let retries = 0;

            while (retries < MAX_RETRIES) {
                try {
                    const stream = await self.anthropic.messages.stream({
                        model: self.model,
                        max_tokens: request.maxTokens ?? self.maxTokens,
                        temperature: request.temperature ?? 0.7,
                        system: request.systemPrompt,
                        messages: request.messages.map(m => ({
                            role: m.role as "user" | "assistant",
                            content: m.content,
                        })),
                        tools: request.tools?.map(t => ({
                            name: t.name,
                            description: t.description,
                            input_schema: t.input_schema as Anthropic.Tool.InputSchema,
                        })),
                        // Add thinking if specified
                        ...(request.thinking && {
                            thinking: request.thinking,
                        }),
                    } as Anthropic.MessageStreamParams);

                    // Process stream events
                    let currentToolCall: Partial<ToolCall> | null = null;
                    let accumulatedText = "";
                    let accumulatedInput = "";

                    for await (const event of stream) {
                        const timestamp = Date.now();

                        switch (event.type) {
                            case "content_block_start":
                                if (event.content_block.type === "tool_use") {
                                    currentToolCall = {
                                        id: event.content_block.id,
                                        name: event.content_block.name,
                                        input: {},
                                    };
                                    accumulatedInput = "";
                                } else if ((event.content_block as any).type === "thinking") {
                                    // Handle thinking block
                                    yield {
                                        type: "thinking",
                                        data: { thinking: "" },
                                        timestamp,
                                    };
                                }
                                break;

                            case "content_block_delta":
                                if (event.delta.type === "text_delta") {
                                    accumulatedText += event.delta.text;
                                    yield {
                                        type: "text",
                                        data: { text: event.delta.text },
                                        timestamp,
                                    };
                                } else if ((event.delta as any).type === "input_json_delta") {
                                    accumulatedInput += (event.delta as any).partial_json;
                                } else if ((event.delta as any).type === "thinking_delta") {
                                    yield {
                                        type: "thinking",
                                        data: { thinking: (event.delta as any).thinking },
                                        timestamp,
                                    };
                                }
                                break;

                            case "content_block_stop":
                                if (currentToolCall) {
                                    // Parse accumulated input JSON
                                    try {
                                        currentToolCall.input = JSON.parse(accumulatedInput || "{}");
                                    } catch {
                                        currentToolCall.input = { raw: accumulatedInput };
                                    }

                                    yield {
                                        type: "tool_use",
                                        data: currentToolCall as ToolCall,
                                        timestamp,
                                    };

                                    currentToolCall = null;
                                    accumulatedInput = "";
                                }
                                break;

                            case "message_stop":
                                yield {
                                    type: "complete",
                                    data: {
                                        text: accumulatedText,
                                        usage: (stream as any).finalMessage?.usage,
                                    },
                                    timestamp,
                                };
                                break;
                        }
                    }

                    // Successful - exit retry loop
                    return;
                } catch (error: any) {
                    retries++;

                    // Check if retryable
                    const isRateLimited = error.status === 429;
                    const isOverloaded = error.status === 529;
                    const isRetryable = isRateLimited || isOverloaded;

                    if (!isRetryable || retries >= MAX_RETRIES) {
                        yield {
                            type: "error",
                            data: {
                                message: error.message,
                                code: error.status,
                                retries,
                            },
                            timestamp: Date.now(),
                        };
                        return;
                    }

                    // Exponential backoff
                    const delay = RETRY_BASE_DELAY_MS * Math.pow(2, retries - 1);
                    await new Promise(resolve => setTimeout(resolve, delay));
                }
            }
        }

        return generate();
    }

    /**
     * Execute a tool and resume streaming with the result
     */
    async *streamWithToolExecution(
        request: StreamRequest,
        executor: ToolExecutor
    ): AsyncGenerator<StreamEvent> {
        const messages = [...request.messages];
        let continueLoop = true;

        while (continueLoop) {
            const toolCalls: ToolCall[] = [];
            const toolResults: ToolResult[] = [];

            // Stream until we hit tool use or complete
            for await (const event of this.stream({ ...request, messages })) {
                yield event;

                if (event.type === "tool_use") {
                    toolCalls.push(event.data as ToolCall);
                }

                if (event.type === "complete" || event.type === "error") {
                    continueLoop = false;
                }
            }

            // If we have tool calls, execute them and continue
            if (toolCalls.length > 0) {
                continueLoop = true;

                // Execute all tool calls
                for (const toolCall of toolCalls) {
                    const result = await executor(toolCall);
                    toolResults.push({
                        toolUseId: toolCall.id,
                        content: result.content,
                        isError: result.isError,
                    });

                    // Emit tool result event
                    yield {
                        type: "tool_result",
                        data: toolResults[toolResults.length - 1],
                        timestamp: Date.now(),
                    };
                }

                // Add assistant message with tool use
                messages.push({
                    role: "assistant",
                    content: toolCalls.map(tc => ({
                        type: "tool_use" as const,
                        id: tc.id,
                        name: tc.name,
                        input: tc.input,
                    })),
                });

                // Add tool results
                messages.push({
                    role: "user",
                    content: toolResults.map(tr => ({
                        type: "tool_result" as const,
                        tool_use_id: tr.toolUseId,
                        content: typeof tr.content === "string" ? tr.content : JSON.stringify(tr.content),
                    })),
                });
            }
        }
    }

    /**
     * Get the middleware pipeline for customization
     */
    getPipeline(): MiddlewarePipeline {
        return this.pipeline;
    }

    /**
     * Set a new middleware pipeline
     */
    setPipeline(pipeline: MiddlewarePipeline): void {
        this.pipeline = pipeline;
    }
}

// =============================================================================
// Factory Functions
// =============================================================================

/**
 * Create a default CisoAI client
 */
export function createClient(config?: CisoAIClientConfig): CisoAIClient {
    return new CisoAIClient(config);
}

/**
 * Create a client optimized for security assessments
 */
export function createSecurityClient(
    toolExecutor: ToolExecutor,
    onMetrics?: MetricsCallback
): CisoAIClient {
    return new CisoAIClient({
        model: "claude-sonnet-4-20250514",
        maxTokens: 8192,
        enableLogging: true,
        onMetrics,
        toolExecutor,
        rateLimits: {
            maxRequestsPerMinute: 30,
            maxTokensPerMinute: 100000,
        },
    });
}



