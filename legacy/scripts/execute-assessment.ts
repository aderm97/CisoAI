/**
 * Execute Assessment Plan
 * 
 * Run the executor against a live target with the generated plan.
 * Requires ANTHROPIC_API_KEY environment variable.
 * 
 * Run with: npm run execute
 */

import { Skills } from "../../skills.js";
import { Bus, Events } from "../../bus.js";
import { Tool } from "../../tool.js";
import { Planner, type AssessmentObjective } from "../../planner.js";
import { Executor } from "../../executor.js";

async function runAssessment() {
    console.log("╔══════════════════════════════════════════════════════════════════╗");
    console.log("║                    🛡️  CisoAI ASSESSMENT                         ║");
    console.log("║           Automated Security Testing with Human Oversight        ║");
    console.log("╚══════════════════════════════════════════════════════════════════╝\n");

    // Check for API key
    if (!process.env.ANTHROPIC_API_KEY) {
        console.log("❌ Error: ANTHROPIC_API_KEY not set\n");
        process.exit(1);
    }

    // ==========================================================================
    // Step 1: Initialize systems
    // ==========================================================================
    console.log("📦 Initializing systems...\n");

    Bus.init();
    await Tool.registerAll();
    await Skills.init();

    // Setup event listeners
    Bus.subscribe(Events.FINDING_DISCOVERED, (data: any) => {
        console.log(`\n🔴 FINDING DISCOVERED: ${data.finding?.title}`);
    });

    // ==========================================================================
    // Step 2: Create assessment plan
    // ==========================================================================
    console.log("📋 Creating assessment plan...\n");

    const objective: AssessmentObjective = {
        type: "web-app-pentest",
        target: "http://testphp.vulnweb.com/",
        scope: [
            "testphp.vulnweb.com",
            "*.vulnweb.com"
        ],
        constraints: [
            "No denial of service attacks",
            "No data exfiltration",
            "Stay within scope"
        ],
        compliance: ["OWASP Top 10"],
        methodology: "OWASP WSTG",
        priority: "thoroughness"
    };

    console.log(`  Target: ${objective.target}`);
    console.log(`  Type: ${objective.type}`);
    console.log(`  Scope: ${objective.scope.join(", ")}\n`);

    const sessionId = crypto.randomUUID();

    console.log("  ⏳ Generating plan with Claude...\n");
    const plan = await Planner.createPlan(sessionId, objective);

    console.log(`  ✓ Plan created: ${plan.phases.length} phases, ${plan.phases.reduce((s, p) => s + p.tasks.length, 0)} tasks\n`);

    // ==========================================================================
    // Step 3: Execute the plan
    // ==========================================================================
    console.log("🚀 Starting execution...\n");
    console.log("  ⚠️ You will be prompted for approval on medium/high risk actions.\n");

    const result = await Executor.execute({
        sessionId,
        plan,
        target: objective.target,
        interactive: false,
        autoApproveRisk: "medium", // Auto-approve low and medium risk for testing
        timeout: 60000,
    });

    // ==========================================================================
    // Step 4: Save results
    // ==========================================================================
    if (result.findings.length > 0) {
        const { writeFileSync } = await import("fs");
        const reportPath = `./assessment-report-${sessionId.slice(0, 8)}.json`;
        writeFileSync(reportPath, JSON.stringify({
            sessionId,
            target: objective.target,
            timestamp: new Date().toISOString(),
            summary: {
                duration: result.duration,
                phasesCompleted: result.phasesCompleted,
                tasksCompleted: result.tasksCompleted,
                tasksSkipped: result.tasksSkipped,
            },
            findings: result.findings,
            errors: result.errors,
        }, null, 2));
        console.log(`\n📄 Report saved to: ${reportPath}`);
    }

    console.log("\n✅ Assessment complete!\n");
}

runAssessment().catch(console.error);
