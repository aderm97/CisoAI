/**
 * Route Index
 * 
 * Registers all route modules with the main Hono app
 */

import { Hono } from "hono";
import assessments from "./assessments.js";
import findings from "./findings.js";
import assets from "./assets.js";
import workspace from "./workspace.js";
import integrations from "./integrations.js";
import dashboard from "./dashboard.js";
import health from "./health.js";
import rag from "./rag.js";
import events from "./events.js";
import mitre from "./mitre.js";
import revalidation from "./revalidation.js";
import schedule from "./schedule.js";
import auth from "./auth.js";
import uploads from "./uploads.js";
import { rateLimit } from "../middleware/ratelimit.js";

/**
 * Register all route modules with the app
 */
export function registerRoutes(app: Hono): void {
    // Health endpoints (no rate limit for k8s probes)
    app.route("/api", health);

    // Assessments - assessment CRUD, planning, execution
    app.use("/api/assessment/*/execute", rateLimit({ maxRequests: 20, windowSeconds: 60 }));
    app.route("/api", assessments);

    // Findings - finding CRUD, triage, export
    app.use("/api/findings/*", rateLimit({ maxRequests: 100 }));
    app.route("/api/findings", findings);

    // Assets - MedusaX integration
    app.use("/api/assets/*", rateLimit({ maxRequests: 100 }));
    app.route("/api/assets", assets);

    // Workspace - ADMIN workspace management
    app.use("/api/workspace/*", rateLimit({ maxRequests: 50 }));
    app.route("/api/workspace", workspace);

    // Integrations - Jira/ServiceNow
    app.use("/api/integrations/*", rateLimit({ maxRequests: 50 }));
    app.route("/api/integrations", integrations);

    // Dashboard - stats and reports
    app.use("/api/dashboard/*", rateLimit({ maxRequests: 100 }));
    app.route("/api/dashboard", dashboard);

    // RAG - Security knowledge base chatbot
    app.use("/api/rag/*", rateLimit({ maxRequests: 50, windowSeconds: 60 }));
    app.route("/api/rag", rag);

    // Events - Real-time threat feed
    app.use("/api/events/*", rateLimit({ maxRequests: 100, windowSeconds: 60 }));
    app.route("/api/events", events);

    // MITRE ATT&CK - Asset threat modeling and TTP management
    app.use("/api/mitre/*", rateLimit({ maxRequests: 50, windowSeconds: 60 }));
    app.route("/api/mitre", mitre);

    // Revalidation - Triage and closure workflow
    app.use("/api/revalidation/*", rateLimit({ maxRequests: 50 }));
    app.route("/api/revalidation", revalidation);

    // Schedule - Scheduled assessment management
    app.use("/api/schedules/*", rateLimit({ maxRequests: 50 }));
    app.route("/api/schedules", schedule);

    // Uploads - File uploads (Swagger specs, mobile apps, VPN configs)
    app.use("/api/uploads/*", rateLimit({ maxRequests: 20, windowSeconds: 60 }));
    app.route("/api/uploads", uploads);

    // Auth - User authentication (no rate limit on verify, just on login attempts)
    app.use("/api/auth/*", rateLimit({ maxRequests: 10, windowSeconds: 60 }));
    app.route("/api", auth);

}

export {
    assessments,
    findings,
    assets,
    workspace,
    integrations,
    dashboard,
    health,
    rag,
    events,
    mitre,
    revalidation,
};






