/**
 * CisoAI Agent Bridge
 *
 * Connects the new multi-agent system to the existing executor and server.
 * Provides adapters for:
 * - Tool execution (Tool.execute -> agent tools)
 * - Event broadcasting (Bus/Redis -> agent events)
 * - Skill loading (Skills -> agent context)
 */

import { Bus, Events } from "../core/bus.js";
import { Tool } from "../agents/tool.js";
import { Skills, type Skill } from "../agents/skills.js";
import { redis, prisma, publishToFeed } from "../core/db.js";
import { logger } from "../lib/logger.js";

// Import new agent types
import type { AgentEvent, Finding, ToolDefinition } from "./core/types.js";
import type { SkillInfo, AssessmentConfig } from "./agents/context.js";
import {
    AssessmentCoordinator,
    createCoordinator,
    type CoordinatorConfig,
    createReconAgent,
    createScannerAgent,
    createValidatorAgent,
    registerAgent,
} from "./agents/index.js";

// =============================================================================
// Skill Adapter
// =============================================================================

/**
 * Convert existing Skills to SkillInfo for agent context
 */
export function adaptSkillsToAgentFormat(skills: Skill[]): SkillInfo[] {
    return skills.map((s) => ({
        id: s.id,
        name: s.displayTitle,
        description: s.description,
        category: mapSkillCategory(s.category),
        tags: s.tags || [],
    }));
}

/**
 * Map existing skill categories to agent categories
 */
function mapSkillCategory(category: string): string {
    const categoryMap: Record<string, string> = {
        recon: "recon",
        reconnaissance: "recon",
        network: "recon",
        enumeration: "recon",
        scanning: "vuln-scan",
        vulnerability: "vuln-scan",
        "vuln-scan": "vuln-scan",
        exploitation: "exploitation",
        exploit: "exploitation",
        "web-security": "web-security",
        web: "web-security",
        utility: "utility",
        reporting: "reporting",
    };
    return categoryMap[category.toLowerCase()] || "utility";
}

// =============================================================================
// Tool Adapter
// =============================================================================

/**
 * Create tool definitions for Claude from registered tools
 */
export function getToolDefinitionsForAgent(): ToolDefinition[] {
    return Tool.listDefinitions().map((t) => ({
        name: t.name,
        description: t.description,
        input_schema: t.inputSchema as Record<string, unknown>,
    }));
}

/**
 * Execute a tool via the existing Tool system
 */
export async function executeToolViaLegacy(
    name: string,
    input: Record<string, unknown>,
    context: { sessionId: string; target: string }
): Promise<{ content: string; isError: boolean }> {
    try {
        const result = await Tool.execute(name, input, context);
        return {
            content: JSON.stringify(result.data || result.error || "Done"),
            isError: !result.success,
        };
    } catch (error) {
        return {
            content: `Tool execution error: ${error}`,
            isError: true,
        };
    }
}

// =============================================================================
// Event Adapter
// =============================================================================

/**
 * Convert agent events to Bus/Redis events
 */
export async function broadcastAgentEvent(
    planId: string,
    event: AgentEvent
): Promise<void> {
    const eventMapping: Record<string, string> = {
        output: Events.AGENT_THINKING,
        finding: Events.FINDING_DISCOVERED,
        progress: Events.PROCESSING_UPDATE,
        error: Events.AGENT_ERROR,
        tool_start: Events.AGENT_TOOL_CALL,
        tool_complete: Events.AGENT_TOOL_RESULT,
        phase_change: Events.PLAN_PHASE_START,
        validation_progress: Events.PROCESSING_UPDATE,
    };

    const busEvent = eventMapping[event.type] || Events.PROCESSING_UPDATE;

    // Publish to Bus for local subscribers
    const eventData = typeof event.data === 'object' && event.data !== null
        ? event.data as Record<string, unknown>
        : {};

    Bus.publish(busEvent, Object.assign({}, eventData, {
        sessionId: planId,
        agentName: event.agentName,
        timestamp: event.timestamp,
    }));

    // Publish to Redis for distributed subscribers
    const redisEventData = typeof event.data === 'object' && event.data !== null
        ? event.data as Record<string, unknown>
        : {};

    await redis.publish(
        `session-events:${planId}`,
        JSON.stringify({
            topic: busEvent,
            data: Object.assign({}, redisEventData, {
                sessionId: planId,
                agentName: event.agentName,
            }),
            timestamp: new Date(event.timestamp).toISOString(),
        })
    );

    // Special handling for findings - persist to database
    if (event.type === "finding") {
        const finding = event.data as Finding;
        await persistFinding(planId, finding);
    }
}

/**
 * Persist finding to database and feed
 */
async function persistFinding(planId: string, finding: Finding): Promise<void> {
    try {
        await prisma.finding.create({
            data: {
                id: finding.id,
                title: finding.title,
                description: finding.description,
                severity: finding.severity.toUpperCase() as any,
                remediation: finding.remediation,
                evidence: finding.evidence as any, // Cast to any for Prisma JSON compatibility
                asset: finding.affectedAsset || "Unknown",
                assessmentId: planId,
            },
        });

        await publishToFeed(planId, {
            type: "DISCOVERY",
            title: `Vulnerability Found: ${finding.title}`,
            description: `Agent discovered a ${finding.severity.toUpperCase()} impact finding.`,
            department: "AppSec",
            impact: finding.severity.toUpperCase() as any,
            metadata: { findingId: finding.id },
        });
    } catch (err) {
        logger.error({ err }, "[Bridge] Failed to persist finding");
    }
}

// =============================================================================
// Coordinator Factory
// =============================================================================

/**
 * Create an assessment coordinator configured for the existing system
 */
export async function createAssessmentCoordinatorV2(
    planId: string,
    organizationId: string,
    target: string,
    scope: string[],
    assessmentType: string,
    options: Partial<AssessmentConfig> = {}
): Promise<AssessmentCoordinator> {
    // Initialize agents
    const reconAgent = createReconAgent("prompts");
    const scannerAgent = createScannerAgent("prompts");
    const validatorAgent = createValidatorAgent("prompts");

    await reconAgent.initialize();
    await scannerAgent.initialize();
    await validatorAgent.initialize();

    registerAgent(reconAgent);
    registerAgent(scannerAgent);
    registerAgent(validatorAgent);

    // Get skills for this assessment type
    const allSkills = Skills.list();
    // Note: Skills don't have applicableTypes in current schema, using all skills
    const relevantSkills = allSkills;

    const skillInfos = adaptSkillsToAgentFormat(relevantSkills);

    // Create coordinator
    const config: CoordinatorConfig = {
        organizationId,
        sessionId: planId,
        target,
        scope: scope.length > 0 ? scope : [target],
        skills: skillInfos,
        assessmentConfig: {
            type: assessmentType,
            maxValidationIterations: options.maxValidationIterations ?? 50,
            exploitationAuthorized: options.exploitationAuthorized ?? false,
            thinkingMode: options.thinkingMode ?? "standard",
        },
    };

    const coordinator = createCoordinator(config);

    // =================================================================
    // REVALIDATION LOGIC: Load existing findings to prioritize retesting
    // =================================================================
    if (assessmentType === "revalidation") {
        try {
            const existingFindings = await prisma.finding.findMany({
                where: {
                    assessment: { target },
                    status: { in: ["OPEN", "CONFIRMED"] }
                }
            });

            for (const f of existingFindings) {
                coordinator.addExistingFinding({
                    id: f.id,
                    title: f.title,
                    description: f.description,
                    severity: f.severity.toLowerCase() as any,
                    remediation: f.remediation || "",
                    evidence: f.evidence as any,
                    affectedAsset: f.asset,
                    status: "NEEDS_RETEST", // Force agents to re-verify
                    validationAttempts: 0
                });
            }
            logger.info({ findingsCount: existingFindings.length, target }, "[Bridge] Loaded existing findings for revalidation");
        } catch (err) {
            logger.error({ err }, "[Bridge] Failed to load existing findings for revalidation");
        }
    }

    // Register agents for phases
    coordinator.registerAgent("RECON", reconAgent);
    coordinator.registerAgent("SCAN", scannerAgent);
    coordinator.registerAgent("VALIDATE", validatorAgent);

    return coordinator;
}

/**
 * Run assessment with the new coordinator, streaming events
 */
export async function runAssessmentV2(
    planId: string,
    organizationId: string,
    target: string,
    scope: string[],
    assessmentType: string,
    options: Partial<AssessmentConfig> = {}
): Promise<{
    success: boolean;
    findingsCount: number;
    summary: unknown;
}> {
    logger.info(`[Bridge] Starting V2 assessment: ${planId}`);

    const coordinator = await createAssessmentCoordinatorV2(
        planId,
        organizationId,
        target,
        scope,
        assessmentType,
        options
    );

    // Update assessment status
    await prisma.assessment.update({
        where: { id: planId },
        data: { status: "IN_PROGRESS" },
    });

    try {
        for await (const event of coordinator.run()) {
            await broadcastAgentEvent(planId, event);
        }

        const summary = coordinator.getSummary();

        // Update assessment status
        await prisma.assessment.update({
            where: { id: planId },
            data: { status: "COMPLETED" },
        });

        // Broadcast completion
        Bus.publish(Events.AGENT_COMPLETE, {
            sessionId: planId,
            status: "COMPLETED",
            summary,
        });

        return {
            success: true,
            findingsCount: summary.confirmedFindings,
            summary,
        };
    } catch (error) {
        logger.error({ error }, "[Bridge] Assessment failed");

        await prisma.assessment.update({
            where: { id: planId },
            data: { status: "FAILED" },
        });

        const errorMessage = error instanceof Error ? error.message : String(error);
        Bus.publish(Events.AGENT_ERROR, {
            sessionId: planId,
            message: errorMessage,  // For UI compatibility
            error: errorMessage,
        });

        return {
            success: false,
            findingsCount: 0,
            summary: { error: String(error) },
        };
    }
}

// =============================================================================
// Integration Helper
// =============================================================================

export async function updateAgentContext(assessmentId: string, _tools: any[]) {
    // TODO: Implement context update logic
    logger.info(`[Bridge] Updating agent context for assessment ${assessmentId}`);
    // The _tools parameter is intentionally unused for now, as per the instruction.
}

/**
 * Check if V2 agent system should be used
 * This allows gradual rollout via feature flag
 */
export function shouldUseAgentV2(assessmentType?: string): boolean {
    // Check environment variable
    if (process.env.CISOAI_AGENT_V2 === "true") {
        return true;
    }

    // Check specific assessment types for phased rollout
    const v2Types = (process.env.CISOAI_AGENT_V2_TYPES || "").split(",").filter(Boolean);
    if (assessmentType && v2Types.includes(assessmentType)) {
        return true;
    }

    return false;
}




