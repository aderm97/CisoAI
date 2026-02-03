/**
 * CisoAI Base Security Agent
 *
 * Abstract base class for all security agents with:
 * - System prompt loading
 * - Skill filtering
 * - Event emission
 * - Common behaviors
 */
import * as fs from "fs/promises";
import * as path from "path";
import { CisoAIClient, createSecurityClient } from "../core/client.js";
import type {
    AgentEvent,
    AgentEventType,
    AgentEventData,
    StreamEvent,
    ToolDefinition,
    Message,
    Finding,
} from "../core/types.js";
import type { AgentContext, SkillInfo } from "./context.js";
import { Tool } from "../../agents/tool.js";
import { Permission } from "../../agents/permission.js";

// =============================================================================
// Agent Configuration
// =============================================================================

export interface BaseAgentConfig {
    /** Agent name for identification */
    name: string;

    /** Path to system prompt file (relative to prompts/) */
    systemPromptFile: string;

    /** Skill categories this agent can use */
    allowedSkillCategories: string[];

    /** Maximum iterations for main loop */
    maxIterations: number;

    /** Thinking budget for Claude */
    thinkingBudget: number;

    /** Whether this agent can create findings */
    canCreateFindings: boolean;
}

// =============================================================================
// Base Security Agent
// =============================================================================

export abstract class BaseSecurityAgent {
    protected config: BaseAgentConfig;
    protected client: CisoAIClient;
    protected systemPrompt: string = "";
    private promptsDir: string;

    constructor(config: BaseAgentConfig, promptsDir: string = "prompts") {
        this.config = config;
        this.promptsDir = promptsDir;
        this.client = createSecurityClient(
            async (toolCall) => this.executeToolInternal(toolCall),
            (metrics) => this.onMetrics(metrics)
        );
    }

    /**
     * Initialize the agent (load prompts, etc.)
     */
    async initialize(): Promise<void> {
        this.systemPrompt = await this.loadSystemPrompt();
    }

    /**
     * Load system prompt from file
     */
    protected async loadSystemPrompt(): Promise<string> {
        const promptPath = path.join(this.promptsDir, this.config.systemPromptFile);

        try {
            return await fs.readFile(promptPath, "utf-8");
        } catch (error) {
            console.warn(
                `[${this.config.name}] System prompt not found at ${promptPath}, using default`
            );
            return this.getDefaultSystemPrompt();
        }
    }

    /**
     * Get default system prompt (override in subclasses)
     */
    protected abstract getDefaultSystemPrompt(): string;

    /**
     * Run the agent
     */
    async *run(ctx: AgentContext): AsyncGenerator<AgentEvent> {
        yield this.createEvent("progress", {
            message: `${this.config.name} starting...`,
            phase: ctx.state.phase,
        });

        // Filter skills for this agent
        const filteredSkills = this.filterSkills(ctx.availableSkills);
        const tools = this.buildToolDefinitions(filteredSkills);

        // Build initial messages
        const messages = this.buildInitialMessages(ctx);

        let iteration = 0;
        let continueLoop = true;

        while (continueLoop && iteration < this.config.maxIterations) {
            iteration++;

            yield this.createEvent("progress", {
                message: `Iteration ${iteration}/${this.config.maxIterations}`,
                iteration,
                maxIterations: this.config.maxIterations,
            });

            // Stream from Claude
            for await (const event of this.client.stream({
                sessionId: ctx.sessionId,
                messages,
                systemPrompt: this.systemPrompt,
                tools,
                thinking:
                    this.config.thinkingBudget > 0
                        ? { type: "enabled", budget_tokens: this.config.thinkingBudget }
                        : undefined,
            })) {
                // Convert stream events to agent events
                const agentEvent = this.convertStreamEvent(event);
                if (agentEvent) {
                    yield agentEvent;
                }

                // Check if we should continue
                if (event.type === "complete") {
                    const shouldContinue = await this.shouldContinue(ctx, messages);
                    if (!shouldContinue) {
                        continueLoop = false;
                    }
                }

                if (event.type === "error") {
                    continueLoop = false;
                    yield this.createEvent("error", {
                        message: "Agent encountered an error",
                        error: event.data,
                    });
                }
            }
        }

        yield this.createEvent("progress", {
            message: `${this.config.name} completed after ${iteration} iterations`,
            phase: ctx.state.phase,
        });
    }

    /**
     * Filter skills to only those this agent can use
     */
    protected filterSkills(skills: SkillInfo[]): SkillInfo[] {
        return skills.filter((s) =>
            this.config.allowedSkillCategories.includes(s.category)
        );
    }

    /**
     * Build tool definitions from skills
     */
    protected buildToolDefinitions(skills: SkillInfo[]): ToolDefinition[] {
        return skills.map((s) => ({
            name: s.id,
            description: s.description,
            input_schema: {
                type: "object",
                properties: {
                    target: { type: "string", description: "Target to run skill against" },
                    args: { type: "object", description: "Additional arguments" },
                },
                required: ["target"],
            },
        }));
    }

    /**
     * Build initial messages for the agent
     */
    protected abstract buildInitialMessages(ctx: AgentContext): Message[];

    /**
     * Check if agent should continue
     */
    protected abstract shouldContinue(
        ctx: AgentContext,
        messages: Message[]
    ): Promise<boolean>;

    /**
     * Execute a tool call (internal wrapper)
     */
    private async executeToolInternal(toolCall: {
        id: string;
        name: string;
        input: unknown;
    }): Promise<{ content: string; isError?: boolean }> {
        try {
            const result = await this.executeTool(
                toolCall.name,
                toolCall.input as Record<string, unknown>
            );
            return { content: result };
        } catch (error) {
            return {
                content: `Error executing ${toolCall.name}: ${error}`,
                isError: true,
            };
        }
    }

    /**
     * Execute a tool (override in subclasses for custom behavior)
     */
    /**
     * Execute a tool (override in subclasses for custom behavior)
     */
    protected async executeTool(
        name: string,
        input: Record<string, unknown>
    ): Promise<string> {
        // Wired to the real Tool system
        const toolDef = Tool.get(name);
        if (!toolDef) {
            throw new Error(`Tool ${name} not found`);
        }

        // 1. HITL Check
        const risk = toolDef.riskLevel || "low";
        // Convert Permission.request input strictly
        const allowed = await Permission.request({
            action: name,
            description: `Agent ${this.config.name} requested tool ${name}`,
            risk: risk,
            tool: name,
            args: input,
            target: input.target as string || "unknown",
            sessionId: "v2-agent-" + Date.now(), // Minimal context
        });

        if (!allowed) {
            return `Action ${name} was DENIED by operator/policy.`;
        }

        // 2. Execute using the shared logic layer
        const output = await Tool.execute(name, input as any, {
            sessionId: "v2-agent-" + Date.now(),
            target: input.target as string || "unknown",
        });

        if (output.success) {
            // Tool.execute returns data as unknown, usually object or string.
            // For BaseAgent API we expect a string.
            if (typeof output.data === 'string') return output.data;
            return JSON.stringify(output.data);
        } else {
            throw new Error(output.error || "Unknown tool error");
        }
    }

    /**
     * Handle metrics callback
     */
    protected onMetrics(metrics: unknown): void {
        // Subclasses can override
        console.log(`[${this.config.name}] Metrics:`, metrics);
    }

    /**
     * Convert stream event to agent event
     */
    protected convertStreamEvent(event: StreamEvent): AgentEvent | null {
        switch (event.type) {
            case "text":
                return this.createEvent("output", event.data);
            case "thinking":
                return this.createEvent("output", Object.assign(
                    { type: "thinking" },
                    event.data as Record<string, unknown>
                ));
            case "tool_use":
                return this.createEvent("tool_start", event.data);
            case "tool_result":
                return this.createEvent("tool_complete", event.data);
            case "error":
                return this.createEvent("error", event.data);
            default:
                return null;
        }
    }

    /**
     * Create an agent event
     */
    protected createEvent(
        type: AgentEventType,
        data: AgentEventData
    ): AgentEvent {
        return {
            type,
            agentName: this.config.name,
            sessionId: "", // Will be set by caller
            data,
            timestamp: Date.now(),
        };
    }

    /**
     * Create a finding event
     */
    protected createFindingEvent(finding: Finding): AgentEvent {
        return this.createEvent("finding", finding);
    }

    /**
     * Get agent name
     */
    getName(): string {
        return this.config.name;
    }

    /**
     * Get allowed skill categories
     */
    getAllowedCategories(): string[] {
        return this.config.allowedSkillCategories;
    }
}

// =============================================================================
// Agent Registry
// =============================================================================

const agentRegistry = new Map<string, BaseSecurityAgent>();

export function registerAgent(agent: BaseSecurityAgent): void {
    agentRegistry.set(agent.getName(), agent);
}

export function getAgent(name: string): BaseSecurityAgent | undefined {
    return agentRegistry.get(name);
}

export function getAllAgents(): BaseSecurityAgent[] {
    return Array.from(agentRegistry.values());
}



