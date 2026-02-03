/**
 * CisoAI Agent Context
 *
 * Context object passed to each agent during execution.
 */

import type { AssessmentState } from "./state.js";
import type { ToolDefinition, SecurityInsight } from "../core/types.js";

// =============================================================================
// Agent Context
// =============================================================================

export interface AgentContext {
    /** Current assessment state (readonly) */
    state: Readonly<AssessmentState>;

    /** Available skills filtered for this agent */
    availableSkills: SkillInfo[];

    /** Tools definitions for Claude */
    tools: ToolDefinition[];

    /** Historical intelligence relevant to this assessment */
    intelligence: SecurityInsight[];

    /** Client/org-specific context */
    clientContext?: ClientContext;

    /** Assessment configuration */
    config: AssessmentConfig;

    /** Session ID for streaming events */
    sessionId: string;
}

export interface SkillInfo {
    id: string;
    name: string;
    description: string;
    category: string;
    tags: string[];
}

export interface ClientContext {
    organizationId: string;
    organizationName: string;
    preferences?: {
        /** Preferred scan intensity */
        scanIntensity?: "stealth" | "balanced" | "aggressive";
        /** Technologies known to be in use */
        knownTechnologies?: string[];
        /** Previous assessment findings to reference */
        previousFindings?: string[];
        /** Special instructions */
        notes?: string;
    };
}

export interface AssessmentConfig {
    /** Assessment type */
    type: string;

    /** Maximum iterations for validation loop */
    maxValidationIterations: number;

    /** Whether exploitation is authorized */
    exploitationAuthorized: boolean;

    /** Rate limits for scanning */
    rateLimits?: {
        requestsPerSecond?: number;
        concurrentScans?: number;
    };

    /** Testing window */
    testingWindow?: {
        start: Date;
        end: Date;
        timezone: string;
    };

    /** Thinking mode for Claude */
    thinkingMode: "standard" | "deep" | "ultrathink";
}

// =============================================================================
// Context Factory
// =============================================================================

export function createAgentContext(
    state: AssessmentState,
    skills: SkillInfo[],
    tools: ToolDefinition[],
    config: Partial<AssessmentConfig> = {}
): AgentContext {
    return {
        state,
        availableSkills: skills,
        tools,
        intelligence: [],
        sessionId: state.sessionId,
        config: {
            type: config.type ?? "standard",
            maxValidationIterations: config.maxValidationIterations ?? 50,
            exploitationAuthorized: config.exploitationAuthorized ?? false,
            rateLimits: config.rateLimits,
            testingWindow: config.testingWindow,
            thinkingMode: config.thinkingMode ?? "standard",
        },
    };
}

// =============================================================================
// Context Helpers
// =============================================================================

export function withIntelligence(
    ctx: AgentContext,
    intelligence: SecurityInsight[]
): AgentContext {
    return {
        ...ctx,
        intelligence: [...ctx.intelligence, ...intelligence],
    };
}

export function withClientContext(
    ctx: AgentContext,
    clientContext: ClientContext
): AgentContext {
    return {
        ...ctx,
        clientContext,
    };
}

export function filterSkillsByCategory(
    ctx: AgentContext,
    categories: string[]
): AgentContext {
    return {
        ...ctx,
        availableSkills: ctx.availableSkills.filter((s) =>
            categories.includes(s.category)
        ),
    };
}

export function isWithinTestingWindow(ctx: AgentContext): boolean {
    if (!ctx.config.testingWindow) {
        return true; // No window = always allowed
    }

    const now = new Date();
    return (
        now >= ctx.config.testingWindow.start &&
        now <= ctx.config.testingWindow.end
    );
}

export function getEffectiveRateLimit(ctx: AgentContext): number {
    // Base rate limit
    let rps = ctx.config.rateLimits?.requestsPerSecond ?? 10;

    // Adjust for client preferences
    if (ctx.clientContext?.preferences?.scanIntensity === "stealth") {
        rps = Math.min(rps, 2);
    } else if (ctx.clientContext?.preferences?.scanIntensity === "aggressive") {
        rps = Math.max(rps, 50);
    }

    return rps;
}



