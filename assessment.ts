/**
 * Assessment API Routes
 * 
 * Endpoints for creating and executing security assessments with:
 * - Up to 8 skills loaded per assessment
 * - Prompt caching for efficiency
 * - Agent-in-the-loop execution
 */

import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { Skills, type AssessmentContext, type AssessmentType, type SkillSelection } from "./skills.js";
import { Planner, Executor, type AssessmentObjective, type ExecutionEvent, type PlanPhase } from "./planner.js";
import { Bus, Events } from "./bus.js";
import { randomUUID } from "crypto";

export const assessmentRoutes = new Hono();

// ============================================================================
// Create Assessment Plan
// ============================================================================

assessmentRoutes.post("/plan", async (c) => {
  const body = await c.req.json<{
    type: AssessmentType;
    target: string;
    scope: string[];
    constraints?: string[];
    compliance?: string[];
    methodology?: string;
    priority?: "speed" | "thoroughness" | "stealth";
  }>();

  const sessionId = c.req.header("x-session-id") ?? randomUUID();

  // Validate required fields
  if (!body.type || !body.target || !body.scope?.length) {
    return c.json({ error: "Missing required fields: type, target, scope" }, 400);
  }

  try {
    const objective: AssessmentObjective = {
      type: body.type,
      target: body.target,
      scope: body.scope,
      constraints: body.constraints,
      compliance: body.compliance,
      methodology: body.methodology,
      priority: body.priority,
    };

    // Create the plan (selects skills, generates phases/tasks)
    const plan = await Planner.createPlan(sessionId, objective);

    return c.json({
      planId: plan.id,
      phases: plan.phases.length,
      taskCount: plan.phases.reduce((sum: number, p: PlanPhase) => sum + p.tasks.length, 0),
      skills: plan.selectedSkills.map((s: SkillSelection) => ({
        id: s.skill.id,
        name: s.skill.displayTitle,
        score: s.score,
        reason: s.reason,
      })),
      estimatedDuration: plan.estimatedDuration,
      riskLevel: plan.riskLevel,
      status: plan.status,
      plan, // Full plan for inspection
    });
  } catch (error) {
    console.error("Plan creation failed:", error);
    return c.json({ error: String(error) }, 500);
  }
});

// ============================================================================
// Execute Assessment (SSE Stream)
// ============================================================================

assessmentRoutes.post("/execute", async (c) => {
  const body = await c.req.json<{
    type: AssessmentType;
    target: string;
    scope: string[];
    constraints?: string[];
    compliance?: string[];
    methodology?: string;
    priority?: "speed" | "thoroughness" | "stealth";
    autoApprove?: boolean; // Auto-approve low-risk tasks
  }>();

  const sessionId = c.req.header("x-session-id") ?? randomUUID();

  if (!body.type || !body.target || !body.scope?.length) {
    return c.json({ error: "Missing required fields" }, 400);
  }

  // Create session for this assessment
  const session = {
    id: randomUUID(),
    agent: "assessment",
    metadata: { assessmentType: body.type, target: body.target },
  };

  return streamSSE(c, async (stream) => {
    try {
      const objective: AssessmentObjective = {
        type: body.type,
        target: body.target,
        scope: body.scope,
        constraints: body.constraints,
        compliance: body.compliance,
        methodology: body.methodology,
        priority: body.priority,
      };

      // Create plan
      await stream.writeSSE({
        event: "status",
        data: JSON.stringify({ message: "Creating assessment plan..." }),
      });

      const plan = await Planner.createPlan(session.id, objective);

      await stream.writeSSE({
        event: "plan_created",
        data: JSON.stringify({
          planId: plan.id,
          phases: plan.phases.length,
          skills: plan.selectedSkills.map((s: SkillSelection) => s.skill.displayTitle),
        }),
      });

      // Execute plan with streaming events
      for await (const event of Executor.execute(session.id, plan)) {
        await stream.writeSSE({
          event: event.type,
          data: JSON.stringify(event),
        });

        // Small delay to prevent overwhelming the client
        await new Promise((resolve) => setTimeout(resolve, 50));
      }

      await stream.writeSSE({
        event: "complete",
        data: JSON.stringify({ planId: plan.id, status: plan.status }),
      });
    } catch (error) {
      await stream.writeSSE({
        event: "error",
        data: JSON.stringify({ error: String(error) }),
      });
    }
  });
});

// ============================================================================
// List Available Skills
// ============================================================================

assessmentRoutes.get("/skills", async (c) => {
  const category = c.req.query("category");

  let skills = Skills.list();

  if (category) {
    skills = Skills.byCategory(category as any);
  }

  return c.json({
    count: skills.length,
    skills: skills.map((s) => ({
      id: s.id,
      name: s.displayTitle,
      description: s.description,
      category: s.category,
      tags: s.tags,
      source: s.source,
      tokenEstimate: s.tokenEstimate,
    })),
  });
});

// ============================================================================
// Get Skills for Assessment Type
// ============================================================================

assessmentRoutes.post("/skills/select", async (c) => {
  const body = await c.req.json<{
    type: AssessmentType;
    target: string;
    scope: string[];
    compliance?: string[];
    maxSkills?: number;
  }>();

  const context: AssessmentContext = {
    type: body.type,
    target: body.target,
    scope: body.scope,
    compliance: body.compliance,
  };

  const selections = Skills.selectForAssessment(context, body.maxSkills ?? 8);

  return c.json({
    count: selections.length,
    maxAllowed: 8,
    totalTokens: selections.reduce((sum: number, s: SkillSelection) => sum + s.skill.tokenEstimate, 0),
    skills: selections.map((s: SkillSelection) => ({
      id: s.skill.id,
      name: s.skill.displayTitle,
      category: s.skill.category,
      score: s.score,
      reason: s.reason,
      tokenEstimate: s.skill.tokenEstimate,
    })),
  });
});

// ============================================================================
// Get Assessment Types
// ============================================================================

assessmentRoutes.get("/types", async (c) => {
  const types: Array<{
    id: AssessmentType;
    name: string;
    description: string;
    defaultSkillCount: number;
  }> = [
      {
        id: "external-vapt",
        name: "External VAPT",
        description: "External network penetration testing and vulnerability assessment",
        defaultSkillCount: 5,
      },
      {
        id: "internal-vapt",
        name: "Internal VAPT",
        description: "Internal network and Active Directory security assessment",
        defaultSkillCount: 4,
      },
      {
        id: "web-app-pentest",
        name: "Web Application Pentest",
        description: "OWASP-based web application security testing",
        defaultSkillCount: 5,
      },
      {
        id: "api-pentest",
        name: "API Security Testing",
        description: "REST, GraphQL, and API security assessment",
        defaultSkillCount: 4,
      },
      {
        id: "mobile-pentest",
        name: "Mobile App Pentest",
        description: "iOS and Android application security testing",
        defaultSkillCount: 5,
      },
      {
        id: "desktop-pentest",
        name: "Desktop App Pentest",
        description: "Windows, macOS, Linux application security",
        defaultSkillCount: 3,
      },
      {
        id: "cloud-audit",
        name: "Cloud Security Audit",
        description: "AWS, Azure, GCP security configuration review",
        defaultSkillCount: 4,
      },
      {
        id: "code-review",
        name: "Security Code Review",
        description: "Source code security analysis and SAST",
        defaultSkillCount: 4,
      },
      {
        id: "red-team",
        name: "Red Team Assessment",
        description: "Adversary simulation and attack chain testing",
        defaultSkillCount: 5,
      },
      {
        id: "compliance-audit",
        name: "Compliance Audit",
        description: "PCI-DSS, ISO 27001, SOC2, HIPAA compliance",
        defaultSkillCount: 4,
      },
      {
        id: "threat-model",
        name: "Threat Modeling",
        description: "Architecture security review and threat analysis",
        defaultSkillCount: 4,
      },
    ];

  return c.json({ types });
});

export default assessmentRoutes;
