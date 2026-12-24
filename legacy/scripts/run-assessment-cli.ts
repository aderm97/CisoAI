import { parseArgs } from "util";
import { Skills } from "../../skills.js";
import { Bus, Events } from "../../bus.js";
import { Tool } from "../../tool.js";
import { Planner, type AssessmentObjective } from "../../planner.js";
import { Executor } from "../../executor.js";
import { randomUUID } from "crypto";

async function main() {
    // Parse args
    const { values } = parseArgs({
        options: {
            planId: { type: "string" },
            target: { type: "string" },
            type: { type: "string" },
            sessionId: { type: "string" },
        },
    });

    if (!values.target) {
        console.error("Usage: tsx run-assessment-cli.ts --target <URL> [--type <TYPE>]");
        process.exit(1);
    }

    console.clear();
    console.log("╔══════════════════════════════════════════════════════════════════╗");
    console.log("║                    🛡️  CisoAI LIVE TERMINAL                      ║");
    console.log("╚══════════════════════════════════════════════════════════════════╝");
    console.log(`\n🎯 Target: ${values.target}`);

    // Init Logic
    Bus.init();
    await Tool.registerAll();
    await Skills.init();

    const sessionId = values.sessionId || randomUUID();

    // Check Mock Mode
    if (process.env.MOCK_MODE === "true") {
        console.log("🎭 MOCK MODE ACTIVE");
        console.log("   Simulating heavy security scanning tasks...\n");
        await new Promise(r => setTimeout(r, 1000));

        console.log(">> [NMAP] Starting port scan on " + values.target);
        await new Promise(r => setTimeout(r, 1500));
        console.log("   ✓ Open ports: 80, 443, 8080");

        console.log("\n>> [NIKTO] Web vulnerability scan");
        await new Promise(r => setTimeout(r, 2000));
        console.log("   ! ALERT: Missing X-Frame-Options");
        console.log("   ! ALERT: Outdated Server Header");

        console.log("\n>> [CLAUDE] Analyzing findings...");
        await new Promise(r => setTimeout(r, 1000));
        console.log("   ✓ Analysis complete. Generating report.");

        console.log("\n✅ Assessment Finished Successfully.");
        return;
    }

    // REAL EXECUTION LOGIC
    console.log("\n🚀 STARTING REAL ASSESSMENT");
    console.log("   Using Anthropic API for Planner & Analyzer\n");

    const objective: AssessmentObjective = {
        type: (values.type as any) || "web-app-pentest",
        target: values.target,
        scope: [new URL(values.target).hostname],
        priority: "speed"
    };

    // Listen to bus for terminal output
    Bus.subscribe(Events.AGENT_THINKING, (data: any) => {
        console.log(`\n🤔 Thinking: ${data.message}`);
    });

    Bus.subscribe(Events.AGENT_TOOL_CALL, (data: any) => {
        console.log(`\n🛠️  Tool Call: ${data.toolName}`);
        if (data.args) console.log(`   Args: ${JSON.stringify(data.args)}`);
    });

    Bus.subscribe(Events.AGENT_TOOL_RESULT, (data: any) => {
        console.log(`   ✓ Result: ${data.result?.status || "Success"}`);
    });

    Bus.subscribe(Events.FINDING_DISCOVERED, (data: any) => {
        console.log(`\n🔴 FINDING: ${data.finding?.title}`);
        console.log(`   Severity: ${data.finding?.severity}`);
    });

    try {
        console.log("📋 Creating Plan...");
        const plan = await Planner.createPlan(sessionId, objective);
        console.log(`   ✓ Plan created with ${plan.phases.length} phases.\n`);

        console.log("🚀 Executing Plan...");
        const result = await Executor.execute({
            sessionId,
            plan,
            target: objective.target,
            interactive: false,
            autoApproveRisk: "medium",
            timeout: 300000, // 5 minutes for real scans
        });

        console.log("\n✅ Assessment Complete!");
        console.log(`   Findings: ${result.findings.length}`);
        console.log(`   Duration: ${(result.duration / 1000).toFixed(1)}s`);
    } catch (err) {
        console.error("\n❌ Assessment Failed:", err);
    }
}

main().catch(console.error);
