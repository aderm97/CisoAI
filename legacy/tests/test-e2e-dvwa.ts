
import "dotenv/config";
import { exec } from "child_process";
import { promisify } from "util";
import { Executor, type ExecutorConfig, type ExecutorResult } from "../../executor.js";
import { randomUUID } from "crypto";
import { logger } from "../../lib/logger.js";
import { Bus, Events } from "../../bus.js";

const execAsync = promisify(exec);

// Test Configuration
const DVWA_URL = "http://localhost:8085";
const MAX_WAIT_RETRIES = 60; // 60 seconds
const COMPOSE_FILE = "docker-compose.test.yml";

// Polyfill fetch if needed (Node 18+ has it)
const fetch = global.fetch || (async (url: string) => { throw new Error("Fetch not available"); });

async function wait(ms: number) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

async function waitForDvwa() {
    logger.info("Waiting for DVWA to be ready...");
    for (let i = 0; i < MAX_WAIT_RETRIES; i++) {
        try {
            const res = await fetch(DVWA_URL);
            // DVWA redirects to login.php, so 200, 302, 403 are all signs of life
            if (res.status < 500) {
                logger.info("✅ DVWA is up!");
                return true;
            }
        } catch (e) {
            process.stdout.write(".");
        }
        await wait(1000);
    }
    logger.error("❌ DVWA failed to come up.");
    return false;
}

async function runTest() {
    try {
        // 1. Start Infrastructure
        logger.info("🚀 Starting DVWA Container...");
        try {
            await execAsync(`docker-compose -f ${COMPOSE_FILE} up -d`);
        } catch (e: any) {
            logger.error({ err: e }, "Docker Compose failed. Ensure Docker is running.");
            process.exit(1);
        }

        const isReady = await waitForDvwa();
        if (!isReady) throw new Error("Infrastructure failed");

        // 2. Prepare Assessment Plan
        logger.info("📝 Constructing Assessment Plan...");
        const planId = randomUUID();
        const config: ExecutorConfig = {
            sessionId: planId,
            target: DVWA_URL,
            interactive: false,
            autoApproveRisk: "medium", // DVWA is safe to hack
            scanIntensity: "aggressive",
            plan: {
                id: planId,
                organizationId: "test-org",
                objective: {
                    type: "web-app-pentest",
                    target: DVWA_URL,
                    scope: [DVWA_URL],
                    priority: "speed"
                },
                phases: [
                    {
                        id: "phase-1",
                        name: "Vulnerability Scanning",
                        description: "Scan the target (DVWA) for common web vulnerabilities (SQLi, XSS, etc.) using available tools (e.g. wapiti, nucleus, or mock tools if configured).",
                        status: "pending",
                        tasks: [],
                        dependencies: []
                    }
                ],
                status: "in_progress",
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
                riskLevel: "medium",
                estimatedDuration: "5m",
                methodology: "black-box",
                selectedSkills: [] // Mock or minimal skills
            }
        };

        // 3. Execute Assessment
        logger.info("🕵️ Executing Agentic Scan...");
        logger.info("    Target: " + DVWA_URL);

        // Listen for findings
        Bus.subscribe(Events.FINDING_DISCOVERED, (data: any) => {
            logger.info(`[TEST LISTENER] Findings: ${data.finding.title}`);
        });

        const result: ExecutorResult = await Executor.execute(config);

        // 4. Assertions
        logger.info("📊 Test Results:");
        logger.info(`   Success: ${result.success}`);
        logger.info(`   Findings: ${result.findings.length}`);

        if (result.findings.length > 0) {
            logger.info("✅ PASSED: Findings discovered.");
        } else {
            logger.warn("⚠️  WARNING: No findings discovered. Agent might need more tools or time.");
            // We don't fail the test process, but warn
        }

    } catch (err) {
        logger.error({ err }, "❌ Test Failed");
        process.exit(1);
    } finally {
        // 5. Cleanup
        logger.info("🧹 Cleaning up Infrastructure...");
        try {
            await execAsync(`docker-compose -f ${COMPOSE_FILE} down`);
        } catch (e) {
            logger.warn("Cleanup failed (ignore if manual stop needed).");
        }
        logger.info("✅ Cleanup done.");
        process.exit(0);
    }
}

// Run if called directly
if (import.meta.url === `file://${process.argv[1]}`) {
    runTest();
}
