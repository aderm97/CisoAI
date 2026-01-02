/**
 * CisoAI Assessment Executor
 * 
 * Executes assessment plans with:
 * - Real tool execution
 * - Human-in-the-loop approval for risky actions
 * - Claude-powered dynamic reasoning loop
 * - Real-time event streaming
 */

import Anthropic from "@anthropic-ai/sdk";
import { randomUUID } from "crypto";
import * as readline from "readline";
import { Bus, Events } from "./bus.js";
import { Tool, type ToolOutput } from "./tool.js";
import { Permission } from "./permission.js";
import { Skills } from "./skills.js";
import { type ExecutionPlan, type PlanPhase, type AssessmentObjective } from "./planner.js";
import { prisma, publishToFeed, redis } from "./db.js";

// =============================================================================
// Types
// =============================================================================

export interface ExecutorConfig {
    sessionId: string;
    plan: ExecutionPlan;
    target: string;
    interactive: boolean; // if true, prompt for approval via CLI
    autoApproveRisk: "none" | "low" | "medium"; // auto-approve up to this risk level
    maxFindingsPerPhase?: number;
    timeout?: number; // per-task timeout in ms
    scanIntensity?: "stealth" | "balanced" | "aggressive" | "extreme"; // Scan speed mode
}

// Intensity presets - controls loop counts and timeouts
const INTENSITY_PRESETS = {
    stealth: { maxLoops: 15, phaseTimeout: 10 * 60 * 1000, model: "claude-3-haiku-20240307" },
    balanced: { maxLoops: 10, phaseTimeout: 5 * 60 * 1000, model: "claude-3-haiku-20240307" },
    aggressive: { maxLoops: 6, phaseTimeout: 3 * 60 * 1000, model: "claude-3-haiku-20240307" },
    extreme: { maxLoops: 4, phaseTimeout: 2 * 60 * 1000, model: "claude-3-haiku-20240307" }
} as const;

export interface ExecutorResult {
    success: boolean;
    planId: string;
    findings: Finding[];
    phasesCompleted: number;
    tasksCompleted: number;
    tasksSkipped: number;
    duration: number;
    errors: string[];
}

export interface Finding {
    id: string;
    severity: "critical" | "high" | "medium" | "low" | "info";
    title: string;
    description: string;
    evidence?: string;
    remediation?: string;
    cwe?: string;
    cvss?: number;
    affectedAsset?: string;
    phase?: string;
    task?: string;
    attachments?: Array<{ url: string; type: "IMAGE" | "PDF" | "TEXT" | "LINK" }>;
}

/**
 * Log intelligence reasoning to the Live Console
 */
async function logIntelligence(sessionId: string, text: string, type: "info" | "output" = "info") {
    console.log(`[INTEL] ${text}`);
    await redis.publish("live-console", JSON.stringify({
        sessionId,
        type,
        content: `[CisoAI-Intelligence] ${text}`,
        timestamp: new Date().toISOString()
    }));
}

// =============================================================================
// Executor Namespace
// =============================================================================

export namespace Executor {
    const anthropic = new Anthropic();

    /**
     * Execute an assessment plan
     */
    export async function execute(config: ExecutorConfig): Promise<ExecutorResult> {
        const startTime = Date.now();
        const { plan, sessionId, target } = config;

        console.log("\n" + "═".repeat(70));
        console.log("  🚀 CisoAI Assessment Executor (Agentic Mode)");
        console.log("═".repeat(70));
        console.log(`  Plan ID: ${plan.id}`);
        console.log(`  Target: ${target}`);
        console.log(`  Phases: ${plan.phases.length}`);
        console.log(`  Auto-approve: ${config.autoApproveRisk}`);
        console.log("═".repeat(70) + "\n");

        const result: ExecutorResult = {
            success: true,
            planId: plan.id,
            findings: [],
            phasesCompleted: 0,
            tasksCompleted: 0,
            tasksSkipped: 0,
            duration: 0,
            errors: [],
        };

        // 1. Log Scan Start to Global Feed
        await publishToFeed(plan.id, {
            type: "SCAN",
            title: `Assessment Started: ${plan.objective.type}`,
            description: `Security assessment initiated for target: ${config.target}`,
            department: "Audit",
            impact: "MEDIUM",
            metadata: { planId: plan.id, type: plan.objective.type }
        });

        const statusInterval = setInterval(() => {
            Bus.publish(Events.HEARTBEAT, {
                sessionId: plan.id, // Use plan.id for consistent event routing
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
                // Check if assessment was stopped (use plan.id for consistent keying)
                const assessmentStatus = await redis.get(`assessment:status:${plan.id}`);
                if (assessmentStatus === "STOPPED") {
                    console.log(`\n   🛑 Assessment ${plan.id} was STOPPED. Exiting gracefully.`);
                    Bus.publish(Events.AGENT_COMPLETE, {
                        sessionId: plan.id, // Use plan.id as canonical identifier
                        status: "STOPPED",
                        message: "Assessment stopped by operator"
                    });
                    break;
                }

                console.log(`\n📍 Phase ${result.phasesCompleted + 1}/${plan.phases.length}: ${phase.name}`);
                await logIntelligence(plan.id, `Executing Strategy: ${phase.name} - ${phase.description}`);

                Bus.publish(Events.SUBPROBLEM_STARTED, {
                    sessionId: plan.id,
                    subproblemId: phase.id,
                    name: phase.name,
                    description: phase.description,
                    phaseIndex: result.phasesCompleted + 1,
                    totalPhases: plan.phases.length
                });

                Bus.publish(Events.PLAN_PHASE_START, {
                    sessionId: plan.id,
                    phaseId: phase.id,
                    name: phase.name,
                });

                const phaseResult = await executeAgenticPhase(config, phase, result.findings);

                result.findings.push(...phaseResult.findings);
                result.errors.push(...phaseResult.errors);
                result.phasesCompleted++;

                Bus.publish(Events.PLAN_PHASE_COMPLETE, {
                    sessionId: plan.id,
                    phaseId: phase.id,
                    name: phase.name,
                    success: true,
                    findingsCount: phaseResult.findings.length
                });

                Bus.publish(Events.SUBPROBLEM_COMPLETED, {
                    sessionId: plan.id,
                    subproblemId: phase.id,
                    name: phase.name,
                    success: true,
                    findingsCount: phaseResult.findings.length
                });
            }


            return result;
        } finally {
            clearInterval(statusInterval);
        }
    }

    /**
     * Agentic Phase Execution (Reasoning Loop)
     */
    async function executeAgenticPhase(
        config: ExecutorConfig,
        phase: PlanPhase,
        existingFindings: Finding[]
    ): Promise<{ findings: Finding[]; errors: string[] }> {
        const { sessionId, target, plan } = config;
        const phaseFindings: Finding[] = [];
        const errors: string[] = [];

        // 1. Prepare Tools for Claude
        const availableTools = Tool.listDefinitions().map(t => ({
            name: t.name,
            description: t.description,
            input_schema: t.inputSchema as any,
        }));

        // 2. Prepare Skills Context
        const skills = plan.selectedSkills.map(s => s.skill);
        const { prompt: skillsPrompt } = Skills.buildCachedSystemPrompt(skills);

        // 3. Initialize Conversation
        const messages: Anthropic.MessageParam[] = [
            {
                role: "user",
                content: `You are executing the phase: "${phase.name}"
Description: ${phase.description}

Target: ${target}

Objective: Complete this phase by investigating the target using your available tools and skills. 
- Use 'status_update' to report what you are doing.
- Use 'report_finding' if you discover a validated vulnerability.
- Focus on accuracy and "Zero False Positives".

Current Assessment Context:
${skillsPrompt}

Begin your investigation.`
            }
        ];

        let loopCount = 0;
        const intensity = INTENSITY_PRESETS[config.scanIntensity || "balanced"];
        const maxLoops = intensity.maxLoops;
        const phaseStartTime = Date.now();
        const phaseTimeout = intensity.phaseTimeout;
        let noToolCallStreak = 0;

        console.log(`   ⚡ Intensity: ${config.scanIntensity || "balanced"} (loops: ${maxLoops}, timeout: ${phaseTimeout / 1000}s)`);

        while (loopCount < maxLoops) {
            loopCount++;

            // CHECK FOR STOPPED STATUS - exit gracefully if stopped
            const stoppedCheck = await redis.get(`assessment:status:${plan.id}`);
            if (stoppedCheck === "STOPPED") {
                console.log(`\n   🛑 Phase ${phase.name} interrupted - assessment STOPPED`);
                break;
            }

            // CHECK FOR PAUSED STATUS - wait until resumed
            let isPaused = true;
            while (isPaused) {
                const status = await redis.get(`assessment:status:${plan.id}`);
                if (status === "STOPPED") {
                    console.log(`\n   🛑 Assessment STOPPED while paused`);
                    return { findings: phaseFindings, errors };
                }
                if (status === "PAUSED") {
                    if (loopCount % 5 === 1) { // Throttle logging
                        console.log(`   ⏸️ Assessment ${plan.id} is PAUSED. Waiting...`);
                        Bus.publish(Events.PROCESSING_UPDATE, {
                            sessionId: plan.id, // Use plan.id as canonical identifier
                            status: "PAUSED",
                            message: "Human operator paused execution"
                        });
                    }
                    await new Promise(resolve => setTimeout(resolve, 3000));
                } else {
                    isPaused = false;
                }
            }

            try {
                const response = await anthropic.messages.create({
                    model: "claude-3-haiku-20240307",
                    max_tokens: 4096,
                    system: `You are a professional security penetration tester in an agentic execution loop.
Your goal is to complete the current phase objective by reasoning, calling tools, and observing results.

### RULES:
1. ALWAYS use the 'status_update' tool before starting a major action.
2. If tool output is long, summarize the important parts.
3. Be methodical. Don't skip steps.
4. When reporting a finding via 'report_finding':
   - Provide a DETAILED description and exact evidence.
   - ALWAYS provide high-fidelity 'remediation' instructions or code patches.
   - If findings are related, group them.
5. If you hit a dead end, try a different approach or conclude the phase.
6. When you have finished all necessary tasks for this phase, or if you are repeating yourself without progress, end your response with: "PHASE_COMPLETE"`,
                    messages,
                    tools: availableTools,
                });

                const content = response.content;
                messages.push({ role: "assistant", content });

                // Check for completion
                const textContent = content.find(c => c.type === "text");
                if (textContent?.type === "text" && textContent.text.includes("PHASE_COMPLETE")) {
                    console.log(`\n   ✅ ${phase.name} marked as complete by agent.`);
                    break;
                }

                // Handle Tool Calls
                const toolCalls = content.filter(c => c.type === "tool_use") as Anthropic.ToolUseBlock[];

                if (toolCalls.length === 0) {
                    noToolCallStreak++;
                    console.log(`   ⚠️ No tool calls (streak: ${noToolCallStreak}/3)`);

                    // Auto-complete if 3 consecutive loops with no tool calls
                    if (noToolCallStreak >= 3) {
                        console.log(`\n   ✅ ${phase.name} auto-completed (no tool calls for 3 loops)`);
                        break;
                    }
                } else {
                    noToolCallStreak = 0; // Reset streak when tools are called
                }

                // Phase timeout check
                if (Date.now() - phaseStartTime > phaseTimeout) {
                    console.log(`\n   ⏰ ${phase.name} timed out (5 min limit)`);
                    break;
                }

                const toolResults: Anthropic.ToolResultBlockParam[] = [];

                for (const toolUse of toolCalls) {
                    const { name, input, id } = toolUse;
                    console.log(`\n   🔧 Tool: ${name} ${JSON.stringify(input)}`);

                    // Check risk and approval
                    const toolDef = Tool.get(name);
                    const risk = toolDef?.riskLevel || "low";

                    if (shouldRequireApproval(risk, config.autoApproveRisk)) {
                        console.log(`\n   ⏳ Waiting for approval: ${name} (Risk: ${risk})`);
                        const approved = await Permission.request({
                            sessionId,
                            action: name,
                            risk,
                            description: `Agent requested ${name} tool with args: ${JSON.stringify(input)}`,
                            tool: name,
                            args: input as any,
                            target
                        });

                        if (!approved) {
                            console.log(`   ❌ Approval denied for: ${name}`);
                            toolResults.push({
                                type: "tool_result",
                                tool_use_id: id,
                                content: "Action denied by user.",
                                is_error: true
                            });
                            continue;
                        }
                        console.log(`   ✅ Approval granted for: ${name}`);
                    }

                    // Special handling for report_finding to capture in local array
                    if (name === "report_finding") {
                        const findingInput = input as any;

                        // DEDUPLICATION CHECK: Prevent same finding in same session
                        const isDuplicate = phaseFindings.some((f: any) => f.title === findingInput.title) ||
                            existingFindings.some((f: any) => f.title === findingInput.title);

                        if (isDuplicate) {
                            console.log(`   🔸 Skipping duplicate finding: ${findingInput.title}`);
                            toolResults.push({
                                type: "tool_result",
                                tool_use_id: id,
                                content: "Finding already reported in this session.",
                                is_error: false
                            });
                            continue;
                        }

                        const finding = { ...findingInput, id: randomUUID(), phase: phase.name };
                        phaseFindings.push(finding);

                        // 1. Persist to Database via Prisma (with relational link)
                        // First check if assessment is still active (Hard Stop protection)
                        const currentStatus = await prisma.assessment.findUnique({
                            where: { id: plan.id },
                            select: { status: true }
                        });
                        if (currentStatus?.status === "COMPLETED" || currentStatus?.status === "STOPPED") {
                            console.log(`[Executor] ⛔ Skipping finding - assessment ${plan.id} is ${currentStatus.status}`);
                            toolResults.push({
                                type: "tool_result",
                                tool_use_id: id,
                                content: `Finding not persisted - assessment already ${currentStatus.status}`,
                                is_error: false
                            });
                            continue;
                        }

                        try {
                            await prisma.finding.create({
                                data: {
                                    id: finding.id,
                                    title: finding.title,
                                    description: finding.description,
                                    severity: (finding.severity || "MEDIUM").toUpperCase(),
                                    remediation: finding.remediation,
                                    evidence: finding.evidence as any,
                                    assessmentId: plan.id,
                                    attachments: {
                                        create: finding.attachments?.map((a: any) => ({
                                            url: a.url,
                                            type: a.type
                                        }))
                                    }
                                }
                            });
                        } catch (err) {
                            console.error("[Executor] Failed to persist finding:", err);
                        }

                        // 2. Publish to Security Feed (Redis + SSE)
                        await publishToFeed(plan.id, {
                            type: "DISCOVERY",
                            title: `Vulnerability Found: ${finding.title}`,
                            description: `Agent discovered a ${finding.severity.toUpperCase()} impact finding during ${phase.name}.`,
                            department: "AppSec",
                            impact: (finding.severity || "MEDIUM").toUpperCase() as any,
                            metadata: { findingId: finding.id, tool: "Agentic Reasoning" }
                        });

                        // 3. Publish legacy discovery event
                        Bus.publish(Events.FINDING_DISCOVERED, {
                            sessionId: plan.id,
                            finding
                        });

                        console.log(`\n   🚩 FINDING REPORTED: ${finding.title} (${finding.severity.toUpperCase()})`);
                    }


                    // Execute Tool
                    const result = await Tool.execute(name, input as any, { sessionId, target });

                    toolResults.push({
                        type: "tool_result",
                        tool_use_id: id,
                        content: JSON.stringify(result.data || result.error || "Done"),
                        is_error: !result.success
                    });

                    // Emit events for UI log
                    if (name !== "status_update" && name !== "report_finding") {
                        Bus.publish(Events.AGENT_TOOL_CALL, {
                            sessionId: plan.id,
                            task: phase.name,
                            tool: name,
                            message: `[CODE_EXECUTION]: ${name} invoked`,
                            args: input
                        });
                        Bus.publish(Events.AGENT_TOOL_RESULT, {
                            sessionId: plan.id,
                            task: phase.name,
                            success: result.success,
                            output: result.data || result.error
                        });
                    }
                }

                if (toolResults.length > 0) {
                    messages.push({ role: "user", content: toolResults });
                }

            } catch (err: any) {
                console.error(`Error in reasoning loop: ${err.message}`);
                errors.push(err.message);
                break;
            }
        }

        return { findings: phaseFindings, errors };
    }

    function shouldRequireApproval(
        taskRisk: "low" | "medium" | "high",
        autoApproveRisk: "none" | "low" | "medium"
    ): boolean {
        if (autoApproveRisk === "none") return true;
        const levels = { low: 0, medium: 1, high: 2 };
        const threshold = levels[autoApproveRisk];
        const current = levels[taskRisk];
        return current > threshold;
    }

    function printSummary(result: ExecutorResult): void {
        console.log("\n" + "═".repeat(70));
        console.log("  📊 ASSESSMENT SUMMARY");
        console.log("═".repeat(70));
        console.log(`  Plan ID:         ${result.planId}`);
        console.log(`  Duration:        ${(result.duration / 1000).toFixed(1)}s`);
        console.log(`  Phases:          ${result.phasesCompleted}`);
        console.log(`  Total Findings:  ${result.findings.length}`);

        if (result.findings.length > 0) {
            console.log("\n  📋 FINDINGS:");
            result.findings.forEach((f, i) => {
                console.log(`     ${i + 1}. [${f.severity.toUpperCase()}] ${f.title}`);
            });
        }
        console.log("\n" + "═".repeat(70) + "\n");
    }
}

export default Executor;

