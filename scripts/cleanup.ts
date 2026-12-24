/**
 * CisoAI Cleanup Script
 * Identifies and kills processes listening on port 3001 (Windows)
 */
import { execSync } from "child_process";

const PORTS = [3000, 3001, 8080];

function cleanup() {
    PORTS.forEach(port => {
        console.log(`🔍 Checking port ${port}...`);

        try {
            // Find PID for port
            const output = execSync(`netstat -ano | findstr :${port}`).toString();
            const lines = output.split('\n').filter(line => line.includes('LISTENING'));

            if (lines.length === 0) {
                console.log(`✅ Port ${port} is already free.`);
                return;
            }

            console.log(`Found ${lines.length} listening process(es) on port ${port}.`);

            const pids = new Set<string>();
            lines.forEach(line => {
                const parts = line.trim().split(/\s+/);
                const pid = parts[parts.length - 1];
                if (pid && pid !== '0') pids.add(pid);
            });

            pids.forEach(pid => {
                try {
                    console.log(`💀 Killing process with PID: ${pid} (Port ${port})...`);
                    execSync(`taskkill /F /PID ${pid}`);
                    console.log(`✅ PID ${pid} terminated.`);
                } catch (err: any) {
                    console.error(`❌ Failed to kill PID ${pid}: ${err.message}`);
                }
            });

            console.log(`🚀 Cleanup complete for port ${port}.`);
        } catch (err: any) {
            if (err.status === 1) {
                console.log(`✅ Port ${port} is free (no processes found).`);
            } else {
                console.error(`❌ Error during cleanup for port ${port}: ${err.message}`);
            }
        }
    });
}

cleanup();
