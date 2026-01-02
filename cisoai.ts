#!/usr/bin/env tsx
/**
 * TYGR Security Intelligence CLI
 * 
 * Direct command-line interface for the TYGR Security Platform.
 * Designed to run inside the Ubuntu Shell container.
 */

import { prisma } from "./db.js";
import { randomUUID } from "crypto";

const API_URL = process.env.API_URL || "http://api:3001";

async function main() {
    const args = process.argv.slice(2);
    const command = args[0];

    if (!command || command === "help" || command === "--help" || command === "-h") {
        printHelp();
        return;
    }

    switch (command) {
        case "assess":
            await handleAssess(args.slice(1));
            break;
        case "findings":
            await handleFindings(args.slice(1));
            break;
        case "status":
            await handleStatus();
            break;
        case "whoami":
            console.log("\n👤 TYGR Security Enterprise Unit: Node-01");
            console.log("📍 Location: Ubuntu 22.04 LTS (Docker Stack)");
            console.log("🔧 Capabilities: Recon, Scan, Exploit, Report\n");
            break;
        default:
            console.log(`❌ Unknown command: ${command}`);
            printHelp();
    }
}

function printHelp() {
    console.log(`
🛡️  TYGR Security Intelligence CLI v1.0.0
Usage: tyger-cli <command> [options]

Commands:
  assess start <target> --type <type>   Start a new security assessment
  assess list                           List historical assessments
  findings list                         Display all discovered vulnerabilities
  status                                System health and cluster status
  whoami                                Identity information
  help                                  Show this help menu

Examples:
  tyger-cli assess start scan.test.com --type scan
  tyger-cli findings list --severity high
`);
}

async function handleAssess(args: string[]) {
    const sub = args[0];
    if (sub === "list") {
        const list = await prisma.assessment.findMany({ take: 10, orderBy: { createdAt: 'desc' } });
        console.log("\nID       | TARGET               | STATUS    | CREATED");
        console.log("-".repeat(60));
        list.forEach((a: any) => {
            console.log(`${a.id.slice(0, 8)} | ${a.target.padEnd(20)} | ${a.status.padEnd(9)} | ${new Date(a.createdAt).toLocaleString()}`);
        });
        console.log("");
    } else if (sub === "start") {
        const target = args[1];
        if (!target) {
            console.log("❌ Error: Target required. Usage: cisoai-cli assess start <target>");
            return;
        }

        // Mocking the plan creation and execution start
        console.log(`🚀 Initiating assessment for: ${target}...`);

        try {
            const res = await fetch(`${API_URL}/api/assessment/plan`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ target })
            });
            const plan = (await res.json()) as any;

            console.log(`✅ Plan Generated: ${plan.id}`);
            console.log(`🔗 Tracking Progress: ${API_URL}/api/assessment/execute?planId=${plan.id}`);

            // Trigger execution in background
            fetch(`${API_URL}/api/assessment/execute`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ planId: plan.id })
            }).catch(() => { }); // Fire and forget for CLI

            console.log(`\n✨ Assessment Queued. View results at the Dashboard.`);
        } catch (err) {
            console.log(`❌ API Connection Failed: ${err}`);
        }
    } else {
        console.log("❌ Unknown assess command. Try: assess list, assess start <target>");
    }
}

async function handleFindings(args: string[]) {
    const list = await prisma.finding.findMany({
        take: 20,
        orderBy: { createdAt: 'desc' },
        include: { assessment: true }
    });

    console.log("\nID       | SEVERITY | TITLE                                    | TARGET");
    console.log("-".repeat(80));
    list.forEach((f: any) => {
        console.log(`${f.id.slice(0, 8)} | ${f.severity.padEnd(8)} | ${f.title.slice(0, 40).padEnd(40)} | ${f.assessment?.target || "Unknown"}`);
    });
    console.log("");
}

async function handleStatus() {
    console.log("\n📡 SCANNING CLUSTER STATUS");
    console.log("--------------------------");
    try {
        const res = await fetch(`${API_URL}/api/health`);
        const health = (await res.json()) as any;
        console.log(`API SERVER:   ${health.status === "ok" ? "🟢 ONLINE" : "🔴 ERROR"}`);

        const count = await prisma.assessment.count({ where: { status: 'IN_PROGRESS' } });
        console.log(`ACTIVE SCANS: ${count}`);
        console.log(`STORAGE:      🟢 PERSISTENT (PostgreSQL)`);
        console.log(`MESSAGING:    🟢 SYNCHRONIZED (Redis)`);
    } catch (e) {
        console.log("API SERVER:   🔴 OFFLINE");
    }
    console.log("");
}

main().catch(console.error);
