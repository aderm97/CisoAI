/**
 * CISOai Planning System
 * 
 * AI-powered task planning with:
 * - Skill-based assessment planning
 * - Phase-based execution
 * - Prompt caching for efficiency
 * - Agent-in-the-loop execution
 */

import Anthropic from "@anthropic-ai/sdk";
import { randomUUID } from "crypto";
import { Skills, type Skill, type SkillSelection, type AssessmentContext, type AssessmentType } from "./skills.js";
import { Bus, Events } from "./bus.js";

// =============================================================================
// Types
// =============================================================================

export interface ExecutionPlan {
  id: string;
  objective: AssessmentObjective;
  phases: PlanPhase[];
  selectedSkills: SkillSelection[];
  estimatedDuration: string;
  riskLevel: "low" | "medium" | "high";
  status: "draft" | "approved" | "in_progress" | "completed" | "failed";
  createdAt: string;
  updatedAt: string;
}

export interface AssessmentObjective {
  type: AssessmentType;
  target: string;
  scope: string[];
  constraints?: string[];
  compliance?: string[];
  methodology?: string;
  priority?: "speed" | "thoroughness" | "stealth";
}

export interface PlanPhase {
  id: string;
  name: string;
  description: string;
  tasks: PlanTask[];
  dependencies: string[];
  status: "pending" | "in_progress" | "completed" | "skipped" | "failed";
  startedAt?: string;
  completedAt?: string;
}

export interface PlanTask {
  id: string;
  name: string;
  description: string;
  toolName?: string;
  toolArgs?: Record<string, unknown>;
  skillId?: string;
  expectedOutput: string;
  validationCriteria: string[];
  status: "pending" | "in_progress" | "completed" | "failed";
  result?: TaskResult;
}

export interface TaskResult {
  success: boolean;
  output: unknown;
  findings: Finding[];
  duration: number;
  error?: string;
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
}

// =============================================================================
// Planner
// =============================================================================

export namespace Planner {
  let anthropic: Anthropic | null = null;

  export function init() {
    anthropic = new Anthropic();
  }

  /**
   * Create an execution plan for an assessment
   */
  export async function createPlan(
    sessionId: string,
    objective: AssessmentObjective
  ): Promise<ExecutionPlan> {
    if (!anthropic) init();

    Bus.publish(Events.AGENT_THINKING, {
      sessionId,
      message: "Analyzing assessment objective and selecting skills...",
    });

    // Step 1: Select relevant skills (max 8)
    const context: AssessmentContext = {
      type: objective.type,
      target: objective.target,
      scope: objective.scope,
      methodology: objective.methodology,
      compliance: objective.compliance,
      constraints: objective.constraints,
    };

    const selectedSkills = Skills.selectForAssessment(context, 8);

    Bus.publish(Events.AGENT_THINKING, {
      sessionId,
      message: `Selected ${selectedSkills.length} skills: ${selectedSkills.map(s => s.skill.displayTitle).join(", ")}`,
    });

    // Step 2: Build system prompt with cache control
    const { prompt: systemPrompt, cacheBreakpoints } = Skills.buildCachedSystemPrompt(
      selectedSkills.map(s => s.skill),
      PLANNER_BASE_PROMPT
    );

    // Step 3: Generate plan using AI with prompt caching
    const userPrompt = buildPlannerUserPrompt(objective, selectedSkills);

    const response = await anthropic!.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 8192,
      system: [
        {
          type: "text",
          text: systemPrompt,
          cache_control: { type: "ephemeral" },
        } as any, // cache_control is a beta feature not in SDK types yet
      ],
      messages: [{ role: "user", content: userPrompt }],
      temperature: 0.3,
    });

    // Step 4: Parse the plan
    const planContent = response.content[0];
    if (planContent.type !== "text") {
      throw new Error("Unexpected response type");
    }

    const plan = parsePlanFromResponse(planContent.text, objective, selectedSkills);

    Bus.publish(Events.AGENT_THINKING, {
      sessionId,
      message: `Created plan with ${plan.phases.length} phases`,
    });

    // Log cache usage
    const usage = response.usage as any;
    if (usage.cache_creation_input_tokens || usage.cache_read_input_tokens) {
      console.log(`📦 Cache: created=${usage.cache_creation_input_tokens ?? 0}, read=${usage.cache_read_input_tokens ?? 0}`);
    }

    return plan;
  }

  /**
   * Parse AI response into structured plan
   */
  function parsePlanFromResponse(
    text: string,
    objective: AssessmentObjective,
    selectedSkills: SkillSelection[]
  ): ExecutionPlan {
    // Try to extract JSON from response
    const jsonMatch = text.match(/```json\s*([\s\S]*?)\s*```/);

    let phases: PlanPhase[] = [];

    if (jsonMatch) {
      try {
        const parsed = JSON.parse(jsonMatch[1]);
        phases = parsed.phases ?? [];
      } catch {
        // Fall back to default phases
        phases = createDefaultPhases(objective);
      }
    } else {
      phases = createDefaultPhases(objective);
    }

    return {
      id: randomUUID(),
      objective,
      phases,
      selectedSkills,
      estimatedDuration: estimateDuration(phases),
      riskLevel: assessRiskLevel(objective),
      status: "draft",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  }

  /**
   * Create default phases based on assessment type
   */
  function createDefaultPhases(objective: AssessmentObjective): PlanPhase[] {
    const phaseTemplates: Record<AssessmentType, string[]> = {
      "external-vapt": ["Reconnaissance", "Scanning", "Enumeration", "Vulnerability Assessment", "Exploitation", "Reporting"],
      "internal-vapt": ["Network Discovery", "AD Enumeration", "Credential Attacks", "Lateral Movement", "Privilege Escalation", "Reporting"],
      "web-app-pentest": ["Information Gathering", "Authentication Testing", "Authorization Testing", "Input Validation", "Business Logic", "Reporting"],
      "api-pentest": ["API Discovery", "Authentication Testing", "Authorization Testing", "Input Validation", "Rate Limiting", "Reporting"],
      "mobile-pentest": ["Static Analysis", "Dynamic Analysis", "Network Analysis", "Local Storage", "Binary Protections", "Reporting"],
      "desktop-pentest": ["Static Analysis", "Runtime Analysis", "Memory Analysis", "IPC Testing", "Reporting"],
      "cloud-audit": ["IAM Review", "Storage Security", "Network Configuration", "Logging Review", "Compliance Check", "Reporting"],
      "code-review": ["Setup", "Automated Scanning", "Manual Review", "Finding Validation", "Reporting"],
      "red-team": ["OSINT", "Initial Access", "Execution", "Persistence", "Privilege Escalation", "Lateral Movement", "Exfiltration"],
      "compliance-audit": ["Scope Definition", "Control Mapping", "Evidence Collection", "Gap Analysis", "Remediation Planning"],
      "threat-model": ["Asset Identification", "Threat Identification", "Vulnerability Analysis", "Risk Assessment", "Mitigation Planning"],
    };

    const phaseNames = phaseTemplates[objective.type] ?? ["Planning", "Execution", "Reporting"];

    return phaseNames.map((name, idx) => ({
      id: `phase_${idx + 1}`,
      name,
      description: `${name} phase for ${objective.type}`,
      tasks: [],
      dependencies: idx > 0 ? [`phase_${idx}`] : [],
      status: "pending" as const,
    }));
  }

  function estimateDuration(phases: PlanPhase[]): string {
    const taskCount = phases.reduce((sum, p) => sum + p.tasks.length, 0);
    const hours = Math.max(1, Math.ceil(taskCount * 0.5));
    return hours > 8 ? `${Math.ceil(hours / 8)} days` : `${hours} hours`;
  }

  function assessRiskLevel(objective: AssessmentObjective): "low" | "medium" | "high" {
    const highRiskTypes: AssessmentType[] = ["red-team", "internal-vapt", "external-vapt"];
    const mediumRiskTypes: AssessmentType[] = ["web-app-pentest", "api-pentest", "mobile-pentest"];

    if (highRiskTypes.includes(objective.type)) return "high";
    if (mediumRiskTypes.includes(objective.type)) return "medium";
    return "low";
  }

  function buildPlannerUserPrompt(
    objective: AssessmentObjective,
    skills: SkillSelection[]
  ): string {
    return `Create a detailed execution plan for this security assessment:

## Assessment Objective
- **Type**: ${objective.type}
- **Target**: ${objective.target}
- **Scope**: ${objective.scope.join(", ")}
${objective.constraints ? `- **Constraints**: ${objective.constraints.join(", ")}` : ""}
${objective.compliance ? `- **Compliance**: ${objective.compliance.join(", ")}` : ""}
${objective.methodology ? `- **Methodology**: ${objective.methodology}` : ""}
${objective.priority ? `- **Priority**: ${objective.priority}` : ""}

## Selected Skills
${skills.map(s => `- ${s.skill.displayTitle} (${s.reason})`).join("\n")}

## Output Requirements
Return a JSON plan with this structure:
\`\`\`json
{
  "phases": [
    {
      "id": "phase_1",
      "name": "Phase Name",
      "description": "What this phase accomplishes",
      "tasks": [
        {
          "id": "task_1_1",
          "name": "Task Name",
          "description": "What this task does",
          "toolName": "nmap",
          "toolArgs": {"target": "${objective.target}", "ports": "1-65535"},
          "skillId": "skill_external-pentest",
          "expectedOutput": "List of open ports and services",
          "validationCriteria": ["Output contains port list", "No errors"]
        }
      ],
      "dependencies": []
    }
  ]
}
\`\`\`

Create a comprehensive plan with specific tasks for each phase.`;
  }
}

const PLANNER_BASE_PROMPT = `You are a security assessment planner with expertise in penetration testing, vulnerability assessment, and security auditing.

## Your Role
Create detailed, actionable execution plans for security assessments. Each plan should:
1. Follow industry-standard methodologies (PTES, OWASP, NIST)
2. Include specific tasks with tool commands
3. Consider scope constraints and compliance requirements
4. Prioritize based on risk and impact

## Planning Guidelines
- Start with passive reconnaissance before active scanning
- Always verify scope before testing
- Document evidence for all findings
- Include validation steps for each task
- Consider stealth requirements if specified

## Available Tools
- nmap, masscan, rustscan (network scanning)
- nuclei, nikto (vulnerability scanning)
- sqlmap, XSStrike (web testing)
- BloodHound, CrackMapExec (AD testing)
- Burp Suite, ffuf (web application)
- Frida, Objection (mobile)
- ScoutSuite, Prowler (cloud)
- Semgrep, CodeQL (code review)`;

// =============================================================================
// Executor
// =============================================================================

export namespace Executor {
  let anthropic: Anthropic | null = null;
  let activePlans = new Map<string, ExecutionPlan>();

  export function init() {
    anthropic = new Anthropic();
  }

  /**
   * Execute a plan with agent-in-the-loop
   */
  export async function* execute(
    sessionId: string,
    plan: ExecutionPlan
  ): AsyncGenerator<ExecutionEvent> {
    if (!anthropic) init();

    activePlans.set(plan.id, plan);
    plan.status = "in_progress";
    plan.updatedAt = new Date().toISOString();

    yield { type: "plan_started", planId: plan.id };

    try {
      // Execute phases sequentially
      for (const phase of plan.phases) {
        // Check dependencies
        const canStart = phase.dependencies.every(depId => {
          const dep = plan.phases.find(p => p.id === depId);
          return dep?.status === "completed";
        });

        if (!canStart) {
          phase.status = "skipped";
          yield { type: "phase_skipped", phaseId: phase.id, reason: "Dependencies not met" };
          continue;
        }

        yield { type: "phase_started", phaseId: phase.id, phaseName: phase.name };
        phase.status = "in_progress";
        phase.startedAt = new Date().toISOString();

        // Execute tasks within phase
        for (const task of phase.tasks) {
          yield* executeTask(sessionId, plan, phase, task);
        }

        phase.status = phase.tasks.every(t => t.status === "completed") ? "completed" : "failed";
        phase.completedAt = new Date().toISOString();

        yield { type: "phase_completed", phaseId: phase.id, status: phase.status };

        // Stop if critical phase failed
        if (phase.status === "failed" && isPhaseRequired(phase)) {
          plan.status = "failed";
          yield { type: "plan_failed", reason: `Required phase ${phase.name} failed` };
          return;
        }
      }

      plan.status = "completed";
      plan.updatedAt = new Date().toISOString();
      yield { type: "plan_completed", planId: plan.id };

    } catch (error) {
      plan.status = "failed";
      yield { type: "plan_failed", reason: String(error) };
    } finally {
      activePlans.delete(plan.id);
    }
  }

  /**
   * Execute a single task with AI guidance
   */
  async function* executeTask(
    sessionId: string,
    plan: ExecutionPlan,
    phase: PlanPhase,
    task: PlanTask
  ): AsyncGenerator<ExecutionEvent> {
    yield { type: "task_started", taskId: task.id, taskName: task.name };
    task.status = "in_progress";

    const startTime = Date.now();

    try {
      // Build context from selected skills
      const relevantSkill = plan.selectedSkills.find(s => s.skill.id === task.skillId);
      const skillContext = relevantSkill?.skill.skillContent ?? "";

      // Get AI guidance for task execution
      const guidance = await getTaskGuidance(sessionId, task, skillContext, plan.objective);

      yield { type: "task_guidance", taskId: task.id, guidance };

      // Execute the task (tool call or manual)
      if (task.toolName) {
        const toolResult = await executeToolTask(sessionId, task);

        yield { type: "task_tool_result", taskId: task.id, result: toolResult };

        // Analyze results for findings
        const findings = await analyzeForFindings(sessionId, task, toolResult, skillContext);

        for (const finding of findings) {
          yield { type: "finding_discovered", finding };
          Bus.publish(Events.FINDING_DISCOVERED, { sessionId, finding });
        }

        task.result = {
          success: true,
          output: toolResult,
          findings,
          duration: Date.now() - startTime,
        };
      } else {
        // Manual task - provide guidance only
        task.result = {
          success: true,
          output: guidance,
          findings: [],
          duration: Date.now() - startTime,
        };
      }

      task.status = "completed";
      yield { type: "task_completed", taskId: task.id, result: task.result };

    } catch (error) {
      task.status = "failed";
      task.result = {
        success: false,
        output: null,
        findings: [],
        duration: Date.now() - startTime,
        error: String(error),
      };
      yield { type: "task_failed", taskId: task.id, error: String(error) };
    }
  }

  /**
   * Get AI guidance for task execution
   */
  async function getTaskGuidance(
    sessionId: string,
    task: PlanTask,
    skillContext: string,
    objective: AssessmentObjective
  ): Promise<string> {
    const response = await anthropic!.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 2048,
      system: [
        {
          type: "text",
          text: `You are a security testing expert executing an assessment task.

## Skill Context
${skillContext}

## Guidelines
- Provide specific, actionable guidance
- Include exact commands when applicable
- Consider safety and scope constraints
- Note potential risks`,
          cache_control: { type: "ephemeral" },
        } as any, // cache_control is beta feature
      ],
      messages: [{
        role: "user",
        content: `Execute this task:

**Task**: ${task.name}
**Description**: ${task.description}
**Target**: ${objective.target}
**Expected Output**: ${task.expectedOutput}

${task.toolName ? `**Tool**: ${task.toolName}\n**Args**: ${JSON.stringify(task.toolArgs)}` : ""}

Provide step-by-step guidance for executing this task.`,
      }],
      temperature: 0.3,
    });

    const content = response.content[0];
    return content.type === "text" ? content.text : "";
  }

  /**
   * Execute a tool-based task
   */
  async function executeToolTask(
    sessionId: string,
    task: PlanTask
  ): Promise<unknown> {
    // Import Tool dynamically to avoid circular dependency
    const { Tool } = await import("./tool.js");

    const result = await Tool.execute(task.toolName!, task.toolArgs ?? {}, {
      sessionId,
    });

    return result;
  }

  /**
   * Analyze tool output for security findings
   */
  async function analyzeForFindings(
    sessionId: string,
    task: PlanTask,
    toolResult: unknown,
    skillContext: string
  ): Promise<Finding[]> {
    const response = await anthropic!.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 4096,
      system: [
        {
          type: "text",
          text: `You are a security analyst identifying vulnerabilities from tool output.

## Skill Context
${skillContext}

## Output Requirements
Return a JSON array of findings. Each finding should have:
- id: unique identifier
- severity: critical/high/medium/low/info
- title: brief description
- description: detailed explanation
- evidence: relevant output excerpt
- remediation: fix recommendation
- cwe: CWE ID if applicable
- cvss: CVSS score if calculable
- affectedAsset: what is affected`,
          cache_control: { type: "ephemeral" },
        } as any, // cache_control is beta feature
      ],
      messages: [{
        role: "user",
        content: `Analyze this output for security findings:

**Task**: ${task.name}
**Tool**: ${task.toolName ?? "N/A"}

**Output**:
\`\`\`
${JSON.stringify(toolResult, null, 2).slice(0, 8000)}
\`\`\`

Return findings as JSON array. If no vulnerabilities found, return empty array [].`,
      }],
      temperature: 0.2,
    });

    const content = response.content[0];
    if (content.type !== "text") return [];

    try {
      const jsonMatch = content.text.match(/\[[\s\S]*\]/);
      if (jsonMatch) {
        const findings = JSON.parse(jsonMatch[0]) as Finding[];
        return findings.map(f => ({ ...f, id: f.id ?? randomUUID() }));
      }
    } catch {
      // Failed to parse findings
    }

    return [];
  }

  function isPhaseRequired(phase: PlanPhase): boolean {
    // First and last phases are typically required
    return phase.name.toLowerCase().includes("reconnaissance") ||
      phase.name.toLowerCase().includes("reporting") ||
      phase.dependencies.length === 0;
  }

  /**
   * Get active plan status
   */
  export function getPlanStatus(planId: string): ExecutionPlan | undefined {
    return activePlans.get(planId);
  }

  /**
   * Cancel plan execution
   */
  export function cancelPlan(planId: string): boolean {
    const plan = activePlans.get(planId);
    if (plan) {
      plan.status = "failed";
      activePlans.delete(planId);
      return true;
    }
    return false;
  }
}

// =============================================================================
// Event Types
// =============================================================================

export type ExecutionEvent =
  | { type: "plan_started"; planId: string }
  | { type: "plan_completed"; planId: string }
  | { type: "plan_failed"; reason: string }
  | { type: "phase_started"; phaseId: string; phaseName: string }
  | { type: "phase_completed"; phaseId: string; status: string }
  | { type: "phase_skipped"; phaseId: string; reason: string }
  | { type: "task_started"; taskId: string; taskName: string }
  | { type: "task_guidance"; taskId: string; guidance: string }
  | { type: "task_tool_result"; taskId: string; result: unknown }
  | { type: "task_completed"; taskId: string; result: TaskResult }
  | { type: "task_failed"; taskId: string; error: string }
  | { type: "finding_discovered"; finding: Finding };

export default { Planner, Executor };
