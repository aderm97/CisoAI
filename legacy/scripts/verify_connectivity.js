const start = Date.now();
const API = "http://localhost:3001/api";

async function main() {
    console.log("1. Health Check");
    try {
        const health = await fetch(`${API}/health`);
        console.log("   Status:", health.status, await health.json());
    } catch (e) {
        console.error("   Health check failed:", e);
        return;
    }

    console.log("\n2. Create Plan");
    let plan;
    try {
        const planRes = await fetch(`${API}/assessment/plan`, {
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
            console.error("Plan failed:", await planRes.text());
            return;
        }

        plan = await planRes.json();
        console.log("   Plan ID:", plan.planId);
    } catch (e) {
        console.error("   Plan creation failed:", e);
        return;
    }

    console.log("\n3. Stream Assessment (SSE)");
    try {
        const sseRes = await fetch(`${API}/assessment/execute/${plan.planId}`, {
            headers: { "Accept": "text/event-stream" }
        });

        if (!sseRes.ok) {
            console.error("SSE failed:", await sseRes.text());
            return;
        }

        console.log("   SSE Connected! Streaming events...");

        const reader = sseRes.body.getReader();
        const decoder = new TextDecoder();
        let eventCount = 0;

        while (true) {
            const { done, value } = await reader.read();
            if (done) break;

            const chunk = decoder.decode(value);
            const lines = chunk.split('\n').filter(l => l.trim());

            for (const line of lines) {
                if (line.startsWith('event:')) {
                    eventCount++;
                    console.log(`   [${Date.now() - start}ms] Event: ${line.replace('event:', '').trim()}`);
                }
                if (line.includes("assessment:completed") || line.includes("error")) {
                    console.log(`   ✅ Assessment finished! (${eventCount} events)`);
                    reader.cancel();
                    return;
                }
            }
        }
    } catch (e) {
        console.error("SSE streaming failed:", e);
    }
}

main().catch(console.error);
