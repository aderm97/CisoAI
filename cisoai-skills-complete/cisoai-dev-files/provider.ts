/**
 * AI Provider with Prompt Caching
 * 
 * Features:
 * - Model capability tiers (fast/balanced/capable/most-capable)
 * - Prompt caching for 90% cost reduction
 * - Up to 4 cache breakpoints
 * - Low-latency streaming
 */

import Anthropic from "@anthropic-ai/sdk";
import { Bus, Events } from "../bus/bus";

// ============================================================================
// TYPES
// ============================================================================

export type ModelTier = "fast" | "balanced" | "capable" | "most-capable";

export interface ModelConfig {
  id: string;
  provider: "anthropic";
  tier: ModelTier;
  maxTokens: number;
  contextWindow: number;
  supportsVision: boolean;
  supportsTools: boolean;
  supportsCaching: boolean;
  costPer1kInput: number;
  costPer1kOutput: number;
  cacheCostPer1kRead: number;
  cacheCostPer1kWrite: number;
}

export interface Message {
  role: "user" | "assistant" | "system";
  content: string | ContentBlock[];
}

export interface ContentBlock {
  type: "text" | "image" | "tool_use" | "tool_result";
  text?: string;
  source?: { type: "base64"; media_type: string; data: string };
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
  tool_use_id?: string;
  content?: string;
  cache_control?: { type: "ephemeral" };
}

export interface ToolDefinition {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

export interface StreamCallbacks {
  onStart?: () => void;
  onText?: (text: string) => void;
  onToolUse?: (tool: { id: string; name: string; input: unknown }) => void;
  onComplete?: (response: ProviderResponse) => void;
  onError?: (error: Error) => void;
}

export interface ProviderRequest {
  messages: Message[];
  systemPrompt?: string;
  /** System prompt sections with cache control (up to 4) */
  systemSections?: Array<{ text: string; cache?: boolean }>;
  tools?: ToolDefinition[];
  maxTokens?: number;
  temperature?: number;
  stopSequences?: string[];
  sessionId?: string;
}

export interface ProviderResponse {
  content: string;
  toolCalls: Array<{ id: string; name: string; input: unknown }>;
  usage: {
    inputTokens: number;
    outputTokens: number;
    cacheCreationTokens?: number;
    cacheReadTokens?: number;
  };
  stopReason: "end_turn" | "tool_use" | "max_tokens" | "stop_sequence";
}

// ============================================================================
// MODEL REGISTRY
// ============================================================================

const MODELS: Record<string, ModelConfig> = {
  "claude-opus-4-20250514": {
    id: "claude-opus-4-20250514",
    provider: "anthropic",
    tier: "most-capable",
    maxTokens: 32768,
    contextWindow: 200000,
    supportsVision: true,
    supportsTools: true,
    supportsCaching: true,
    costPer1kInput: 0.015,
    costPer1kOutput: 0.075,
    cacheCostPer1kRead: 0.00375,
    cacheCostPer1kWrite: 0.01875,
  },
  "claude-sonnet-4-20250514": {
    id: "claude-sonnet-4-20250514",
    provider: "anthropic",
    tier: "capable",
    maxTokens: 16384,
    contextWindow: 200000,
    supportsVision: true,
    supportsTools: true,
    supportsCaching: true,
    costPer1kInput: 0.003,
    costPer1kOutput: 0.015,
    cacheCostPer1kRead: 0.00075,
    cacheCostPer1kWrite: 0.00375,
  },
  "claude-3-5-sonnet-20241022": {
    id: "claude-3-5-sonnet-20241022",
    provider: "anthropic",
    tier: "balanced",
    maxTokens: 8192,
    contextWindow: 200000,
    supportsVision: true,
    supportsTools: true,
    supportsCaching: true,
    costPer1kInput: 0.003,
    costPer1kOutput: 0.015,
    cacheCostPer1kRead: 0.00075,
    cacheCostPer1kWrite: 0.00375,
  },
  "claude-3-5-haiku-20241022": {
    id: "claude-3-5-haiku-20241022",
    provider: "anthropic",
    tier: "fast",
    maxTokens: 8192,
    contextWindow: 200000,
    supportsVision: true,
    supportsTools: true,
    supportsCaching: true,
    costPer1kInput: 0.0008,
    costPer1kOutput: 0.004,
    cacheCostPer1kRead: 0.0002,
    cacheCostPer1kWrite: 0.001,
  },
};

const TASK_MODEL_MAP: Record<string, ModelTier> = {
  "code-review": "most-capable",
  "security-audit": "most-capable",
  "architecture-review": "most-capable",
  "threat-model": "most-capable",
  "vapt": "capable",
  "vulnerability-scan": "capable",
  "penetration-test": "capable",
  "red-team": "capable",
  "compliance": "balanced",
  "report-generation": "balanced",
  "chat": "balanced",
  "quick-scan": "fast",
  "osint": "fast",
};

// ============================================================================
// PROVIDER
// ============================================================================

export namespace Provider {
  let anthropic: Anthropic | null = null;
  let defaultModel = "claude-sonnet-4-20250514";

  export function init(config: { anthropicApiKey?: string } = {}) {
    anthropic = config.anthropicApiKey
      ? new Anthropic({ apiKey: config.anthropicApiKey })
      : new Anthropic();
  }

  export function getModelForTask(task: string): ModelConfig {
    const tier = TASK_MODEL_MAP[task] ?? "balanced";
    return getModelByTier(tier);
  }

  export function getModelByTier(tier: ModelTier): ModelConfig {
    const models = Object.values(MODELS).filter((m) => m.tier === tier);
    return models[0] ?? MODELS[defaultModel];
  }

  export function getModel(modelId: string): ModelConfig | undefined {
    return MODELS[modelId];
  }

  export function setDefaultModel(modelId: string) {
    if (MODELS[modelId]) defaultModel = modelId;
  }

  /**
   * Stream with prompt caching
   */
  export async function stream(
    request: ProviderRequest,
    callbacks: StreamCallbacks,
    modelId?: string
  ): Promise<ProviderResponse> {
    if (!anthropic) init();
    
    const model = modelId ? MODELS[modelId] : MODELS[defaultModel];
    if (!model) throw new Error(`Unknown model: ${modelId}`);

    const response: ProviderResponse = {
      content: "",
      toolCalls: [],
      usage: { inputTokens: 0, outputTokens: 0 },
      stopReason: "end_turn",
    };

    // Build system with cache control
    let system: any;
    if (request.systemSections?.length) {
      system = request.systemSections.map((s, i) => ({
        type: "text",
        text: s.text,
        ...(s.cache && i < 4 ? { cache_control: { type: "ephemeral" } } : {}),
      }));
    } else if (request.systemPrompt) {
      system = [{
        type: "text",
        text: request.systemPrompt,
        cache_control: { type: "ephemeral" },
      }];
    }

    const messages = request.messages
      .filter((m) => m.role !== "system")
      .map((m) => ({
        role: m.role as "user" | "assistant",
        content: m.content,
      }));

    try {
      callbacks.onStart?.();

      const streamResult = anthropic!.messages.stream({
        model: model.id,
        max_tokens: request.maxTokens ?? model.maxTokens,
        system,
        messages: messages as any,
        tools: request.tools as any,
        temperature: request.temperature ?? 0.7,
        stop_sequences: request.stopSequences,
      });

      let currentToolId: string | null = null;
      let currentToolName: string | null = null;
      let currentToolInput = "";

      for await (const event of streamResult) {
        switch (event.type) {
          case "content_block_start":
            if (event.content_block.type === "tool_use") {
              currentToolId = event.content_block.id;
              currentToolName = event.content_block.name;
              currentToolInput = "";
            }
            break;

          case "content_block_delta":
            if (event.delta.type === "text_delta") {
              response.content += event.delta.text;
              callbacks.onText?.(event.delta.text);
              if (request.sessionId) {
                Bus.publish(Events.AGENT_STREAMING, {
                  sessionId: request.sessionId,
                  chunk: event.delta.text,
                });
              }
            } else if (event.delta.type === "input_json_delta") {
              currentToolInput += event.delta.partial_json;
            }
            break;

          case "content_block_stop":
            if (currentToolId && currentToolName) {
              try {
                const input = JSON.parse(currentToolInput || "{}");
                const toolCall = { id: currentToolId, name: currentToolName, input };
                response.toolCalls.push(toolCall);
                callbacks.onToolUse?.(toolCall);
                if (request.sessionId) {
                  Bus.publish(Events.AGENT_TOOL_CALL, { sessionId: request.sessionId, ...toolCall });
                }
              } catch {}
              currentToolId = null;
              currentToolName = null;
              currentToolInput = "";
            }
            break;

          case "message_delta":
            if (event.delta.stop_reason) response.stopReason = event.delta.stop_reason as any;
            if (event.usage) response.usage.outputTokens = event.usage.output_tokens;
            break;

          case "message_start":
            if (event.message.usage) {
              response.usage.inputTokens = event.message.usage.input_tokens;
              const u = event.message.usage as any;
              if (u.cache_creation_input_tokens) response.usage.cacheCreationTokens = u.cache_creation_input_tokens;
              if (u.cache_read_input_tokens) response.usage.cacheReadTokens = u.cache_read_input_tokens;
            }
            break;
        }
      }

      if (response.usage.cacheCreationTokens || response.usage.cacheReadTokens) {
        console.log(`📦 Cache: write=${response.usage.cacheCreationTokens ?? 0}, read=${response.usage.cacheReadTokens ?? 0}`);
      }

      callbacks.onComplete?.(response);
      return response;
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error));
      callbacks.onError?.(err);
      throw err;
    }
  }

  export async function complete(request: ProviderRequest, modelId?: string): Promise<ProviderResponse> {
    let response: ProviderResponse = {
      content: "",
      toolCalls: [],
      usage: { inputTokens: 0, outputTokens: 0 },
      stopReason: "end_turn",
    };
    await stream(request, {
      onText: (t) => { response.content += t; },
      onToolUse: (t) => { response.toolCalls.push(t); },
      onComplete: (r) => { response = r; },
    }, modelId);
    return response;
  }

  /**
   * Calculate cost savings from caching
   */
  export function calculateCacheSavings(
    modelId: string,
    inputTokens: number,
    cacheReadTokens: number
  ): { withoutCache: number; withCache: number; savingsPercent: number } {
    const model = MODELS[modelId];
    if (!model) return { withoutCache: 0, withCache: 0, savingsPercent: 0 };
    
    const withoutCache = (inputTokens / 1000) * model.costPer1kInput;
    const withCache = ((inputTokens - cacheReadTokens) / 1000) * model.costPer1kInput +
                      (cacheReadTokens / 1000) * model.cacheCostPer1kRead;
    const savingsPercent = withoutCache > 0 ? ((withoutCache - withCache) / withoutCache) * 100 : 0;
    
    return { withoutCache, withCache, savingsPercent };
  }
}

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export function createToolDefinition(name: string, description: string, schema: Record<string, unknown>): ToolDefinition {
  return { name, description, input_schema: { type: "object", ...schema } };
}
