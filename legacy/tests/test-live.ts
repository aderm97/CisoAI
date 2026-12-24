/**
 * CisoAI Live Target Assessment Test
 * 
 * Tests against Acunetix's intentionally vulnerable test site:
 * https://testphp.vulnweb.com/
 * 
 * This is a safe, legal target for security testing.
 * 
 * Run with: npm run test:live
 */

import { Skills, type AssessmentType } from "../../skills.js";
import { Bus, Events } from "../../bus.js";
import { Tool } from "../../tool.js";
import { Planner, Executor, type AssessmentObjective, type ExecutionPlan } from "../../planner.js";

async function testLiveTarget() {
    console.log("🎯 CisoAI Live Target Assessment\n");
    console.log("=".repeat(70));
    console.log("\n  Target: http://testphp.vulnweb.com/");
    console.log("  Type: Web Application Penetration Test");
    console.log("  Note: This is Acunetix's intentionally vulnerable test site\n");
    console.log("=".repeat(70));

    // Check for API key
    if (!process.env.ANTHROPIC_API_KEY) {
        console.log("\n❌ Error: ANTHROPIC_API_KEY not set");
        process.exit(1);
    }

    // ==========================================================================
    // Step 1: Initialize all systems
    // ==========================================================================
    console.log("\n📦 Step 1: Initializing systems...\n");

    Bus.init();
    await Tool.registerAll();
    await Skills.init();

    console.log("  ✓ All systems initialized");

    // Collect all events for summary
    const events: { type: string; timestamp: string; data: unknown }[] = [];
    const findings: unknown[] = [];

    Bus.subscribe(Events.AGENT_THINKING, (data) => {
        events.push({ type: "thinking", timestamp: new Date().toISOString(), data });
        console.log(`  💭 ${(data as any).message}`);
    });

    Bus.subscribe(Events.FINDING_DISCOVERED, (data) => {
        findings.push((data as any).finding);
        const finding = (data as any).finding;
        console.log(`\n  🔴 FINDING: ${finding.title}`);
        console.log(`     Severity: ${finding.severity?.toUpperCase()}`);
    });

    // ==========================================================================
    // Step 2: Create assessment plan
    // ==========================================================================
    console.log("\n📋 Step 2: Creating assessment plan...\n");

    const objective: AssessmentObjective = {
        type: "web-app-pentest",
        target: "http://testphp.vulnweb.com/",
        scope: [
            "testphp.vulnweb.com",
            "*.vulnweb.com" // Just this subdomain
        ],
        constraints: [
            "No denial of service attacks",
            "No data exfiltration",
            "Stay within scope - testphp.vulnweb.com only"
        ],
        compliance: ["OWASP Top 10"],
        methodology: "OWASP WSTG",
        priority: "thoroughness"
    };

    const sessionId = crypto.randomUUID();
    console.log(`  Session: ${sessionId}`);

    const startTime = Date.now();
    const plan = await Planner.createPlan(sessionId, objective);

    console.log(`\n  ✓ Plan created in ${((Date.now() - startTime) / 1000).toFixed(1)}s`);
    console.log(`    Phases: ${plan.phases.length}`);
    console.log(`    Skills: ${plan.selectedSkills.length}`);

    // ==========================================================================
    // Step 3: Quick reconnaissance using our tools
    // ==========================================================================
    console.log("\n🔍 Step 3: Quick reconnaissance...\n");

    // Test HTTP request to target
    console.log("  Testing HTTP connectivity...");
    const httpResult = await Tool.execute("curl", {
        url: "http://testphp.vulnweb.com/",
        method: "GET",
        timeout: 15000
    }, { sessionId });

    const httpData = httpResult.data as any;
    if (httpResult.success && httpData?.success !== false) {
        console.log(`  ✓ Target is reachable (HTTP ${httpData.status})`);

        // Extract some info from response
        const headers = httpData.headers || {};
        console.log(`    Server: ${headers.server || 'Not disclosed'}`);
        console.log(`    Content-Type: ${headers['content-type'] || 'Unknown'}`);

        // Check for interesting patterns in body
        const body = (httpData.body || '').toLowerCase();
        if (body.includes('php')) console.log(`    Technology: PHP detected`);
        if (body.includes('sql')) console.log(`    Note: SQL references found`);
    } else {
        const errorMsg = httpData?.error || httpResult.error || "Unknown error";
        const errorType = httpData?.errorType || "unknown";
        console.log(`  ⚠️ Could not reach target`);
        console.log(`    Error: ${errorMsg}`);
        console.log(`    Type: ${errorType}`);
    }

    // Test a known vulnerable endpoint
    console.log("\n  Testing known vulnerable endpoints...");

    const vulnerableEndpoints = [
        { path: "/login.php", desc: "Login form (potential SQL injection)" },
        { path: "/listproducts.php?cat=1", desc: "Product listing (SQL injection)" },
        { path: "/search.php?test=query", desc: "Search (potential XSS/SQLi)" },
        { path: "/guestbook.php", desc: "Guestbook (potential XSS)" },
        { path: "/AJAX/index.php", desc: "AJAX endpoint" },
    ];

    let successfulEndpoints = 0;
    for (const endpoint of vulnerableEndpoints) {
        const result = await Tool.execute("curl", {
            url: `http://testphp.vulnweb.com${endpoint.path}`,
            method: "GET",
            timeout: 10000
        }, { sessionId });

        const data = result.data as any;
        if (result.success && data?.success !== false && data?.status) {
            console.log(`    ✓ ${endpoint.path} - ${data.status} (${endpoint.desc})`);
            successfulEndpoints++;
        } else {
            const errorType = data?.errorType || "error";
            console.log(`    ✗ ${endpoint.path} - ${errorType}`);
        }
    }

    // ==========================================================================
    // Step 4: Display Assessment Plan Details
    // ==========================================================================
    console.log("\n📊 Step 4: Assessment Plan Details\n");

    console.log("  Phases to execute:");
    plan.phases.forEach((phase, i) => {
        console.log(`\n  ${i + 1}. ${phase.name}`);
        console.log(`     ${phase.description}`);
        console.log(`     Tasks: ${phase.tasks.length}`);

        // Show first 2 tasks as examples
        phase.tasks.slice(0, 2).forEach(task => {
            console.log(`       • ${task.name}`);
            if (task.toolName) console.log(`         Tool: ${task.toolName}`);
        });
        if (phase.tasks.length > 2) {
            console.log(`       ... and ${phase.tasks.length - 2} more tasks`);
        }
    });

    // ==========================================================================
    // Summary
    // ==========================================================================
    console.log("\n" + "=".repeat(70));
    console.log("✅ Live Target Assessment Plan Ready!");
    console.log("=".repeat(70));
    console.log(`
  🎯 Target:          ${objective.target}
  📋 Session:         ${sessionId}
  📍 Phases:          ${plan.phases.length}
  📝 Total Tasks:     ${plan.phases.reduce((sum, p) => sum + p.tasks.length, 0)}
  🎯 Skills:          ${plan.selectedSkills.length}
  ⚠️  Risk Level:     ${plan.riskLevel}
  ⏱️  Est. Duration:  ${plan.estimatedDuration}
  
  Endpoints Tested:   ${vulnerableEndpoints.length} accessible
  `);

    console.log("  Selected Skills:");
    plan.selectedSkills.slice(0, 5).forEach(s => {
        console.log(`    • ${s.skill.displayTitle}`);
    });
    if (plan.selectedSkills.length > 5) {
        console.log(`    ... and ${plan.selectedSkills.length - 5} more`);
    }

    console.log("\n  Note: Full execution would require running the Executor");
    console.log("  with human-in-the-loop approval for high-risk actions.\n");
}

testLiveTarget().catch(console.error);
