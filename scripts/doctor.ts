import { execSync } from "child_process";
import net from "net";
import { prisma, redis } from "../src/core/db.js";

async function checkPort(port: number, host: string = "localhost"): Promise<boolean> {
    return new Promise((resolve) => {
        const socket = new net.Socket();
        socket.setTimeout(1000);
        socket.on("connect", () => {
            socket.destroy();
            resolve(true);
        });
        socket.on("timeout", () => {
            socket.destroy();
            resolve(false);
        });
        socket.on("error", () => {
            socket.destroy();
            resolve(false);
        });
        socket.connect(port, host);
    });
}

async function runDoctor() {
    console.log("🩺 TYGR Security Infrastructure Diagnostic Tool");
    console.log("=========================================\n");

    // 1. Check Docker
    console.log("🐳 Checking Docker Daemon...");
    try {
        execSync("docker info", { stdio: "ignore" });
        console.log("   ✅ Docker is running.");
    } catch (err) {
        console.log("   ❌ Docker is NOT running or unreachable.");
        console.log("      Solution: Start Docker Desktop.");
    }

    // 2. Check Ports
    const ports = [
        { name: "PostgreSQL", port: 5432 },
        { name: "Redis", port: 6380 }
    ];

    console.log("\n🔌 Checking Network Ports...");
    for (const p of ports) {
        const open = await checkPort(p.port);
        if (open) {
            console.log(`   ✅ Port ${p.port} (${p.name}) is open.`);
        } else {
            console.log(`   ❌ Port ${p.port} (${p.name}) is CLOSED.`);
        }
    }

    // 3. Check Database
    console.log("\n🐘 Checking Database Connectivity...");
    try {
        await prisma.$queryRaw`SELECT 1`;
        console.log("   ✅ Database connection successful.");
    } catch (err: any) {
        console.log(`   ❌ Database connection failed: ${err.message}`);
    }

    // 4. Check Redis
    console.log("\n🧶 Checking Redis Connectivity...");
    try {
        const ping = await redis.ping();
        console.log(`   ✅ Redis connection successful (${ping}).`);
    } catch (err: any) {
        console.log(`   ❌ Redis connection failed: ${err.message}`);
    }

    console.log("\n=========================================");
    console.log("🏁 Diagnostic Complete.");

    // Force exit because redis/prisma might have active handles
    process.exit(0);
}

runDoctor().catch(err => {
    console.error("FATAL Doctor Error:", err);
    process.exit(1);
});
