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
  name?: string;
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
  tasks: PlanTask[]; // Backwards compatibility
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
    console.log(`📋 [Planner] Selected ${selectedSkills.length} skills for ${objective.target}`);

    // Step 2: Build system prompt with cache control
    const { prompt: systemPrompt } = Skills.buildCachedSystemPrompt(
      selectedSkills.map(s => s.skill),
      PLANNER_BASE_PROMPT
    );

    // Step 3: Generate plan using AI
    const userPrompt = buildPlannerUserPrompt(objective, selectedSkills);

    try {
      const response = await anthropic!.messages.create({
        model: "claude-3-haiku-20240307",
        max_tokens: 4096,
        system: systemPrompt,
        messages: [{ role: "user", content: userPrompt }],
        temperature: 0.3,
      });

      const planContent = response.content[0];
      if (planContent.type !== "text") throw new Error("Unexpected response type");

      const plan = parsePlanFromResponse(planContent.text, objective, selectedSkills);

      Bus.publish(Events.AGENT_THINKING, {
        sessionId,
        message: `Created strategic plan with ${plan.phases.length} phases`,
      });

      return plan;
    } catch (err: any) {
      console.error("❌ [Planner] Claude API Error:", err.message);
      throw err;
    }
  }

  function parsePlanFromResponse(
    text: string,
    objective: AssessmentObjective,
    selectedSkills: SkillSelection[]
  ): ExecutionPlan {
    const jsonMatch = text.match(/```json\s*([\s\S]*?)\s*```/);
    let phases: PlanPhase[] = [];

    if (jsonMatch) {
      try {
        const parsed = JSON.parse(jsonMatch[1]);
        phases = (parsed.phases ?? []).map((p: any) => ({
          ...p,
          tasks: p.tasks ?? [],
          dependencies: p.dependencies ?? [],
          status: "pending"
        }));
      } catch {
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
      estimatedDuration: "TBD",
      riskLevel: "medium",
      status: "draft",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  }

  function createDefaultPhases(objective: AssessmentObjective): PlanPhase[] {
    const phaseNames = ["Reconnaissance", "Investigation", "Reporting"];
    return phaseNames.map((name, idx) => ({
      id: `phase_${idx + 1}`,
      name,
      description: `${name} phase for ${objective.type}`,
      tasks: [],
      dependencies: idx > 0 ? [`phase_${idx}`] : [],
      status: "pending",
    }));
  }

  function buildPlannerUserPrompt(
    objective: AssessmentObjective,
    skills: SkillSelection[]
  ): string {
    return `Create a strategic execution plan for this security assessment:

## Assessment Objective
- **Type**: ${objective.type}
- **Target**: ${objective.target}
- **Scope**: ${objective.scope.join(", ")}
${objective.constraints ? `- **Constraints**: ${objective.constraints.join(", ")}` : ""}

## Selected Skills to Leverage
${skills.map(s => `- ${s.skill.displayTitle}: ${s.skill.description}`).join("\n")}

## Output Requirements
Return a JSON plan with 3-5 logical phases. Each phase should be an investigation objective.
\`\`\`json
{
  "phases": [
    {
      "id": "phase_1",
      "name": "Phase Name",
      "description": "DETAILED investigation objective for the agentic pentester. Explain what to look for and which patterns to test based on the target and skills."
    }
  ]
}
\`\`\``;
  }
}

const PLANNER_BASE_PROMPT = `You are a strategic security assessment planner. 
Your role is to decompose a complex security assessment objective into 3-5 high-level investigation phases.

### Your Strategy:
1. **Methodology First**: Follow industry standards like PTES, OWASP, or NIST. Use the provided skills to inform your phase descriptions.
2. **Phase Objectives**: Each phase must have a clear, descriptive objective. Don't just list a title; explain what the agent should investigate.
3. **Agent Guidance**: Provide specific instructions for the agentic executor on what to look for and which skills to prioritize. Be as specific as possible regarding the target type.
4. **Adaptive Context**: Remind the agent that it can pivot based on its findings.

### Available Tools for the Agent:
- nmap, nuclei (real execution)
- terminal (arbitrary command execution - USE WITH CAUTION)
- status_update (for UI feedback)
- report_finding (for documenting results)`;

export default Planner;
