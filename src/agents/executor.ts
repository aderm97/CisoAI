/**
 * CisoAI Assessment Executor
 * 
 * Executes assessment plans with:
 * - Real tool execution with timeout protection
 * - Extended thinking (UltraThink) for complex reasoning
 * - Human-in-the-loop approval for risky actions
 * - Claude-powered dynamic reasoning loop
 */

import Anthropic from "@anthropic-ai/sdk";
import { randomUUID } from "crypto";
import { Bus, Events } from "../core/bus.js";
import { Tool } from "./tool.js";
import { Permission } from "./permission.js";
import { Skills, type AssessmentType } from "./skills.js";
import { type ExecutionPlan, type PlanPhase } from "./planner.js";
import { prisma, publishToFeed } from "../core/db.js";
import { logger } from "../lib/logger.js";
import { llmPolicy, withResilience } from "../lib/resilience.js";

import {
    type ExecutorConfig,
    type ExecutorResult,
    type Finding
} from "./executor-types.js";

import {
    THINKING_CONFIG,
    INTENSITY_PRESETS,
    MAX_TOKENS,
    TOOL_TIMEOUT_MS
} from "./executor-config.js";

import {
    sanitizeInput,
    logIntelligence
} from "./executor-utils.js";

import {
    checkAssessmentStatus,
    waitForResume,
    shouldRequireApproval
} from "./executor-status.js";

import {
    executeWithTimeout
} from "./executor-helpers.js";

import { MockExecutor } from "../mock/mock-executor.js";

/**
 * Select thinking mode based on assessment type
 */
export function getThinkingMode(type: AssessmentType): keyof typeof THINKING_CONFIG {
    const ultraThinkTypes: AssessmentType[] = ["external-vapt", "internal-vapt", "red-team"];
    const deepThinkTypes: AssessmentType[] = ["threat-model", "code-review", "web-app-pentest"];

    if (ultraThinkTypes.includes(type)) return "ultrathink";
    if (deepThinkTypes.includes(type)) return "deep";
    return "standard";
}

export namespace Executor {
    const anthropic = new Anthropic();

    /**
     * Execute an assessment plan
     */
    export async function execute(config: ExecutorConfig): Promise<ExecutorResult> {
        const startTime = Date.now();

        // Demo mode bypass - delegate to MockExecutor
        if (config.isDemoMode) {
            logger.info({ assessmentId: config.assessmentId ?? config.plan?.id }, "🎭 Demo mode active - delegating to MockExecutor");
            const mockResult = await MockExecutor.execute({
                ...config,
                assessmentId: config.assessmentId ?? config.plan?.id ?? "",
                type: config.type ?? config.plan?.objective?.type ?? "web-app-pentest",
            } as any);

            // Transform mock result to full ExecutorResult format
            return {
                success: mockResult.success,
                planId: config.plan?.id ?? config.assessmentId ?? "demo",
                findings: mockResult.findings as Finding[],
                phasesCompleted: mockResult.phases?.length ?? 0,
                tasksCompleted: mockResult.findings.length,
                tasksSkipped: 0,
                duration: Date.now() - startTime,
                errors: mockResult.errors,
                thinkingMode: "standard",
            };
        }

        if (!config.plan) {
            throw new Error("Cannot execute assessment: plan is missing");
        }
        const plan = config.plan as ExecutionPlan;
        const { target } = config;

        const thinkingMode = config.thinkingMode ?? getThinkingMode(plan.objective.type);
        const thinkingConfig = THINKING_CONFIG[thinkingMode];

        logger.info(`🚀 Starting Assessment: ${plan.id} | Target: ${target}`);
        await logIntelligence(plan.id, `🧠 Using ${thinkingMode} thinking mode with ${thinkingConfig.model}`, "info");

        const result: ExecutorResult = {
            success: true,
            planId: plan.id,
            findings: [],
            phasesCompleted: 0,
            tasksCompleted: 0,
            tasksSkipped: 0,
            duration: 0,
            errors: [],
            thinkingMode,
        };

        await publishToFeed(plan.id, {
            type: "SCAN",
            title: `Assessment Started: ${plan.objective.type}`,
            description: `Security assessment initiated for target: ${target}`,
            department: "Audit",
            impact: "MEDIUM",
            metadata: { planId: plan.id, type: plan.objective.type }
        });

        const statusInterval = setInterval(() => {
            Bus.publish(Events.HEARTBEAT, {
                sessionId: plan.id,
                status: "executing",
                elapsed: Date.now() - startTime
            });
        }, 5000);

        try {
            Permission.configure({
                mode: config.interactive ? "hybrid" : "auto",
                autoApproveRisk: config.autoApproveRisk === "none" ? "none" : config.autoApproveRisk,
                timeout: config.timeout || 300000,
                defaultDeny: true,
            });

            for (const phase of plan.phases) {
                const { action } = await checkAssessmentStatus(plan.id);
                if (action === "stop") break;

                logger.info(`📍 Phase: ${phase.name}`);
                await logIntelligence(plan.id, `Executing Strategy: ${phase.name}`);

                const phaseResult = await executeAgenticPhase(config, phase, result.findings);
                result.findings.push(...phaseResult.findings);
                result.errors.push(...phaseResult.errors);
                result.phasesCompleted++;
            }

            return result;
        } finally {
            clearInterval(statusInterval);
        }
    }

    async function executeAgenticPhase(
        config: ExecutorConfig,
        phase: PlanPhase,
        existingFindings: Finding[]
    ): Promise<{ findings: Finding[]; errors: string[] }> {
        const plan = config.plan as ExecutionPlan;
        const sessionId = config.sessionId || plan.id;
        const { target } = config;
        const phaseFindings: Finding[] = [];
        const errors: string[] = [];
        let rejectionCount = 0;

        const thinkingMode = config.thinkingMode ?? getThinkingMode(plan.objective.type);
        const thinkingConfig = THINKING_CONFIG[thinkingMode];

        const availableTools = Tool.listDefinitions().map(t => ({
            name: t.name,
            description: t.description,
            input_schema: t.inputSchema as any,
        }));

        const { prompt: skillsPrompt } = Skills.buildCachedSystemPrompt(plan.selectedSkills.map(s => s.skill));

        const systemPrompt = `You are an elite security tester. Target: ${sanitizeInput(target, 200)}. Phase: ${sanitizeInput(phase.name, 100)}\n${sanitizeInput(phase.description, 1000)}\n${skillsPrompt}
        
CRITICAL RULE: NO EVIDENCE = NO FINDING.
You must NEVER report a finding without concrete, reproducible Proof of Concept (PoC) evidence.
For every finding, you MUST provide:
1. The RAW HTTP REQUEST or COMMAND that triggered it.
2. The RAW HTTP RESPONSE or OUTPUT that confirms it.
3. A reproducible curl command or script.

If you cannot produce this evidence, do not report the finding. False positives are unacceptable.`;
        const messages: Anthropic.MessageParam[] = [{ role: "user", content: `Begin Phase: ${phase.name}` }];

        let loopCount = 0;
        const intensity = INTENSITY_PRESETS[config.scanIntensity || "balanced"];
        let noToolCallStreak = 0;

        while (loopCount < intensity.maxLoops) {
            loopCount++;

            const { action } = await checkAssessmentStatus(plan.id);
            if (action === "stop") break;
            if (action === "pause" && !(await waitForResume(plan.id, plan.id))) break;

            try {
                const response = await withResilience(llmPolicy, () => anthropic.messages.create({
                    model: thinkingConfig.model,
                    max_tokens: MAX_TOKENS,
                    ...(thinkingConfig.thinking && { thinking: thinkingConfig.thinking }),
                    temperature: thinkingConfig.temperature,
                    system: systemPrompt,
                    messages,
                    tools: availableTools,
                } as any), "Claude AI Call");

                const content = response.content;
                messages.push({ role: "assistant", content });

                const thinkingBlocks = content.filter((c: any) => c.type === "thinking");
                for (const block of thinkingBlocks) {
                    await logIntelligence(plan.id, `💭 ${(block as any).thinking.slice(0, 200)}...`, "thinking");
                }

                const textContent = content.find((c: any) => c.type === "text");
                if ((textContent as any)?.text?.includes("PHASE_COMPLETE")) break;

                const toolCalls = content.filter(c => c.type === "tool_use") as Anthropic.ToolUseBlock[];
                if (toolCalls.length === 0) {
                    if (++noToolCallStreak >= 3) break;
                } else {
                    noToolCallStreak = 0;
                }

                const toolResults: Anthropic.ToolResultBlockParam[] = [];
                for (const toolUse of toolCalls) {
                    const { name, input, id } = toolUse;
                    const toolDef = Tool.get(name);
                    const risk = toolDef?.riskLevel || "low";

                    if (shouldRequireApproval(risk, config.autoApproveRisk)) {
                        const approved = await Permission.request({ sessionId, action: name, risk, tool: name, args: input as any, target, description: `Agent requested ${name}` });
                        if (!approved) {
                            toolResults.push({ type: "tool_result", tool_use_id: id, content: "Denied", is_error: true });
                            continue;
                        }
                    }

                    if (name === "report_finding") {
                        const findingData = input as any;

                        // Strict Evidence Validation
                        if (!findingData.evidence ||
                            !findingData.evidence.request ||
                            !findingData.evidence.response ||
                            !findingData.evidence.poc) {

                            const missing = [];
                            if (!findingData.evidence?.request) missing.push("request");
                            if (!findingData.evidence?.response) missing.push("response");
                            if (!findingData.evidence?.poc) missing.push("poc");

                            toolResults.push({
                                type: "tool_result",
                                tool_use_id: id,
                                content: `REJECTED: Finding rejected due to missing evidence. You MUST provide: ${missing.join(", ")}. Capture the raw request/response and retry.`,
                                is_error: true
                            });

                            // Track rejection
                            rejectionCount++;
                            // Cast to any because the stats field was just added and types might be stale
                            const assessment: any = await prisma.assessment.findUnique({ where: { id: plan.id } });
                            const currentStats = assessment?.stats || {};
                            const totalRejections = (currentStats.rejectionCount || 0) + 1;

                            // Persist stat update async
                            await prisma.assessment.update({
                                where: { id: plan.id },
                                data: {
                                    stats: { ...currentStats, rejectionCount: totalRejections }
                                } as any
                            });

                            continue;
                        }

                        const finding = { ...findingData, id: randomUUID(), phase: phase.name };
                        if (!existingFindings.some(f => f.title === finding.title)) {
                            phaseFindings.push(finding);
                            await prisma.finding.create({
                                data: {
                                    id: finding.id,
                                    title: finding.title,
                                    description: finding.description,
                                    severity: (finding.severity || "MEDIUM").toUpperCase() as any,
                                    assessmentId: plan.id,
                                    asset: finding.affectedAsset || "Unknown",
                                    evidence: finding.evidence // Store structured evidence
                                }
                            });
                            await publishToFeed(plan.id, { type: "DISCOVERY", title: `Vulnerability: ${finding.title}`, description: finding.description, impact: (finding.severity || "MEDIUM").toUpperCase() as any });
                        }
                        toolResults.push({ type: "tool_result", tool_use_id: id, content: "Reported with Evidence", is_error: false });
                        continue;
                    }

                    const result = await executeWithTimeout(() => Tool.execute(name, input as any, { sessionId, target }), TOOL_TIMEOUT_MS);
                    toolResults.push({ type: "tool_result", tool_use_id: id, content: JSON.stringify(result.data || result.error), is_error: !result.success });
                }

                if (toolResults.length > 0) messages.push({ role: "user", content: toolResults });

            } catch (err: any) {
                errors.push(err.message);
                break;
            }
        }

        return { findings: phaseFindings, errors };
    }
}

export default Executor;
