import { execSync } from 'child_process';

console.log("\x1b[36m%s\x1b[0m", "🚀 Initializing CisoAI Production System...");

// Helper to detect correct docker command (handles WSL edge cases)
function getDockerCommand(): string {
    try {
        execSync('docker --version', { stdio: 'ignore' });
        return 'docker';
    } catch {
        try {
            execSync('docker.exe --version', { stdio: 'ignore' });
            console.log("\x1b[33m%s\x1b[0m", "⚠️  'docker' not found, falling back to 'docker.exe'...");
            return 'docker.exe';
        } catch {
            throw new Error("Docker not found. Please install Docker Desktop and enable WSL integration.");
        }
    }
}

try {
    const dockerCmd = getDockerCommand();
    const composeCmd = `${dockerCmd} compose`; // Modern compose subcommand

    console.log("\x1b[33m%s\x1b[0m", "🛑 Stopping any running containers...");
    try {
        execSync(`${composeCmd} down`, { stdio: 'inherit' });
    } catch (e) {
        console.warn(`   (No containers required stopping or ${composeCmd} failed)`);
    }

    console.log("\x1b[32m%s\x1b[0m", "🏗️  Building and Starting Production Stack...");
    console.log("   (This forces a fresh build to ensure the latest UI/API code is served)");

    // --build ensures we don't use stale images
    // -d runs in detached mode
    execSync(`${composeCmd} up -d --build`, { stdio: 'inherit' });

    console.log("\x1b[35m%s\x1b[0m", "✅ System Started Successfully!");
    console.log("----------------------------------------");
    console.log("👉 UI:      http://localhost:3000");
    console.log("👉 API:     http://localhost:3001");
    console.log("👉 Worker:  Running in background");
    console.log("----------------------------------------");
    console.log(`Run '${composeCmd} logs -f' to view logs.`);

} catch (error) {
    console.error("\x1b[31m%s\x1b[0m", "❌ Failed to start system:");
    console.error(error);
    process.exit(1);
}
