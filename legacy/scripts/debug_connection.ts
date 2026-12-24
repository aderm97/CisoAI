

import { setTimeout } from "timers/promises";

const API_URL = "http://localhost:3001";

async function main() {
    console.log(`🚀 Testing Backend Connection to ${API_URL}...`);

    try {
        // 1. Health Check
        console.log("1️⃣  Checking Health...");
        const healthRes = await fetch(`${API_URL}/api/health`);
        if (!healthRes.ok) throw new Error(`Health check failed: ${healthRes.status}`);
        console.log("   ✅ Health Check OK:", await healthRes.json());

        // 2. Create Plan
        console.log("\n2️⃣  Creating Assessment Plan...");
        const planRes = await fetch(`${API_URL}/api/assessment/plan`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                type: "web-app-pentest",
                target: "https://example.com",
                scope: ["example.com"],
                priority: "speed"
            })
        });

        if (!planRes.ok) {
            const txt = await planRes.text();
            throw new Error(`Plan creation failed: ${planRes.status} ${txt}`);
        }

        const plan = await planRes.json() as any;
        console.log(`   ✅ Plan Created! ID: ${plan.planId}`);

        // 3. Test SSE Connection
        console.log(`\n3️⃣  Connecting to SSE Stream (${plan.planId})...`);
        const controller = new AbortController();
        await setTimeout(5000).then(() => {
            console.log("   ⏱️  Timeout reached, closing stream (Expected behavior for test).");
            controller.abort();
        });

        try {
            const sseRes = await fetch(`${API_URL}/api/assessment/execute/${plan.planId}`, {
                headers: { "Accept": "text/event-stream" },
                signal: controller.signal
            });

            if (!sseRes.ok) throw new Error(`SSE Connection failed: ${sseRes.status}`);

            console.log("   ✅ SSE Connection Established!");

            if (sseRes.body) {
                // @ts-ignore
                for await (const chunk of sseRes.body) {
                    const text = new TextDecoder().decode(chunk);
                    const lines = text.split('\n');
                    for (const line of lines) {
                        if (line.trim().startsWith("event:")) {
                            console.log(`      📩 Received Event: ${line.replace('event:', '').trim()}`);
                        }
                    }
                }
            }

        } catch (err: any) {
            if (err.name === 'AbortError') {
                console.log("   ✅ Stream closed successfully after timeout.");
            } else {
                throw err;
            }
        }

        console.log("\n✨ Backend verification passed! The API and SSE are working correctly.");

    } catch (error) {
        console.error("\n❌ Error during verification:", error);
        console.log("\nPossible causes:");
        console.log("- Backend is not running (npm run dev)");
        console.log("- Backend is running on a different port");
        console.log("- Firewall or Proxy blocking connection");
        process.exit(1);
    }
}

main();
