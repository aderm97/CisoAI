/**
 * CisoAI API Server
 * 
 * HTTP server with SSE streaming for real-time UI updates
 * 
 * Endpoints:
 * - POST /api/assessment/plan - Create assessment plan
 * - POST /api/assessment/execute - Execute assessment (SSE stream)
 * - GET /api/assessment/:id - Get assessment status
 * - GET /api/skills - List available skills
 * - POST /api/approval/:id - Submit approval decision
 */

// Load environment variables
import "dotenv/config";

import { Hono } from "hono";
import { cors } from "hono/cors";
import { streamSSE } from "hono/streaming";
import { serve } from "@hono/node-server";
import { randomUUID } from "crypto";

import { Bus, Events } from "./bus.js";
import { Skills, type AssessmentContext } from "./skills.js";
import { Planner, type AssessmentObjective, type ExecutionPlan } from "./planner.js";
import { Executor, type ExecutorConfig, type Finding } from "./executor.js";
import { Tool } from "./tool.js";
import { Permission } from "./permission.js";

// =============================================================================
// Types
// =============================================================================

interface SSEClient {
    sessionId: string;
    send: (event: string, data: unknown) => void;
}

// =============================================================================
// State
// =============================================================================

const activePlans = new Map<string, ExecutionPlan>();
const activeClients = new Map<string, SSEClient[]>();
const pendingApprovals = new Map<string, { resolve: (approved: boolean) => void; task: any }>();

// =============================================================================
// App Setup
// =============================================================================

const app = new Hono();

// CORS for UI
app.use("/*", cors({
    origin: ["http://localhost:3000", "http://localhost:3001"],
    allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization", "x-session-id"],
}));

// =============================================================================
// Initialize
// =============================================================================

async function initializeSystems() {
    console.log("🚀 Initializing CisoAI systems...");
    Bus.init();
    await Tool.registerAll();
    await Skills.init();
    console.log("✅ Systems initialized");
}

// =============================================================================
// API Routes
// =============================================================================

// Health check
app.get("/api/health", (c) => {
    return c.json({ status: "ok", version: "1.0.0" });
});

// List skills
app.get("/api/skills", async (c) => {
    const skills = Skills.list();
    return c.json({
        count: skills.length,
        skills: skills.map(s => ({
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

// Get assessment types
app.get("/api/assessment/types", (c) => {
    const types = [
        { id: "external-vapt", name: "External VAPT", description: "External vulnerability assessment", defaultSkillCount: 5 },
        { id: "internal-vapt", name: "Internal VAPT", description: "Internal network assessment", defaultSkillCount: 4 },
        { id: "web-app-pentest", name: "Web App Pentest", description: "Web application security testing", defaultSkillCount: 5 },
        { id: "api-pentest", name: "API Security", description: "REST/GraphQL security testing", defaultSkillCount: 4 },
        { id: "cloud-audit", name: "Cloud Audit", description: "AWS/Azure/GCP configuration review", defaultSkillCount: 4 },
        { id: "code-review", name: "Code Review", description: "Security code analysis", defaultSkillCount: 4 },
    ];
    return c.json({ types });
});

// Create assessment plan
app.post("/api/assessment/plan", async (c) => {
    const body = await c.req.json<AssessmentObjective>();
    const sessionId = c.req.header("x-session-id") || randomUUID();

    try {
        const plan = await Planner.createPlan(sessionId, body);
        activePlans.set(plan.id, plan);

        return c.json({
            planId: plan.id,
            sessionId,
            phases: plan.phases.length,
            taskCount: plan.phases.reduce((sum, p) => sum + p.tasks.length, 0),
            skills: plan.selectedSkills.map(s => ({
                id: s.skill.id,
                name: s.skill.displayTitle,
                score: s.score,
            })),
            estimatedDuration: plan.estimatedDuration,
            riskLevel: plan.riskLevel,
            status: plan.status,
        });
    } catch (error) {
        return c.json({ error: String(error) }, 500);
    }
});

// Execute assessment with SSE streaming (GET because EventSource only supports GET)
app.get("/api/assessment/execute/:planId", async (c) => {
    const planId = c.req.param("planId");
    const plan = activePlans.get(planId);

    if (!plan) {
        return c.json({ error: "Plan not found" }, 404);
    }

    const sessionId = c.req.header("x-session-id") || randomUUID();

    return streamSSE(c, async (stream) => {
        const sendEvent = (event: string, data: unknown) => {
            stream.writeSSE({ event, data: JSON.stringify(data) });
        };

        // Register client for approval responses
        const client: SSEClient = { sessionId, send: sendEvent };
        if (!activeClients.has(sessionId)) {
            activeClients.set(sessionId, []);
        }
        activeClients.get(sessionId)!.push(client);

        // Subscribe to bus events
        const subscriptions: (() => void)[] = [];

        subscriptions.push(Bus.subscribe(Events.PLAN_PHASE_START, (data: any) => {
            if (data.sessionId === sessionId) {
                sendEvent("phase:started", data);
            }
        }));

        subscriptions.push(Bus.subscribe(Events.PLAN_PHASE_COMPLETE, (data: any) => {
            if (data.sessionId === sessionId) {
                sendEvent("phase:completed", data);
            }
        }));

        subscriptions.push(Bus.subscribe(Events.AGENT_TOOL_CALL, (data: any) => {
            if (data.sessionId === sessionId) {
                sendEvent("task:started", data);
            }
        }));

        subscriptions.push(Bus.subscribe(Events.AGENT_TOOL_RESULT, (data: any) => {
            if (data.sessionId === sessionId) {
                sendEvent("task:completed", data);
            }
        }));

        subscriptions.push(Bus.subscribe(Events.FINDING_DISCOVERED, (data: any) => {
            if (data.sessionId === sessionId) {
                sendEvent("finding:discovered", data.finding);
            }
        }));

        subscriptions.push(Bus.subscribe(Events.APPROVAL_REQUIRED, (data: any) => {
            if (data.sessionId === sessionId) {
                sendEvent("approval:required", {
                    approvalId: data.id,
                    task: data.task,
                    risk: data.risk,
                    details: data.details,
                });
            }
        }));

        try {
            sendEvent("assessment:started", { planId, sessionId });

            // Execute with streaming events
            const result = await Executor.execute({
                sessionId,
                plan,
                target: plan.objective.target,
                interactive: false, // Approvals come via API
                autoApproveRisk: "low",
                timeout: 60000,
            });

            sendEvent("assessment:completed", {
                planId,
                success: result.success,
                findings: result.findings,
                phasesCompleted: result.phasesCompleted,
                tasksCompleted: result.tasksCompleted,
                duration: result.duration,
            });
        } catch (error) {
            sendEvent("error", { message: String(error) });
        } finally {
            // Cleanup subscriptions
            subscriptions.forEach(unsub => unsub());

            // Remove client
            const clients = activeClients.get(sessionId);
            if (clients) {
                const idx = clients.indexOf(client);
                if (idx > -1) clients.splice(idx, 1);
            }
        }
    });
});

// Submit approval decision
app.post("/api/approval/:id", async (c) => {
    const approvalId = c.req.param("id");
    const { approved } = await c.req.json<{ approved: boolean }>();

    const pending = pendingApprovals.get(approvalId);
    if (!pending) {
        return c.json({ error: "Approval not found or expired" }, 404);
    }

    pending.resolve(approved);
    pendingApprovals.delete(approvalId);

    return c.json({ status: "ok", approved });
});

// Get assessment status
app.get("/api/assessment/:id", (c) => {
    const id = c.req.param("id");
    const plan = activePlans.get(id);

    if (!plan) {
        return c.json({ error: "Assessment not found" }, 404);
    }

    return c.json(plan);
});

// List assessments
app.get("/api/assessments", (c) => {
    const assessments = Array.from(activePlans.values()).map(p => ({
        id: p.id,
        target: p.objective.target,
        type: p.objective.type,
        status: p.status,
        phases: p.phases.length,
        createdAt: p.createdAt,
    }));
    return c.json(assessments);
});

// =============================================================================
// Start Server
// =============================================================================

const PORT = parseInt(process.env.PORT || "3001");

initializeSystems().then(() => {
    serve({ fetch: app.fetch, port: PORT }, () => {
        console.log(`
╔══════════════════════════════════════════════════════════════════╗
║                    🛡️  CisoAI API Server                        ║
╚══════════════════════════════════════════════════════════════════╝

  📍 Server running at: http://localhost:${PORT}
  
  Endpoints:
    GET  /api/health              Health check
    GET  /api/skills              List skills
    GET  /api/assessment/types    Assessment types
    POST /api/assessment/plan     Create plan
    POST /api/assessment/execute  Execute (SSE stream)
    POST /api/approval/:id        Submit approval
    GET  /api/assessments         List assessments

`);
    });
});

export default app;
