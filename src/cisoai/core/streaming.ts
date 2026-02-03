/**
 * CisoAI Streaming Parser
 *
 * SSE parser that handles partial chunks from the Anthropic API.
 * Supports reconnection and chunk buffering.
 */

import { type StreamEvent } from "./types.js";

// =============================================================================
// SSE Parser
// =============================================================================

export interface SSEParserOptions {
    /** Called when a message is parsed */
    onMessage: (event: StreamEvent) => void;
    /** Called on parse error */
    onError?: (error: Error) => void;
    /** Called on stream end */
    onEnd?: () => void;
}

export class SSEParser {
    private buffer = "";
    private currentEvent: Partial<{ event: string; data: string }> = {};
    private options: SSEParserOptions;

    constructor(options: SSEParserOptions) {
        this.options = options;
    }

    /**
     * Feed a chunk of data to the parser
     */
    feed(chunk: string): void {
        this.buffer += chunk;
        this.processBuffer();
    }

    /**
     * Process buffered data for complete SSE messages
     */
    private processBuffer(): void {
        const lines = this.buffer.split("\n");

        // Keep the last incomplete line in the buffer
        this.buffer = lines.pop() ?? "";

        for (const line of lines) {
            this.processLine(line);
        }
    }

    /**
     * Process a single SSE line
     */
    private processLine(line: string): void {
        // Empty line = message complete
        if (line === "" || line === "\r") {
            if (this.currentEvent.data !== undefined) {
                this.emitEvent();
            }
            return;
        }

        // Comment line
        if (line.startsWith(":")) {
            return;
        }

        // Parse field
        const colonIndex = line.indexOf(":");
        if (colonIndex === -1) {
            return;
        }

        const field = line.slice(0, colonIndex);
        let value = line.slice(colonIndex + 1);

        // Remove leading space if present
        if (value.startsWith(" ")) {
            value = value.slice(1);
        }

        // Handle carriage return
        if (value.endsWith("\r")) {
            value = value.slice(0, -1);
        }

        switch (field) {
            case "event":
                this.currentEvent.event = value;
                break;
            case "data":
                if (this.currentEvent.data === undefined) {
                    this.currentEvent.data = value;
                } else {
                    this.currentEvent.data += "\n" + value;
                }
                break;
            // Ignore id, retry for now
        }
    }

    /**
     * Emit the current event
     */
    private emitEvent(): void {
        try {
            const data = this.currentEvent.data;
            if (!data) return;

            const parsed = JSON.parse(data);
            const eventType = this.mapEventType(this.currentEvent.event ?? "message", parsed);

            const streamEvent: StreamEvent = {
                type: eventType,
                data: parsed,
                timestamp: Date.now(),
            };

            this.options.onMessage(streamEvent);
        } catch (error) {
            this.options.onError?.(error as Error);
        } finally {
            this.currentEvent = {};
        }
    }

    /**
     * Map SSE event type to StreamEvent type
     */
    private mapEventType(
        eventType: string,
        _data: unknown
    ): StreamEvent["type"] {
        switch (eventType) {
            case "content_block_delta":
            case "text":
                return "text";
            case "tool_use":
                return "tool_use";
            case "tool_result":
                return "tool_result";
            case "thinking":
                return "thinking";
            case "error":
                return "error";
            case "message_stop":
            case "done":
                return "complete";
            default:
                return "text";
        }
    }

    /**
     * Signal end of stream
     */
    end(): void {
        // Process any remaining buffer
        if (this.buffer) {
            this.processLine(this.buffer);
            if (this.currentEvent.data !== undefined) {
                this.emitEvent();
            }
        }
        this.options.onEnd?.();
    }

    /**
     * Reset parser state
     */
    reset(): void {
        this.buffer = "";
        this.currentEvent = {};
    }
}

// =============================================================================
// Chunked Response Accumulator
// =============================================================================

export interface AccumulatedResponse {
    text: string;
    thinking: string;
    toolCalls: Array<{
        id: string;
        name: string;
        input: Record<string, unknown>;
    }>;
    complete: boolean;
    error?: string;
}

export class ResponseAccumulator {
    private text = "";
    private thinking = "";
    private toolCalls: AccumulatedResponse["toolCalls"] = [];
    private complete = false;
    private error?: string;

    /**
     * Process a stream event
     */
    process(event: StreamEvent): void {
        switch (event.type) {
            case "text":
                if (typeof event.data === "object" && "text" in event.data) {
                    this.text += (event.data as { text: string }).text;
                }
                break;

            case "thinking":
                if (typeof event.data === "object" && "thinking" in event.data) {
                    this.thinking += (event.data as { thinking: string }).thinking;
                }
                break;

            case "tool_use":
                if (typeof event.data === "object") {
                    const toolCall = event.data as {
                        id: string;
                        name: string;
                        input: Record<string, unknown>;
                    };
                    this.toolCalls.push(toolCall);
                }
                break;

            case "complete":
                this.complete = true;
                break;

            case "error":
                this.complete = true;
                if (typeof event.data === "object" && "message" in event.data) {
                    this.error = (event.data as { message: string }).message;
                }
                break;
        }
    }

    /**
     * Get accumulated response
     */
    getResponse(): AccumulatedResponse {
        return {
            text: this.text,
            thinking: this.thinking,
            toolCalls: this.toolCalls,
            complete: this.complete,
            error: this.error,
        };
    }

    /**
     * Check if response is complete
     */
    isComplete(): boolean {
        return this.complete;
    }

    /**
     * Reset accumulator
     */
    reset(): void {
        this.text = "";
        this.thinking = "";
        this.toolCalls = [];
        this.complete = false;
        this.error = undefined;
    }
}

// =============================================================================
// Utility: Stream to Async Iterator
// =============================================================================

export async function* parseSSEStream(
    response: Response
): AsyncGenerator<StreamEvent> {
    const reader = response.body?.getReader();
    if (!reader) {
        throw new Error("Response body is not readable");
    }

    const decoder = new TextDecoder();
    const events: StreamEvent[] = [];
    let resolveNext: ((value: StreamEvent | null) => void) | null = null;

    const parser = new SSEParser({
        onMessage: (event) => {
            if (resolveNext) {
                resolveNext(event);
                resolveNext = null;
            } else {
                events.push(event);
            }
        },
        onError: (error) => {
            events.push({
                type: "error",
                data: { message: error.message },
                timestamp: Date.now(),
            });
        },
        onEnd: () => {
            if (resolveNext) {
                resolveNext(null);
                resolveNext = null;
            }
        },
    });

    // Read loop
    const readLoop = async () => {
        try {
            while (true) {
                const { done, value } = await reader.read();
                if (done) {
                    parser.end();
                    break;
                }
                parser.feed(decoder.decode(value, { stream: true }));
            }
        } catch (error) {
            parser.end();
        }
    };

    // Start reading in background
    readLoop();

    // Yield events as they arrive
    while (true) {
        if (events.length > 0) {
            yield events.shift()!;
        } else {
            const event = await new Promise<StreamEvent | null>((resolve) => {
                resolveNext = resolve;
                // Check if there are pending events while we set up the promise
                if (events.length > 0) {
                    resolve(events.shift()!);
                    resolveNext = null;
                }
            });

            if (event === null) {
                break;
            }

            yield event;
        }
    }
}



