/**
 * CisoAI End-to-End Test with Claude API
 * 
 * Tests the complete assessment flow:
 * 1. Load skills
 * 2. Create assessment plan using Claude
 * 3. Validate plan structure
 * 
 * Prerequisites: ANTHROPIC_API_KEY environment variable must be set
 * 
 * Run with: npm run test:e2e
 */

import { Skills, type AssessmentType } from "../../skills.js";
import { Bus, Events } from "../../bus.js";
import { Tool } from "../../tool.js";
import { Planner, type AssessmentObjective } from "../../planner.js";

async function testEndToEnd() {
    console.log("🚀 CisoAI End-to-End Test with Claude API\n");
    console.log("=".repeat(60));

    // Check for API key (SDK will also try to load from config)
    if (!process.env.ANTHROPIC_API_KEY) {
        console.log("\n⚠️  ANTHROPIC_API_KEY env var not set - SDK will try to load from config");
    } else {
        console.log("\n✓ ANTHROPIC_API_KEY is set");
    }

    // ==========================================================================
    // Step 1: Initialize all systems
    // ==========================================================================
    console.log("\n📦 Step 1: Initializing systems...\n");

    Bus.init();
    await Tool.registerAll();
    await Skills.init();

    console.log("  ✓ Event Bus initialized");
    console.log("  ✓ Tools registered");
    console.log("  ✓ Skills loaded");

    // Set up event listeners to capture what happens
    const events: { type: string; data: unknown }[] = [];
    Bus.subscribe(Events.AGENT_THINKING, (data) => {
        events.push({ type: "thinking", data });
        const msg = (data as any).message;
        console.log(`  💭 ${msg}`);
    });

    // ==========================================================================
    // Step 2: Create assessment plan
    // ==========================================================================
    console.log("\n📋 Step 2: Creating assessment plan with Claude...\n");

    const objective: AssessmentObjective = {
        type: "web-app-pentest",
        target: "https://example-vulnerable-app.com",
        scope: [
            "*.example-vulnerable-app.com",
            "api.example-vulnerable-app.com"
        ],
        constraints: [
            "No denial of service attacks",
            "Testing hours: 9am-5pm UTC"
        ],
        compliance: ["OWASP Top 10", "PCI-DSS"],
        methodology: "PTES",
        priority: "thoroughness"
    };

    console.log("  Assessment Objective:");
    console.log(`    Type: ${objective.type}`);
    console.log(`    Target: ${objective.target}`);
    console.log(`    Scope: ${objective.scope.join(", ")}`);
    console.log(`    Compliance: ${objective.compliance?.join(", ")}`);

    const sessionId = crypto.randomUUID();
    console.log(`    Session ID: ${sessionId}\n`);

    try {
        console.log("  ⏳ Calling Claude API to generate plan...\n");
        const startTime = Date.now();

        const plan = await Planner.createPlan(sessionId, objective);

        const duration = ((Date.now() - startTime) / 1000).toFixed(2);
        console.log(`\n  ✓ Plan created in ${duration}s`);

        // ==========================================================================
        // Step 3: Validate plan structure
        // ==========================================================================
        console.log("\n📊 Step 3: Validating plan structure...\n");

        console.log("  Plan Details:");
        console.log(`    ID: ${plan.id}`);
        console.log(`    Status: ${plan.status}`);
        console.log(`    Risk Level: ${plan.riskLevel}`);
        console.log(`    Estimated Duration: ${plan.estimatedDuration}`);
        console.log(`    Phases: ${plan.phases.length}`);
        console.log(`    Selected Skills: ${plan.selectedSkills.length}`);

        // Validate required fields
        const validations = [
            { name: "Has ID", pass: !!plan.id },
            { name: "Has phases", pass: plan.phases.length > 0 },
            { name: "Has skills", pass: plan.selectedSkills.length > 0 },
            { name: "Has risk level", pass: !!plan.riskLevel },
            { name: "Has timestamps", pass: !!plan.createdAt },
        ];

        console.log("\n  Validations:");
        let allPassed = true;
        for (const v of validations) {
            console.log(`    ${v.pass ? "✓" : "✗"} ${v.name}`);
            if (!v.pass) allPassed = false;
        }

        // Show phases
        console.log("\n  Phases:");
        for (const phase of plan.phases) {
            console.log(`    📍 ${phase.name}`);
            console.log(`       - ${phase.description}`);
            console.log(`       - Tasks: ${phase.tasks.length}`);
            console.log(`       - Status: ${phase.status}`);
        }

        // Show selected skills
        console.log("\n  Selected Skills:");
        for (const s of plan.selectedSkills) {
            console.log(`    🎯 ${s.skill.displayTitle} (score: ${s.score})`);
            console.log(`       Reason: ${s.reason}`);
        }

        // ==========================================================================
        // Summary
        // ==========================================================================
        console.log("\n" + "=".repeat(60));
        console.log("✅ End-to-End Test Complete!");
        console.log("=".repeat(60));
        console.log(`
  📋 Plan ID:         ${plan.id}
  📍 Phases:          ${plan.phases.length}
  🎯 Skills Used:     ${plan.selectedSkills.length}
  ⚠️  Risk Level:     ${plan.riskLevel}
  ⏱️  Duration Est:   ${plan.estimatedDuration}
  💭 Events:          ${events.length}
  ✓  Validations:     ${validations.filter(v => v.pass).length}/${validations.length}
`);

        if (!allPassed) {
            console.log("  ⚠️ Some validations failed - review plan structure");
        }

    } catch (error) {
        console.error("\n❌ Error during plan creation:");
        console.error(error);
        process.exit(1);
    }
}

testEndToEnd().catch(console.error);
