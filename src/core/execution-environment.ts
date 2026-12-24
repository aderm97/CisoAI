/**
 * CisoAI Execution Environment
 * 
 * Provides isolated, secure execution with:
 * - Thinking-based tool detection
 * - Auto-installation of missing tools
 * - Sandboxed bash execution
 * - Security isolation from codebase
 */

import Anthropic from "@anthropic-ai/sdk";
import { exec as execCallback } from "child_process";
import { promisify } from "util";
import * as fs from "fs/promises";
import { Bus, Events } from "./bus.js";
import * as path from "path";

import type { PlanPhase } from "../agents/planner.js";
import type { Skill } from "../agents/skills.js";

const exec = promisify(execCallback);

// =============================================================================
// Constants
// =============================================================================

/** Sandbox base directory */
const SANDBOX_BASE = "/tmp/cisoai-sandbox";

/** Default execution timeout (5 minutes) */
const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000;

/** Tool installation timeout (3 minutes) */
const INSTALL_TIMEOUT_MS = 3 * 60 * 1000;

/** Thinking budget for tool analysis */
const TOOL_ANALYSIS_THINKING_TOKENS = 4000;

// =============================================================================
// Tool Installation Commands
// =============================================================================

export const TOOL_INSTALL_COMMANDS: Record<string, string> = {
    // Network tools (Alpine)
    nmap: "apk add --no-cache nmap",
    masscan: "apk add --no-cache masscan",
    netcat: "apk add --no-cache netcat-openbsd",
    tcpdump: "apk add --no-cache tcpdump",
    wireshark: "apk add --no-cache wireshark",
    tshark: "apk add --no-cache tshark",
    socat: "apk add --no-cache socat",
    sshuttle: "apk add --no-cache sshuttle",
    openssh: "apk add --no-cache openssh-client",

    // Web tools
    curl: "apk add --no-cache curl",
    wget: "apk add --no-cache wget",
    nikto: "apk add --no-cache nikto",

    // Go-based tools (ProjectDiscovery) - unchanged
    nuclei: "go install -v github.com/projectdiscovery/nuclei/v3/cmd/nuclei@latest",
    httpx: "go install -v github.com/projectdiscovery/httpx/cmd/httpx@latest",
    subfinder: "go install -v github.com/projectdiscovery/subfinder/v2/cmd/subfinder@latest",
    dnsx: "go install -v github.com/projectdiscovery/dnsx/cmd/dnsx@latest",
    katana: "go install -v github.com/projectdiscovery/katana/cmd/katana@latest",
    naabu: "go install -v github.com/projectdiscovery/naabu/v2/cmd/naabu@latest",

    // Other security tools
    gobuster: "go install -v github.com/OJ/gobuster/v3@latest",
    ffuf: "go install -v github.com/ffuf/ffuf/v2@latest",
    sqlmap: "apk add --no-cache sqlmap", // Available in Alpine edge/testing usually, or fallback to pip
    hydra: "apk add --no-cache hydra",
    john: "apk add --no-cache john",
    hashcat: "apk add --no-cache hashcat",

    // Python tools
    wfuzz: "pip3 install wfuzz",
    dirb: "apk add --no-cache dirb",

    // Browser/playwright (Use with caution on Alpine)
    // Playwright often requires glibc, Alpine uses musl. Might need separate container or compat layers.
    // Keeping command but noting strict Alpine might fail without gcompat.
    playwright: "apk add --no-cache nodejs npm && npm install -g playwright",

    // Utility
    jq: "apk add --no-cache jq",
    whois: "apk add --no-cache whois",
    dnsutils: "apk add --no-cache bind-tools", // dnsutils is bind-tools in Alpine
    git: "apk add --no-cache git",
    python3: "apk add --no-cache python3 py3-pip",
    make: "apk add --no-cache make gcc g++ musl-dev", // Build essentials
};

// =============================================================================
// Tool Alternatives (Fallback when primary tool fails)
// =============================================================================

/**
 * Maps primary tools to their alternatives.
 * If primary fails to install, try alternatives in order.
 */
export const TOOL_ALTERNATIVES: Record<string, string[]> = {
    // Network capture
    wireshark: ["tshark", "tcpdump"],
    tshark: ["tcpdump"],

    // Port scanning
    nmap: ["masscan", "naabu"],
    masscan: ["nmap", "naabu"],

    // Directory fuzzing
    gobuster: ["ffuf", "dirb", "wfuzz"],
    ffuf: ["gobuster", "dirb", "wfuzz"],
    dirb: ["gobuster", "ffuf"],

    // Web scanning
    nikto: ["nuclei"],

    // DNS
    dnsx: ["dnsutils", "dig"],
    dig: ["dnsx", "dnsutils"],

    // HTTP
    httpx: ["curl", "wget"],
    curl: ["wget", "httpx"],
    wget: ["curl"],

    // Password cracking
    hashcat: ["john"],
    john: ["hashcat"],

    // Browser automation
    playwright: ["puppeteer"],
    puppeteer: ["playwright"],
};

// =============================================================================
// Security Configuration
// =============================================================================

/** Paths blocked from command access - dynamically resolved */
const BLOCKED_PATHS = [
    process.cwd(),             // Application code directory
    path.resolve("/app"),       // Docker app directory
    path.resolve("/root"),      // Root home
    "/.env",                    // Environment files
    "/prisma",                  // Prisma schema
];

/** Command patterns that are blocked */
const BLOCKED_PATTERNS = [
    /rm\s+-rf\s+\//,
    /mkfs/,
    /dd\s+if=/,
    />\s*\/dev\//,
    /chmod\s+777/,
    /wget.*\|\s*sh/,
    /curl.*\|\s*sh/,
    /eval\s*\(/,
    /base64.*\|\s*(bash|sh)/,
];

// =============================================================================
// Types
// =============================================================================

export interface IsolatedExecOptions {
    sessionId: string;
    workDir?: string;
    timeout?: number;
    env?: Record<string, string>;
    allowNetwork?: boolean;
    allowSudo?: boolean;
}

export interface ExecResult {
    success: boolean;
    stdout: string;
    stderr: string;
    exitCode: number;
    duration: number;
}

export interface ToolAnalysis {
    requiredTools: string[];
    missingTools: string[];
    installable: string[];
    recommendations: string[];
}

// =============================================================================
// Execution Environment Namespace
// =============================================================================

export namespace ExecutionEnvironment {
    const anthropic = new Anthropic();

    /**
     * Initialize sandbox for a session
     */
    export async function initSandbox(sessionId: string): Promise<string> {
        const sandboxDir = path.join(SANDBOX_BASE, sessionId);
        await fs.mkdir(sandboxDir, { recursive: true });

        // Create subdirectories
        await fs.mkdir(path.join(sandboxDir, "output"), { recursive: true });
        await fs.mkdir(path.join(sandboxDir, "evidence"), { recursive: true });
        await fs.mkdir(path.join(sandboxDir, "logs"), { recursive: true });

        console.log(`📂 Sandbox initialized: ${sandboxDir}`);
        return sandboxDir;
    }

    /**
     * Cleanup sandbox after session
     */
    export async function cleanupSandbox(sessionId: string): Promise<void> {
        const sandboxDir = path.join(SANDBOX_BASE, sessionId);
        try {
            await fs.rm(sandboxDir, { recursive: true, force: true });
            console.log(`🧹 Sandbox cleaned: ${sandboxDir}`);
        } catch (err) {
            console.warn(`Failed to cleanup sandbox: ${sandboxDir}`);
        }
    }

    /**
     * Analyze required tools using Claude thinking
     */
    export async function analyzeRequiredTools(
        phase: PlanPhase,
        skills: Skill[],
        sessionId: string
    ): Promise<ToolAnalysis> {
        Bus.publish(Events.AGENT_THINKING, {
            sessionId,
            message: "🧠 Analyzing required tools for phase...",
        });

        try {
            const response = await anthropic.messages.create({
                model: "claude-sonnet-4-20250514",
                max_tokens: 2000,
                thinking: { type: "enabled", budget_tokens: TOOL_ANALYSIS_THINKING_TOKENS },
                temperature: 1,
                messages: [{
                    role: "user",
                    content: `Analyze this security assessment phase and determine required CLI tools.

Phase: ${phase.name}
Description: ${phase.description}
Tasks: ${phase.tasks?.map(t => t.name).join(", ") || "N/A"}
Skills: ${skills.map(s => s.id).join(", ")}

Return ONLY valid JSON (no markdown):
{
  "requiredTools": ["tool1", "tool2"],
  "recommendations": ["why tool1 is needed"]
}`
                }]
            } as any);  // Type assertion for thinking feature

            // Extract text response
            const textBlock = response.content.find((b: any) => b.type === "text");
            const text = (textBlock as any)?.text || "{}";

            // Parse JSON
            const parsed = JSON.parse(text);
            const requiredTools: string[] = parsed.requiredTools || [];

            // Check which tools are missing
            const missingTools: string[] = [];
            const installable: string[] = [];

            for (const tool of requiredTools) {
                const exists = await checkToolExists(tool);
                if (!exists) {
                    missingTools.push(tool);
                    if (TOOL_INSTALL_COMMANDS[tool]) {
                        installable.push(tool);
                    }
                }
            }

            return {
                requiredTools,
                missingTools,
                installable,
                recommendations: parsed.recommendations || [],
            };
        } catch (err: any) {
            console.error("Tool analysis failed:", err.message);
            return {
                requiredTools: [],
                missingTools: [],
                installable: [],
                recommendations: ["Tool analysis failed - using default tools"],
            };
        }
    }

    /**
     * Check if a tool exists in PATH
     */
    export async function checkToolExists(tool: string): Promise<boolean> {
        try {
            await exec(`which ${tool}`, { timeout: 5000 });
            return true;
        } catch {
            return false;
        }
    }

    /**
     * Install a missing tool with sudo, with fallback to alternatives
     */
    export async function installTool(
        tool: string,
        sessionId: string,
        triedAlternatives: Set<string> = new Set()
    ): Promise<{ installed: boolean; toolName: string }> {
        // Mark this tool as tried
        triedAlternatives.add(tool);

        const installCmd = TOOL_INSTALL_COMMANDS[tool];
        if (!installCmd) {
            console.warn(`No install command for: ${tool}`);
            // Try alternatives
            return tryAlternatives(tool, sessionId, triedAlternatives);
        }

        Bus.publish(Events.AGENT_THINKING, {
            sessionId,
            message: `📦 Installing tool: ${tool}...`,
        });

        try {
            // Build the command with appropriate prefix
            let cmd = installCmd;
            if (installCmd.startsWith("apk")) {
                cmd = `sudo ${installCmd}`;
            } else if (installCmd.startsWith("pip")) {
                cmd = `sudo ${installCmd} --break-system-packages`; // Alpine 3.19+ Python restriction bypass
            }

            await exec(cmd, { timeout: INSTALL_TIMEOUT_MS });
            console.log(`✅ Installed: ${tool}`);
            return { installed: true, toolName: tool };
        } catch (err: any) {
            console.error(`❌ Failed to install ${tool}:`, err.message);

            // Try alternatives
            Bus.publish(Events.AGENT_THINKING, {
                sessionId,
                message: `⚠️ ${tool} installation failed, trying alternatives...`,
            });

            return tryAlternatives(tool, sessionId, triedAlternatives);
        }
    }

    /**
     * Try alternative tools when primary fails
     */
    async function tryAlternatives(
        failedTool: string,
        sessionId: string,
        triedAlternatives: Set<string>
    ): Promise<{ installed: boolean; toolName: string }> {
        const alternatives = TOOL_ALTERNATIVES[failedTool] || [];

        for (const alt of alternatives) {
            // Skip if already tried
            if (triedAlternatives.has(alt)) continue;

            // Check if already exists
            const exists = await checkToolExists(alt);
            if (exists) {
                console.log(`📎 Using existing alternative: ${alt} (instead of ${failedTool})`);
                Bus.publish(Events.AGENT_THINKING, {
                    sessionId,
                    message: `📎 Using ${alt} as alternative to ${failedTool}`,
                });
                return { installed: true, toolName: alt };
            }

            // Try to install alternative
            console.log(`🔄 Trying alternative: ${alt} for ${failedTool}`);
            const result = await installTool(alt, sessionId, triedAlternatives);
            if (result.installed) {
                return result;
            }
        }

        return { installed: false, toolName: failedTool };
    }

    /**
     * Ensure all required tools are available (with fallback support)
     */
    export async function ensureToolsReady(
        tools: string[],
        sessionId: string
    ): Promise<{
        ready: string[];
        failed: string[];
        substitutions: Record<string, string>;  // original -> alternative
    }> {
        const ready: string[] = [];
        const failed: string[] = [];
        const substitutions: Record<string, string> = {};

        for (const tool of tools) {
            // Check if already exists
            const exists = await checkToolExists(tool);
            if (exists) {
                ready.push(tool);
                continue;
            }

            // Try to install (with fallback logic)
            const result = await installTool(tool, sessionId);

            if (result.installed) {
                ready.push(result.toolName);
                // Track substitution if different tool was installed
                if (result.toolName !== tool) {
                    substitutions[tool] = result.toolName;
                    Bus.publish(Events.AGENT_THINKING, {
                        sessionId,
                        message: `🔄 Substituted ${tool} with ${result.toolName}`,
                    });
                }
            } else {
                failed.push(tool);
            }
        }

        // Log summary
        if (Object.keys(substitutions).length > 0) {
            console.log("📎 Tool substitutions:", substitutions);
        }

        return { ready, failed, substitutions };
    }

    /**
     * Validate command for security
     */
    export function validateCommand(command: string): void {
        // Check blocked paths
        for (const blockedPath of BLOCKED_PATHS) {
            if (command.includes(blockedPath)) {
                throw new Error(`Access to ${blockedPath} is blocked for security`);
            }
        }

        // Check blocked patterns
        for (const pattern of BLOCKED_PATTERNS) {
            if (pattern.test(command)) {
                throw new Error(`Command blocked by security policy: ${pattern.source}`);
            }
        }

        // Prevent directory escape from sandbox
        if (command.includes("..") && !command.includes("--")) {
            // Allow -- arguments but block path traversal
            const parts = command.split(/\s+/);
            for (const part of parts) {
                if (part.includes("..") && !part.startsWith("-")) {
                    throw new Error("Path traversal attempt blocked");
                }
            }
        }
    }

    /**
     * Execute command in isolated environment
     */
    export async function execInIsolation(
        command: string,
        options: IsolatedExecOptions
    ): Promise<ExecResult> {
        const startTime = Date.now();
        const timeout = options.timeout || DEFAULT_TIMEOUT_MS;
        const sandboxDir = options.workDir || path.join(SANDBOX_BASE, options.sessionId);

        // Validate command
        try {
            validateCommand(command);
        } catch (err: any) {
            return {
                success: false,
                stdout: "",
                stderr: err.message,
                exitCode: 1,
                duration: Date.now() - startTime,
            };
        }

        // Ensure sandbox exists
        await fs.mkdir(sandboxDir, { recursive: true });

        // Build sanitized environment
        const env: Record<string, string> = {
            PATH: "/usr/local/go/bin:/usr/local/bin:/usr/bin:/bin:/root/go/bin",
            HOME: sandboxDir,
            TERM: "xterm-256color",
            LANG: "en_US.UTF-8",
            ...options.env,
        };

        // Remove sensitive environment variables
        delete env.ANTHROPIC_API_KEY;
        delete env.DATABASE_URL;
        delete env.REDIS_URL;

        try {
            const { stdout, stderr } = await exec(command, {
                cwd: sandboxDir,
                timeout,
                env,
                maxBuffer: 10 * 1024 * 1024, // 10MB buffer
            });

            return {
                success: true,
                stdout: stdout.slice(0, 100000), // Limit output size
                stderr: stderr.slice(0, 10000),
                exitCode: 0,
                duration: Date.now() - startTime,
            };
        } catch (err: any) {
            return {
                success: false,
                stdout: (err.stdout || "").slice(0, 100000),
                stderr: (err.stderr || err.message || "").slice(0, 10000),
                exitCode: err.code || 1,
                duration: Date.now() - startTime,
            };
        }
    }

    /**
     * Execute bash script in isolation
     */
    export async function execBashScript(
        script: string,
        options: IsolatedExecOptions
    ): Promise<ExecResult> {
        const sandboxDir = options.workDir || path.join(SANDBOX_BASE, options.sessionId);
        const scriptPath = path.join(sandboxDir, `script-${Date.now()}.sh`);

        // Write script to file
        await fs.writeFile(scriptPath, script, { mode: 0o700 });

        try {
            return await execInIsolation(`bash ${scriptPath}`, options);
        } finally {
            // Cleanup script
            await fs.unlink(scriptPath).catch(() => { });
        }
    }

    /**
     * Get sandbox stats
     */
    export async function getSandboxStats(sessionId: string): Promise<{
        exists: boolean;
        size?: number;
        files?: number;
    }> {
        const sandboxDir = path.join(SANDBOX_BASE, sessionId);

        try {
            const stat = await fs.stat(sandboxDir);
            if (!stat.isDirectory()) return { exists: false };

            // Count files
            const files = await fs.readdir(sandboxDir, { recursive: true });

            return {
                exists: true,
                files: files.length,
            };
        } catch {
            return { exists: false };
        }
    }
}

export default ExecutionEnvironment;




