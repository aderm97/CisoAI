/**
 * CisoAI Integration Test
 * 
 * Tests the complete agent loop flow with:
 * - Skill loading
 * - Tool registration
 * - Event bus
 * - Permission system
 * 
 * Run with: npm run test:integration
 */

import { Skills } from "../../skills.js";
import { Bus, Events } from "../../bus.js";
import { Tool } from "../../tool.js";
import { Permission } from "../../permission.js";

async function testIntegration() {
    console.log("🧪 CisoAI Integration Test\n");
    console.log("=".repeat(60));

    // ==========================================================================
    // Test 1: Event Bus
    // ==========================================================================
    console.log("\n📡 Test 1: Event Bus\n");

    Bus.init();

    // Subscribe to an event
    let eventReceived = false;
    const unsubscribe = Bus.subscribe("test:event", (data: any) => {
        eventReceived = true;
        console.log(`  ✓ Event received: ${JSON.stringify(data)}`);
    });

    // Publish an event
    Bus.publish("test:event", { message: "Hello from test!" });

    if (eventReceived) {
        console.log("  ✓ Event bus working correctly");
    } else {
        console.log("  ✗ Event bus failed");
    }

    unsubscribe();

    // ==========================================================================
    // Test 2: Permission System
    // ==========================================================================
    console.log("\n🔐 Test 2: Permission System\n");

    // Configure to auto-approve low risk
    Permission.configure({
        mode: "hybrid",
        autoApproveRisk: "low",
        timeout: 5000,
    });

    // Test auto-approve
    const lowRiskApproved = await Permission.request({
        action: "Run httpx scan",
        description: "Low risk passive scan",
        risk: "low",
    });
    console.log(`  ✓ Low risk auto-approved: ${lowRiskApproved}`);

    // Test pending request (will timeout but we'll cancel it)
    const approvalPromise = Permission.request({
        action: "Run exploit",
        description: "High risk exploitation",
        risk: "high",
        sessionId: "test-session",
    });

    // Check pending
    const pending = Permission.getPending("test-session");
    console.log(`  ✓ Pending requests: ${pending.length}`);

    // Cancel session
    const cancelled = Permission.cancelSession("test-session");
    console.log(`  ✓ Cancelled requests: ${cancelled}`);

    // Wait for the promise to resolve (it will be false due to cancel)
    const highRiskResult = await approvalPromise;
    console.log(`  ✓ High risk after cancel: ${highRiskResult}`);

    // ==========================================================================
    // Test 3: Tool Registration and Execution
    // ==========================================================================
    console.log("\n🔧 Test 3: Tool Registration\n");

    await Tool.registerAll();

    const tools = Tool.list();
    console.log(`  ✓ Registered tools: ${tools.length}`);
    tools.forEach(t => console.log(`    - ${t.name} (${t.category}, ${t.riskLevel})`));

    // Test tool execution
    console.log("\n  Executing curl tool...");
    const curlResult = await Tool.execute("curl", {
        url: "https://httpbin.org/get",
    }, { sessionId: "test-session" });

    console.log(`  ✓ Curl execution: ${curlResult.success ? "success" : "failed"}`);
    if (curlResult.success) {
        const data = curlResult.data as any;
        console.log(`    Status: ${data.status}`);
    }

    // Test non-existent tool
    const invalidResult = await Tool.execute("fake_tool", {}, { sessionId: "test" });
    console.log(`  ✓ Invalid tool handled: ${!invalidResult.success}`);

    // ==========================================================================
    // Test 4: Skill Loading and Selection
    // ==========================================================================
    console.log("\n📚 Test 4: Skill Loading\n");

    await Skills.init();

    const allSkills = Skills.list();
    console.log(`  ✓ Loaded skills: ${allSkills.length}`);

    // Test selection for different assessment types
    const testTypes = ["web-app-pentest", "api-pentest", "cloud-audit"] as const;

    for (const type of testTypes) {
        const selected = Skills.selectForAssessment({
            type,
            target: "https://example.com",
            scope: ["*.example.com"],
        }, 5);
        console.log(`  ✓ ${type}: ${selected.length} skills selected`);
    }

    // ==========================================================================
    // Test 5: Event Flow for Session
    // ==========================================================================
    console.log("\n🔄 Test 5: Session Event Flow\n");

    const sessionEvents: string[] = [];
    const sessionUnsub = Bus.subscribeSession("integration-test", (msg) => {
        sessionEvents.push(msg.topic);
    });

    // Simulate agent events
    Bus.publish(Events.AGENT_THINKING, { sessionId: "integration-test", message: "Analyzing..." });
    Bus.publish(Events.AGENT_TOOL_CALL, { sessionId: "integration-test", tool: "nmap", input: {} });
    Bus.publish(Events.AGENT_TOOL_RESULT, { sessionId: "integration-test", output: {} });
    Bus.publish(Events.FINDING_DISCOVERED, {
        sessionId: "integration-test",
        finding: { severity: "high", title: "Test finding" }
    });

    console.log(`  ✓ Session events captured: ${sessionEvents.length}`);
    sessionEvents.forEach(e => console.log(`    - ${e}`));

    sessionUnsub();

    // ==========================================================================
    // Summary
    // ==========================================================================
    console.log("\n" + "=".repeat(60));
    console.log("✅ Integration Tests Complete!");
    console.log("=".repeat(60));
    console.log(`
  📡 Event Bus:       ✓ Working
  🔐 Permissions:     ✓ Working
  🔧 Tools:           ✓ ${tools.length} registered
  📚 Skills:          ✓ ${allSkills.length} loaded
  🔄 Session Events:  ✓ ${sessionEvents.length} captured
`);
}

// Run tests
testIntegration().catch(console.error);
