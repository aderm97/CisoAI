/**
 * TYGR Security API Server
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

process.on("uncaughtException", (err) => {
    console.error("🔥 UNCAUGHT EXCEPTION:", err);
});

process.on("unhandledRejection", (reason, promise) => {
    console.error("🔥 UNHANDLED REJECTION:", reason);
});

if (!process.env.ANTHROPIC_API_KEY && process.env.MOCK_MODE !== "true") {
    console.warn("⚠️  WARNING: ANTHROPIC_API_KEY is not set. Planner will fail in real mode.");
}

import { Hono } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import { streamSSE } from "hono/streaming";
import { serve } from "@hono/node-server";
import { randomUUID } from "crypto";
import Redis from "ioredis";

import { Bus, Events } from "./bus.js";
import { Skills, type AssessmentContext } from "./skills.js";
import { Planner, type AssessmentObjective, type ExecutionPlan } from "./planner.js";
import { Executor, type ExecutorConfig, type Finding } from "./executor.js";
import { Tool } from "./tool.js";
import { Permission } from "./permission.js";
import { prisma, redis, publishToFeed, safePublish, safeSubscribe } from "./db.js";
import { enqueueAssessment, scheduleAssessment } from "./queue.js";
import { Reporter } from "./reporter.js";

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

//const activePlans = new Map<string, ExecutionPlan>();
const activeClients = new Map<string, SSEClient[]>();

// =============================================================================
// App Setup
// =============================================================================

const app = new Hono();

// Middleware
app.use("*", logger());

// CORS for UI
app.use("/*", cors({
    origin: [
        "http://localhost:3000", "http://localhost:3001", "http://localhost:3002",
        "http://127.0.0.1:3000", "http://127.0.0.1:3001", "http://127.0.0.1:3002"
    ],
    allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization", "x-session-id"],
}));

// =============================================================================
// Initialize
// =============================================================================

async function initializeSystems() {
    console.log("🚀 Initializing TYGR Security Enterprise systems...");

    // 1. Bus Initialization
    try {
        Bus.init();
    } catch (err) {
        console.warn("⚠️  Bus initialization failed, some real-time features may be degraded.");
    }

    // 2. Tool & Skill Registration
    try {
        await Tool.registerAll();
        await Skills.init();
    } catch (err) {
        console.error("❌ Critical: Tool/Skill initialization failed:", err);
    }

    // 3. Database Connection & Seeding
    try {
        await prisma.$connect();
        console.log("✅ Database Connected (Prisma)");

        // Seed Default Org
        await prisma.organization.upsert({
            where: { id: "default-org" },
            update: {},
            create: {
                id: "default-org",
                name: "TYGR Security Operations"
            }
        });
        console.log("✅ Default Organization Seeded");
    } catch (err) {
        console.error("❌ Database Connection Failed. Platform will run in EPHEMERAL MODE.");
        console.warn("💡 Tip: Run 'npm run infra:up' to start Postgres/Redis via Docker.");
    }

    console.log("✅ Systems initialization phase complete");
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

// Get single assessment by ID (with findings for playback mode)
app.get("/api/assessment/:id", async (c) => {
    const id = c.req.param("id");
    try {
        const assessment = await prisma.assessment.findUnique({
            where: { id },
            include: { findings: true }
        });
        if (!assessment) {
            return c.json({ error: "Assessment not found" }, 404);
        }
        return c.json(assessment);
    } catch (err) {
        console.error("[API] Failed to fetch assessment:", err);
        return c.json({ error: "Failed to fetch assessment" }, 500);
    }
});

// Create assessment plan
app.post("/api/assessment/plan", async (c) => {
    const body = await c.req.json<AssessmentObjective>();
    const sessionId = c.req.header("x-session-id") || randomUUID();

    try {
        const plan = await Planner.createPlan(sessionId, body);

        // Persist Plan to Database
        const assessment = await prisma.assessment.create({
            data: {
                id: plan.id,
                target: plan.objective.target,
                name: plan.objective.name || `Scan: ${plan.objective.target}`,
                type: plan.objective.type,
                status: "PENDING",
                organizationId: "default-org", // TODO: Multi-tenancy
                plan: plan as any,
            }
        });

        // Log entry to Feed
        await publishToFeed(assessment.id, {
            type: "SCAN",
            title: "Assessment Plan Created",
            description: `Agentic plan ready for ${assessment.target}. Risk level: ${plan.riskLevel}.`,
            department: "Strategic Planning",
            impact: "LOW"
        });

        return c.json({
            planId: assessment.id,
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
            status: assessment.status,
        });
    } catch (error) {
        console.error("Plan creation error:", error);
        return c.json({ error: String(error) }, 500);
    }
});

// Execute assessment with SSE streaming
app.get("/api/assessment/execute/:planId", async (c) => {
    const planId = c.req.param("planId");
    const scanIntensity = c.req.query("intensity") as "stealth" | "balanced" | "aggressive" | "extreme" | undefined;

    // Retrieve Plan from Database
    const assessment = await prisma.assessment.findUnique({
        where: { id: planId },
        include: { organization: true, findings: true }
    });

    if (!assessment) {
        return c.json({ error: "Assessment not found" }, 404);
    }

    const plan = assessment.plan as unknown as ExecutionPlan;

    const sessionId = c.req.header("x-session-id") || randomUUID();

    return streamSSE(c, async (stream) => {
        const sendEvent = (event: string, data: unknown) => {
            stream.writeSSE({ event, data: JSON.stringify(data) });
        };

        const unsubscribers: (() => void)[] = [];

        // Register client for approval responses (using planId as canonical identifier)
        const client: SSEClient = { sessionId: planId, send: sendEvent };
        if (!activeClients.has(planId)) {
            activeClients.set(planId, []);
        }
        activeClients.get(planId)!.push(client);

        // 1. Subscribe to session events by assessmentId (Redis or Local fallback)
        const unsubSession = safeSubscribe(`session-events:${planId}`, (message) => {
            const msg = JSON.parse(message);
            const topicToEvent: Record<string, string> = {
                [Events.PLAN_PHASE_START]: "phase:started",
                [Events.PLAN_PHASE_COMPLETE]: "phase:completed",
                [Events.AGENT_TOOL_CALL]: "task:started",
                [Events.AGENT_TOOL_RESULT]: "task:completed",
                [Events.FINDING_DISCOVERED]: "finding:discovered",
                [Events.HEARTBEAT]: "heartbeat",
                [Events.SUBPROBLEM_STARTED]: "subproblem:started",
                [Events.SUBPROBLEM_COMPLETED]: "subproblem:completed",
                [Events.PROCESSING_UPDATE]: "processing:update",
                [Events.AGENT_COMPLETE]: "assessment:completed",
                [Events.AGENT_ERROR]: "error",
                [Events.APPROVAL_REQUIRED]: "approval:required"
            };

            const eventName = topicToEvent[msg.topic];
            if (eventName) {
                const eventData = msg.topic === Events.FINDING_DISCOVERED ? msg.data.finding : msg.data;
                sendEvent(eventName, eventData);
            }
        });
        unsubscribers.push(unsubSession);

        // 2. Subscribe to Global Security Feed and Live Console
        const unsubFeed = safeSubscribe("security-feed", (message) => {
            const feedItem = JSON.parse(message);
            sendEvent("feed:item", feedItem);
        });
        unsubscribers.push(unsubFeed);

        const unsubConsole = safeSubscribe("live-console", (message) => {
            const log = JSON.parse(message);
            // Filter by assessmentId (planId) instead of sessionId
            if (log.assessmentId === planId || log.sessionId === planId) {
                sendEvent("live:console", {
                    type: log.type,
                    text: log.content,
                    timestamp: log.timestamp
                });
            }
        });
        unsubscribers.push(unsubConsole);

        // 3. Keep connection alive with heartbeat acknowledgment
        sendEvent("init:ack", {
            message: assessment.status === "COMPLETED"
                ? "Loading Historical Results"
                : "Enqueued for Background Execution",
            planId,
            sessionId,
            timestamp: new Date().toISOString()
        });

        // 4. Handle based on assessment status
        try {
            if (assessment.status === "COMPLETED") {
                console.log(`[API] 📂 Playing back historical findings for: ${planId}`);

                // Stream historical findings
                for (const finding of assessment.findings) {
                    sendEvent("finding:discovered", finding);
                    await new Promise(r => setTimeout(r, 100)); // Slight delay for UI smoothness
                }

                // Finalize session
                sendEvent("assessment:completed", {
                    sessionId,
                    planId,
                    findingsCount: assessment.findings.length,
                    isPlayback: true
                });

                // Close stream immediately for playback - no need to wait for live events
                await stream.close();
                return; // Exit callback
            }

            if (assessment.status === "IN_PROGRESS" || assessment.status === "PAUSED") {
                // Already running - just attach to SSE stream, don't re-enqueue
                console.log(`[API] 🔗 Attaching to existing execution for: ${planId} (Status: ${assessment.status})`);
                sendEvent("processing:update", {
                    assessmentId: planId,
                    status: assessment.status,
                    message: `Attached to ${assessment.status.toLowerCase()} assessment`
                });
                // Stream any existing findings
                for (const finding of assessment.findings) {
                    sendEvent("finding:discovered", finding);
                }
                // Don't return - stay connected to receive new events
            } else if (assessment.status === "STOPPED" || assessment.status === "FAILED") {
                // Stopped or failed - allow restart
                console.log(`[API] 🔄 Restarting ${assessment.status} assessment: ${planId}`);
                await prisma.assessment.update({
                    where: { id: planId },
                    data: { status: "PENDING" }
                });
                await enqueueAssessment({
                    sessionId: planId, // Use planId as sessionId for consistent event routing
                    plan,
                    target: assessment.target,
                    interactive: true,
                    autoApproveRisk: "medium",
                    timeout: 300000,
                });
                console.log(`[API] ✅ Successfully re-enqueued assessment: ${planId}`);
            } else {
                // PENDING - start fresh
                console.log(`[API] 🚀 Triggering background execution for assessment: ${planId}`);
                await enqueueAssessment({
                    sessionId: planId, // Use planId as sessionId for consistent event routing
                    plan,
                    target: assessment.target,
                    interactive: true,
                    autoApproveRisk: "medium",
                    timeout: 300000,
                    scanIntensity: scanIntensity || "balanced",
                });
                console.log(`[API] ✅ Successfully enqueued assessment: ${planId}`);
            }
        } catch (queueErr) {
            console.error("[API] ❌ Failed to enqueue assessment:", queueErr);
            sendEvent("error", { message: "Failed to start background execution" });
        }

        try {
            // Wait while stream is open
            while (!stream.closed) {
                await new Promise(r => setTimeout(r, 1000));
            }
        } finally {
            unsubscribers.forEach(unsub => unsub());

            const clients = activeClients.get(planId);
            if (clients) {
                const idx = clients.indexOf(client);
                if (idx > -1) clients.splice(idx, 1);
            }
        }
    });
});

// Submit approval decision

// Schedule recurring assessment
app.post("/api/assessment/schedule", async (c) => {
    const { planId, cron } = await c.req.json<{ planId: string; cron: string }>();

    const assessment = await prisma.assessment.findUnique({
        where: { id: planId }
    });

    if (!assessment) return c.json({ error: "Plan not found" }, 404);

    const plan = assessment.plan as unknown as ExecutionPlan;

    try {
        const job = await scheduleAssessment({
            sessionId: `scheduled-${assessment.id}`,
            plan,
            target: assessment.target,
            interactive: false,
            autoApproveRisk: "medium"
        }, cron);

        return c.json({
            message: "Assessment scheduled successfully",
            jobId: job.id,
            cron
        });
    } catch (err) {
        return c.json({ error: String(err) }, 500);
    }
});

app.post("/api/approval/:id", async (c) => {
    const approvalId = c.req.param("id");
    const { approved } = await c.req.json<{ approved: boolean }>();

    console.log(`📩 Received approval decision for ${approvalId}: ${approved ? "GRANTED" : "DENIED"}`);

    if (approved) {
        const success = Permission.approve(approvalId, "Human Operator");
        if (!success) {
            return c.json({ error: "Approval request not found or expired" }, 404);
        }
    } else {
        const success = Permission.deny(approvalId, "Human Denied");
        if (!success) {
            return c.json({ error: "Approval request not found or expired" }, 404);
        }
    }

    return c.json({ status: "ok", approved });
});

// Get assessment status
app.get("/api/assessment/:id", async (c) => {
    const id = c.req.param("id");
    const assessment = await prisma.assessment.findUnique({
        where: { id },
        include: { findings: true }
    });

    if (!assessment) {
        return c.json({ error: "Assessment not found" }, 404);
    }

    return c.json(assessment);
});

// List assessments
app.get("/api/assessments", async (c) => {
    const assessments = await prisma.assessment.findMany({
        orderBy: { createdAt: 'desc' },
        take: 50
    });
    return c.json(assessments);
});

app.post("/api/assessment/:id/pause", async (c) => {
    const id = c.req.param("id");
    console.log(`⏸️ Pausing assessment: ${id}`);
    await redis.set(`assessment:status:${id}`, "PAUSED");

    // Broadcast pause event
    await redis.publish(`session-events:${id}`, JSON.stringify({
        topic: Events.PROCESSING_UPDATE,
        data: { sessionId: id, status: "PAUSED" },
        timestamp: new Date().toISOString()
    }));

    return c.json({ status: "paused" });
});

app.post("/api/assessment/:id/resume", async (c) => {
    const id = c.req.param("id");
    console.log(`▶️ Resuming assessment: ${id}`);
    await redis.del(`assessment:status:${id}`);

    // Broadcast resume event
    await redis.publish(`session-events:${id}`, JSON.stringify({
        topic: Events.PROCESSING_UPDATE,
        data: { sessionId: id, status: "RESUMING" },
        timestamp: new Date().toISOString()
    }));

    return c.json({ status: "resumed" });
});

// STOP assessment completely
app.post("/api/assessment/:id/stop", async (c) => {
    const id = c.req.param("id");
    console.log(`🛑 Stopping assessment: ${id}`);

    // Set STOPPED status in Redis (executor checks this)
    await redis.set(`assessment:status:${id}`, "STOPPED");

    // Update database status
    try {
        await prisma.assessment.update({
            where: { id },
            data: { status: "STOPPED" }
        });
    } catch (err) {
        console.error("Failed to update assessment status to STOPPED:", err);
    }

    // Broadcast stop event to SSE clients
    await redis.publish(`session-events:${id}`, JSON.stringify({
        topic: Events.PROCESSING_UPDATE,
        data: { sessionId: id, status: "STOPPED", message: "Assessment stopped by operator" },
        timestamp: new Date().toISOString()
    }));

    // Also broadcast completion event to close UI stream gracefully
    await redis.publish(`session-events:${id}`, JSON.stringify({
        topic: Events.AGENT_COMPLETE,
        data: { sessionId: id, status: "STOPPED" },
        timestamp: new Date().toISOString()
    }));

    return c.json({ status: "stopped" });
});

// GET /api/feed - Historical security feed
app.get("/api/feed", async (c) => {
    const items = await prisma.feedItem.findMany({
        orderBy: { createdAt: 'desc' },
        take: 100
    });
    return c.json(items);
});

// GET /api/findings - List all findings across assessments for triage
app.get("/api/findings", async (c) => {
    const findings = await prisma.finding.findMany({
        orderBy: { createdAt: 'desc' },
        include: { assessment: true },
        take: 100
    });
    return c.json(findings);
});

// PATCH /api/finding/:id - Triage finding
app.patch("/api/finding/:id", async (c) => {
    const id = c.req.param("id");
    const { status, triageNote } = await c.req.json<{ status: string, triageNote?: string }>();

    try {
        const finding = await prisma.finding.update({
            where: { id },
            data: {
                status: status as any,
                triageNote
            },
            include: { assessment: true }
        });

        // Notify via feed
        await publishToFeed(finding.assessmentId, {
            type: "REMEDIATION",
            title: `Finding Triaged: ${finding.title}`,
            description: `Status updated to ${status} for ${finding.assessment.target}`,
            department: "Security Ops",
            impact: "LOW",
            metadata: { findingId: finding.id, status }
        });

        return c.json(finding);
    } catch (err) {
        return c.json({ error: String(err) }, 404);
    }
});

// --- CisoAI Intelligence Console Commands ---
app.post("/api/console/command", async (c) => {
    const { command, sessionId } = await c.req.json<{ command: string, sessionId?: string }>();
    const cmdParts = command.trim().split(/\s+/);
    const baseCmd = cmdParts[0].toLowerCase();

    const respond = async (text: string, type: "info" | "err" | "output" = "info") => {
        await safePublish("live-console", JSON.stringify({
            sessionId: sessionId || "global",
            type,
            content: text,
            timestamp: new Date().toISOString()
        }));
    };

    switch (baseCmd) {
        case "help":
            await respond("Available commands:\n  help - Show this message\n  status - System heartbeat & workload\n  list assessments - View recent audits\n  triage <id> <status> - Update finding lifecycle\n  whoami - System identity\n  \n💡 TIP: Switch to 'NEURAL_LINK' mode to use the full power of 'cisoai-cli' in the Ubuntu shell!", "info");
            break;

        case "status":
            const assessments = await prisma.assessment.count().catch(() => 0);
            const findingsTotal = await prisma.finding.count().catch(() => 0);
            await respond(`[TYGR-SECURITY-INTEL-CORE] \n  Status: ${redis.status === "ready" ? "FULL_OPERATIONAL" : "RESILIENT_EPHEMERAL_MODE"}\n  Active Channels: SSE, Local-Bridge\n  Total Audits: ${assessments}\n  Vulnerabilities Tracked: ${findingsTotal}\n  Latency: 2ms (Internal)`, "output");
            break;

        case "list":
            if (cmdParts[1] === "assessments") {
                const list = await prisma.assessment.findMany({ take: 5, orderBy: { createdAt: 'desc' } });
                const table = list.map((a: any) => `${a.id.slice(0, 8)} | ${a.target.padEnd(20)} | ${a.status.padEnd(10)}`).join("\n");
                await respond(`RECENT ASSESSMENTS:\nID       | TARGET               | STATUS\n${"-".repeat(45)}\n${table}`, "output");
            } else {
                await respond("Usage: list assessments", "err");
            }
            break;

        case "triage":
            const fid = cmdParts[1];
            const fstat = cmdParts[2];
            if (!fid || !fstat) {
                await respond("Usage: triage <id> <status>", "err");
                break;
            }
            try {
                // Try complete ID or prefix
                const findingToUpdate = await prisma.finding.findFirst({
                    where: { OR: [{ id: fid }, { id: { startsWith: fid } }] }
                });

                if (!findingToUpdate) throw new Error("Not found");

                await prisma.finding.update({
                    where: { id: findingToUpdate.id },
                    data: { status: fstat.toUpperCase() as any }
                });
                await respond(`SUCCESS: Finding ${findingToUpdate.id.slice(0, 8)} triaged as ${fstat.toUpperCase()}`, "output");
            } catch (e) {
                await respond(`ERROR: Finding not found or invalid status`, "err");
            }
            break;

        case "whoami":
            await respond("I am TYGR Security Intelligence. An autonomous security agent designed for enterprise-grade vulnerability assessment and remediation orchestration.", "info");
            break;

        case "clear":
            // Handled on client, but ack here
            break;

        default:
            await respond(`Command not found: ${baseCmd}. Type 'help' for options.`, "err");
    }

    return c.json({ success: true });
});

// =============================================================================
// Start Server
// =============================================================================

// Get assessment report
app.get("/api/assessment/:id/report", async (c) => {
    const id = c.req.param("id");
    try {
        const html = await Reporter.generateHtmlReport(id);
        return c.html(html);
    } catch (err) {
        return c.json({ error: String(err) }, 404);
    }
});

const PORT = parseInt(process.env.PORT || "3001");

initializeSystems().then(() => {
    try {
        const server = serve({ fetch: app.fetch, port: PORT, hostname: "0.0.0.0" }, () => {
            console.log(`
╔══════════════════════════════════════════════════════════════════╗
║                🛡️  TYGR Security API Server                    ║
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
    GET  /api/assessment/:id/report Get Executive Report

`);
        });

        // Handle process errors
        process.on("unhandledRejection", (reason, promise) => {
            console.error("❌ Unhandled Rejection at:", promise, "reason:", reason);
        });

        process.on("uncaughtException", (err) => {
            if ((err as any).code === "EADDRINUSE") {
                console.error(`
❌ PORT CONFLICT ERROR: Port ${PORT} is already in use.
💡 To fix this, run: npm run cleanup
   Or manually kill the process using netstat and taskkill.
`);
                process.exit(1);
            }
            console.error("❌ Uncaught Exception:", err);
            process.exit(1);
        });

    } catch (err: any) {
        if (err.code === "EADDRINUSE") {
            console.error(`❌ Failed to start: Port ${PORT} is in use.`);
            process.exit(1);
        }
        throw err;
    }
});

export default app;
