/**
 * CisoAI Core Types
 *
 * Shared type definitions for the multi-agent security platform.
 */

// =============================================================================
// Stream Event Types
// =============================================================================

export type StreamEventType =
    | "text"
    | "tool_use"
    | "tool_result"
    | "thinking"
    | "error"
    | "complete";

export type StreamEventData =
    | { text: string }
    | ToolCall
    | ToolResult
    | { thinking: string }
    | { message: string, code?: number, retries?: number }
    | { text: string, usage?: any }; // Complete event

export interface StreamEvent {
    type: StreamEventType;
    data: StreamEventData;
    timestamp: number;
}

export interface TextEvent extends StreamEvent {
    type: "text";
    data: { text: string };
}

export interface ToolUseEvent extends StreamEvent {
    type: "tool_use";
    data: ToolCall;
}

export interface ToolResultEvent extends StreamEvent {
    type: "tool_result";
    data: ToolResult;
}

export interface ThinkingEvent extends StreamEvent {
    type: "thinking";
    data: { thinking: string };
}

// =============================================================================
// Tool Types
// =============================================================================

export interface ToolCall {
    id: string;
    name: string;
    input: Record<string, unknown>;
}

export interface ToolResult {
    toolUseId: string;
    content: string | object;
    isError?: boolean;
}

export interface ToolDefinition {
    name: string;
    description: string;
    input_schema: Record<string, unknown>;
    cache_control?: { type: "ephemeral" };
}

// =============================================================================
// Assessment Types
// =============================================================================

export type AssessmentPhase =
    | "SCOPE"
    | "RECON"
    | "SCAN"
    | "VALIDATE"
    | "EXPLOIT"
    | "REPORT";

export type AssessmentStatus =
    | "PENDING"
    | "IN_PROGRESS"
    | "PAUSED"
    | "COMPLETED"
    | "STOPPED"
    | "FAILED";

export type FindingStatus =
    | "DISCOVERED"
    | "VALIDATING"
    | "CONFIRMED"
    | "FALSE_POSITIVE"
    | "NEEDS_RETEST";

export type Severity = "critical" | "high" | "medium" | "low" | "info";

export interface Finding {
    id: string;
    severity: Severity;
    title: string;
    description: string;
    evidence?: string | { request: string; response: string; poc: string; description?: string };
    remediation?: string;
    cwe?: string;
    cvss?: number;
    affectedAsset?: string;
    phase?: string;
    task?: string;
    status: FindingStatus;
    validationAttempts: number;
    validationReason?: string;
    attachments?: Array<{ url: string; type: "IMAGE" | "PDF" | "TEXT" | "LINK" }>;
}

// =============================================================================
// Agent Types
// =============================================================================

export type AgentEventType =
    | "output"
    | "finding"
    | "progress"
    | "error"
    | "tool_start"
    | "tool_complete"
    | "phase_change"
    | "validation_progress";

export type AgentEventData =
    | { output: string }
    | Finding
    | { current: number, total: number, message?: string, iteration?: number } // Progress
    | { message: string, code?: string | number, retries?: number } // Error
    | { toolName: string, input: any } // Tool Start
    | { toolName: string, result: any } // Tool Complete
    | { from: string, to: string } // Phase Change
    | { text: string } // Generic text
    | ToolCall
    | ToolResult
    | any; // Fallback for complex metadata

export interface AgentEvent {
    type: AgentEventType;
    agentName: string;
    sessionId: string;
    data: AgentEventData;
    timestamp: number;
}

export interface AgentConfig {
    name: string;
    systemPromptPath: string;
    allowedSkillCategories: string[];
    maxIterations: number;
    thinkingBudget: number;
}

// =============================================================================
// Middleware Types
// =============================================================================

export interface MiddlewareContext {
    sessionId: string;
    requestId: string;
    startTime: number;
    model: string;
    messages: Message[];
    tools?: ToolDefinition[];
    metadata: Record<string, unknown>;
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

export type MiddlewareNext = () => Promise<AsyncIterable<StreamEvent>>;

export interface Middleware {
    name: string;
    process(ctx: MiddlewareContext, next: MiddlewareNext): Promise<AsyncIterable<StreamEvent>>;
}

// =============================================================================
// Intelligence Types
// =============================================================================

export type InsightType =
    | "vulnerability_pattern"
    | "target_intel"
    | "client_context"
    | "gotcha"
    | "tool_effectiveness";

export interface SecurityInsight {
    id: string;
    type: InsightType;
    content: string;
    organizationId: string;
    assessmentId?: string;
    similarity?: number;
    createdAt: Date;
}

export interface ToolMetric {
    skillId: string;
    executionTime: number;
    findingsCount: number;
    falsePositives: number;
}



