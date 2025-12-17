/**
 * CisoAI Assessment Executor
 * 
 * Executes assessment plans with:
 * - Real tool execution
 * - Human-in-the-loop approval for risky actions
 * - Claude-powered finding analysis
 * - Real-time event streaming
 */

import Anthropic from "@anthropic-ai/sdk";
import { randomUUID } from "crypto";
import * as readline from "readline";
import { Bus, Events } from "./bus.js";
import { Tool, type ToolOutput } from "./tool.js";
import { Permission } from "./permission.js";
import { Skills } from "./skills.js";
import { Planner, type ExecutionPlan, type PlanPhase, type PlanTask, type AssessmentObjective } from "./planner.js";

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
}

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
}

// =============================================================================
// CLI Approval Interface
// =============================================================================

async function promptForApproval(action: string, risk: string, details: string): Promise<boolean> {
    const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout,
    });

    console.log("\n┌─────────────────────────────────────────────────────────────────┐");
    console.log("│  ⚠️  HUMAN APPROVAL REQUIRED                                    │");
    console.log("├─────────────────────────────────────────────────────────────────┤");
    console.log(`│  Action: ${action.substring(0, 55).padEnd(55)}│`);
    console.log(`│  Risk: ${risk.toUpperCase().padEnd(57)}│`);
    console.log("├─────────────────────────────────────────────────────────────────┤");
    console.log(`│  ${details.substring(0, 63).padEnd(63)}│`);
    console.log("└─────────────────────────────────────────────────────────────────┘");

    return new Promise((resolve) => {
        rl.question("\n  Approve this action? (y/n): ", (answer) => {
            rl.close();
            resolve(answer.toLowerCase() === "y" || answer.toLowerCase() === "yes");
        });
    });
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
        console.log("  🚀 CisoAI Assessment Executor");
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

        // Configure permission system
        Permission.configure({
            mode: config.interactive ? "hybrid" : "auto",
            autoApproveRisk: config.autoApproveRisk === "none" ? "none" : config.autoApproveRisk,
            timeout: config.timeout || 300000,
            defaultDeny: true,
        });

        // Execute phases
        for (const phase of plan.phases) {
            console.log(`\n📍 Phase ${result.phasesCompleted + 1}/${plan.phases.length}: ${phase.name}`);
            console.log(`   ${phase.description}`);
            console.log("─".repeat(60));

            const phaseResult = await executePhase(config, phase, result.findings);

            result.tasksCompleted += phaseResult.tasksCompleted;
            result.tasksSkipped += phaseResult.tasksSkipped;
            result.findings.push(...phaseResult.findings);
            result.errors.push(...phaseResult.errors);

            if (phaseResult.failed) {
                console.log(`   ⚠️ Phase failed: ${phaseResult.failReason}`);
                result.errors.push(`Phase ${phase.name} failed: ${phaseResult.failReason}`);
                // Continue to next phase instead of stopping entirely
            }

            result.phasesCompleted++;

            console.log(`   ✓ Phase complete: ${phaseResult.tasksCompleted} tasks, ${phaseResult.findings.length} findings`);
        }

        result.duration = Date.now() - startTime;

        // Print summary
        printSummary(result);

        return result;
    }

    /**
     * Execute a single phase
     */
    async function executePhase(
        config: ExecutorConfig,
        phase: PlanPhase,
        existingFindings: Finding[]
    ): Promise<{
        tasksCompleted: number;
        tasksSkipped: number;
        findings: Finding[];
        errors: string[];
        failed: boolean;
        failReason?: string;
    }> {
        const result = {
            tasksCompleted: 0,
            tasksSkipped: 0,
            findings: [] as Finding[],
            errors: [] as string[],
            failed: false,
            failReason: undefined as string | undefined,
        };

        for (const task of phase.tasks) {
            console.log(`\n   📋 Task: ${task.name}`);

            try {
                const taskResult = await executeTask(config, task, phase.name);

                if (taskResult.skipped) {
                    console.log(`      ⏭️ Skipped: ${taskResult.skipReason}`);
                    result.tasksSkipped++;
                } else {
                    console.log(`      ✓ Completed in ${taskResult.duration}ms`);
                    result.tasksCompleted++;

                    // Analyze for findings
                    if (taskResult.output) {
                        const findings = await analyzeToolOutput(
                            config.sessionId,
                            task,
                            phase.name,
                            taskResult.output
                        );

                        if (findings.length > 0) {
                            console.log(`      🔍 Found ${findings.length} potential finding(s)`);
                            for (const f of findings) {
                                console.log(`         • ${f.severity.toUpperCase()}: ${f.title}`);
                            }
                            result.findings.push(...findings);
                        }
                    }
                }
            } catch (error) {
                const errMsg = error instanceof Error ? error.message : String(error);
                console.log(`      ❌ Error: ${errMsg}`);
                result.errors.push(`Task ${task.name}: ${errMsg}`);
            }
        }

        return result;
    }

    /**
     * Execute a single task
     */
    async function executeTask(
        config: ExecutorConfig,
        task: PlanTask,
        phaseName: string
    ): Promise<{
        skipped: boolean;
        skipReason?: string;
        output?: ToolOutput;
        duration: number;
    }> {
        const startTime = Date.now();

        // Determine risk level
        const risk = assessTaskRisk(task);

        // Check if approval needed
        if (shouldRequireApproval(risk, config.autoApproveRisk)) {
            if (config.interactive) {
                const approved = await promptForApproval(
                    task.name,
                    risk,
                    `Tool: ${task.toolName || "manual"} | Target: ${config.target}`
                );

                if (!approved) {
                    return {
                        skipped: true,
                        skipReason: "User denied approval",
                        duration: Date.now() - startTime,
                    };
                }
            } else {
                // Non-interactive mode - skip high-risk tasks
                return {
                    skipped: true,
                    skipReason: `${risk} risk - requires interactive approval`,
                    duration: Date.now() - startTime,
                };
            }
        }

        // Execute the tool
        if (task.toolName && Tool.exists(task.toolName)) {
            const output = await Tool.execute(
                task.toolName,
                {
                    ...task.toolArgs,
                    target: task.toolArgs?.target || config.target,
                    url: task.toolArgs?.url || config.target,
                },
                { sessionId: config.sessionId, target: config.target }
            );

            return {
                skipped: false,
                output,
                duration: Date.now() - startTime,
            };
        } else if (task.toolName) {
            // Tool not found - use HTTP-based fallback for common tools
            const output = await executeHttpBasedTool(task, config.target, config.sessionId);
            return {
                skipped: false,
                output,
                duration: Date.now() - startTime,
            };
        }

        // No tool specified - task is manual/guidance only
        return {
            skipped: true,
            skipReason: "Manual task - no automated tool",
            duration: Date.now() - startTime,
        };
    }

    /**
     * HTTP-based tool fallback for common security tools
     */
    async function executeHttpBasedTool(
        task: PlanTask,
        target: string,
        sessionId: string
    ): Promise<ToolOutput> {
        const startTime = Date.now();
        const toolName = task.toolName?.toLowerCase() || "";

        // Map common tools to HTTP requests
        if (toolName.includes("curl") || toolName.includes("http")) {
            return await Tool.execute("curl", { url: target, method: "GET" }, { sessionId });
        }

        if (toolName.includes("nikto") || toolName.includes("scan")) {
            // Simulate basic header check
            const result = await Tool.execute("curl", {
                url: target,
                method: "GET",
            }, { sessionId });

            return {
                success: result.success,
                data: {
                    ...(result.data as Record<string, unknown> || {}),
                    tool: "nikto_simulation",
                    note: "Header-based security check",
                },
                duration: Date.now() - startTime,
            };
        }

        if (toolName.includes("ferox") || toolName.includes("dir") || toolName.includes("gobuster")) {
            // Directory brute-force simulation
            const commonPaths = [
                "/admin", "/login", "/wp-admin", "/phpmyadmin", "/backup",
                "/.git", "/.env", "/config", "/api", "/v1", "/v2",
            ];

            const foundPaths: string[] = [];
            for (const path of commonPaths) {
                const result = await Tool.execute("curl", {
                    url: `${target}${path}`,
                    timeout: 5000,
                }, { sessionId });

                const data = result.data as any;
                if (data?.status && data.status !== 404) {
                    foundPaths.push(`${path} (${data.status})`);
                }
            }

            return {
                success: true,
                data: {
                    tool: "directory_scan",
                    target,
                    pathsChecked: commonPaths.length,
                    foundPaths,
                },
                duration: Date.now() - startTime,
            };
        }

        // Default: return info that tool needs manual execution
        return {
            success: false,
            data: null,
            error: `Tool '${task.toolName}' not available - requires manual execution`,
            duration: Date.now() - startTime,
        };
    }

    /**
     * Assess risk level of a task
     */
    function assessTaskRisk(task: PlanTask): "low" | "medium" | "high" {
        const toolName = task.toolName?.toLowerCase() || "";
        const taskName = task.name.toLowerCase();

        // High risk tools/tasks
        const highRiskPatterns = [
            "sqlmap", "exploit", "metasploit", "payload", "shell",
            "command injection", "rce", "remote code", "upload",
        ];

        for (const pattern of highRiskPatterns) {
            if (toolName.includes(pattern) || taskName.includes(pattern)) {
                return "high";
            }
        }

        // Medium risk
        const mediumRiskPatterns = [
            "xss", "injection", "authentication", "brute", "hydra",
            "password", "fuzz", "nuclei", "burp",
        ];

        for (const pattern of mediumRiskPatterns) {
            if (toolName.includes(pattern) || taskName.includes(pattern)) {
                return "medium";
            }
        }

        return "low";
    }

    /**
     * Check if approval is needed
     */
    function shouldRequireApproval(
        taskRisk: "low" | "medium" | "high",
        autoApproveRisk: "none" | "low" | "medium"
    ): boolean {
        if (autoApproveRisk === "none") return true;
        if (autoApproveRisk === "low" && taskRisk !== "low") return true;
        if (autoApproveRisk === "medium" && taskRisk === "high") return true;
        return false;
    }

    /**
     * Analyze tool output for findings using Claude
     */
    async function analyzeToolOutput(
        sessionId: string,
        task: PlanTask,
        phaseName: string,
        output: ToolOutput
    ): Promise<Finding[]> {
        if (!output.success) return [];

        const outputStr = JSON.stringify(output.data, null, 2);
        if (outputStr.length < 100) return []; // Too short to analyze

        try {
            const response = await anthropic.messages.create({
                model: "claude-sonnet-4-20250514",
                max_tokens: 2048,
                system: `You are a security analyst reviewing tool output for vulnerabilities.
        
Output JSON array of findings. Each finding needs:
- severity: critical/high/medium/low/info
- title: brief title
- description: what was found
- evidence: relevant excerpt
- remediation: how to fix

If no vulnerabilities, return empty array [].`,
                messages: [{
                    role: "user",
                    content: `Analyze this tool output from task "${task.name}":

\`\`\`json
${outputStr.slice(0, 4000)}
\`\`\`

Return findings as JSON array.`,
                }],
                temperature: 0.1,
            });

            const content = response.content[0];
            if (content.type !== "text") return [];

            const jsonMatch = content.text.match(/\[\s*\{[\s\S]*\}\s*\]/);
            if (jsonMatch) {
                const findings = JSON.parse(jsonMatch[0]) as Finding[];
                return findings.map(f => ({
                    ...f,
                    id: randomUUID(),
                    phase: phaseName,
                    task: task.name,
                }));
            }
        } catch (error) {
            // Failed to analyze
        }

        return [];
    }

    /**
     * Print execution summary
     */
    function printSummary(result: ExecutorResult): void {
        console.log("\n" + "═".repeat(70));
        console.log("  📊 ASSESSMENT SUMMARY");
        console.log("═".repeat(70));
        console.log(`  Plan ID:         ${result.planId}`);
        console.log(`  Duration:        ${(result.duration / 1000).toFixed(1)}s`);
        console.log(`  Phases:          ${result.phasesCompleted}`);
        console.log(`  Tasks Completed: ${result.tasksCompleted}`);
        console.log(`  Tasks Skipped:   ${result.tasksSkipped}`);
        console.log(`  Total Findings:  ${result.findings.length}`);

        if (result.findings.length > 0) {
            console.log("\n  📋 FINDINGS BY SEVERITY:");
            const bySeverity = {
                critical: result.findings.filter(f => f.severity === "critical"),
                high: result.findings.filter(f => f.severity === "high"),
                medium: result.findings.filter(f => f.severity === "medium"),
                low: result.findings.filter(f => f.severity === "low"),
                info: result.findings.filter(f => f.severity === "info"),
            };

            if (bySeverity.critical.length) console.log(`     🔴 Critical: ${bySeverity.critical.length}`);
            if (bySeverity.high.length) console.log(`     🟠 High: ${bySeverity.high.length}`);
            if (bySeverity.medium.length) console.log(`     🟡 Medium: ${bySeverity.medium.length}`);
            if (bySeverity.low.length) console.log(`     🟢 Low: ${bySeverity.low.length}`);
            if (bySeverity.info.length) console.log(`     🔵 Info: ${bySeverity.info.length}`);

            console.log("\n  📝 DETAILED FINDINGS:");
            result.findings.forEach((f, i) => {
                console.log(`\n     ${i + 1}. [${f.severity.toUpperCase()}] ${f.title}`);
                console.log(`        ${f.description?.substring(0, 80)}`);
                if (f.affectedAsset) console.log(`        Asset: ${f.affectedAsset}`);
                if (f.cwe) console.log(`        CWE: ${f.cwe}`);
            });
        }

        if (result.errors.length > 0) {
            console.log("\n  ⚠️ ERRORS:");
            result.errors.forEach((e, i) => console.log(`     ${i + 1}. ${e}`));
        }

        console.log("\n" + "═".repeat(70) + "\n");
    }
}

export default Executor;
