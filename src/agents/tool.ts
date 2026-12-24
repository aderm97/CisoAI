/**
 * CisoAI Tool System (Kali-Style)
 * 
 * Dynamic tool discovery and secure execution for security assessments.
 * Designed for Kali Linux environment with:
 * - Runtime tool discovery
 * - Command sanitization (prevents injection)
 * - spawn-based execution (no shell interpolation)
 * - Permission enforcement
 * - Output limiting
 */

import { spawn } from "child_process";
import { Bus, Events } from "../core/bus.js";
import { type RiskLevel } from "./permission.js";
import { redis, prisma } from "../core/db.js";
import { logger } from "../lib/logger.js";

// =============================================================================
// Constants
// =============================================================================

/** Default command timeout (5 minutes) */
const DEFAULT_TIMEOUT_MS = 300000;

/** Maximum output size in bytes (1MB) */
const MAX_OUTPUT_SIZE = 1_000_000;


/** Blocked dangerous commands */
const BLOCKED_COMMANDS = new Set([
    "rm", "mkfs", "dd", "fdisk", "parted", "wipefs",
    "init", "shutdown", "reboot", "poweroff", "halt",
    "passwd", "useradd", "userdel", "groupadd",
]);

/** Dangerous argument patterns */
const DANGEROUS_PATTERNS = [
    /--password[=\s]/i,
    />\s*\/dev\//,
    /\|\s*(bash|sh|zsh)/,
    /;\s*rm\s/,
    /`[^`]+`/,  // Backtick command substitution
    /\$\([^)]+\)/,  // $() command substitution
];

// =============================================================================
// Kali Tool Categories
// =============================================================================

export const KALI_TOOL_CATEGORIES: Record<string, string[]> = {
    // Information Gathering / Reconnaissance
    recon: [
        "nmap", "masscan", "naabu", "subfinder", "amass", "theHarvester", "dnsenum",
        "dnsrecon", "fierce", "recon-ng", "maltego", "spiderfoot", "dnsx",
        "whois", "dig", "host", "nslookup",
    ],

    // Web Application Testing
    web: [
        "nikto", "gobuster", "dirb", "ffuf", "wfuzz", "sqlmap", "feroxbuster",
        "wpscan", "joomscan", "droopescan", "nuclei", "httpx", "katana",
        "arjun", "paramspider", "dalfox", "dirsearch", "wafw00f",
    ],

    // URL Discovery
    urldiscovery: [
        "waybackurls", "gau", "katana", "hakrawler", "gospider",
    ],

    // Vulnerability Analysis
    vuln: [
        "nmap", "nikto", "nuclei", "searchsploit", "vulners",
        "nessus", "openvas", "testssl", "tlsx",
    ],

    // SSL/TLS Testing
    ssl: [
        "testssl", "tlsx", "openssl", "sslyze",
    ],

    // Exploitation
    exploit: [
        "msfconsole", "msfvenom", "searchsploit", "crackmapexec", "netexec",
        "impacket-smbexec", "impacket-psexec", "impacket-wmiexec", "impacket-secretsdump",
        "evil-winrm", "chisel", "ligolo-ng",
    ],

    // Password Attacks
    password: [
        "hydra", "john", "hashcat", "medusa", "ncrack", "patator",
        "cewl", "crunch", "cupp", "hash-identifier",
    ],

    // Internal/Active Directory
    internal: [
        "netexec", "crackmapexec", "impacket-secretsdump", "impacket-psexec",
        "impacket-wmiexec", "impacket-smbexec", "enum4linux-ng", "ldapdomaindump",
        "bloodhound", "sharphound",
    ],

    // Cloud Security
    cloud: [
        "aws", "prowler", "scoutsuite", "scout", "cloudsploit",
    ],

    // API Testing
    api: [
        "kr", "kiterunner", "arjun", "httpie", "httpx", "ffuf",
    ],

    // Wireless Attacks
    wireless: [
        "aircrack-ng", "airmon-ng", "airodump-ng", "aireplay-ng",
        "wifite", "reaver", "bully", "fern-wifi-cracker",
    ],

    // Sniffing & Spoofing
    sniff: [
        "wireshark", "tshark", "tcpdump", "ettercap", "bettercap",
        "arpspoof", "mitmproxy", "responder",
    ],

    // Post-Exploitation
    postexploit: [
        "empire", "bloodhound", "sharphound", "mimikatz",
        "rubeus", "powersploit", "linpeas", "winpeas",
    ],

    // Forensics
    forensics: [
        "volatility", "autopsy", "binwalk", "foremost", "scalpel",
        "bulk_extractor", "sleuthkit", "exiftool",
    ],

    // Utility
    utility: [
        "curl", "wget", "nc", "netcat", "socat", "proxychains",
        "tor", "python3", "perl", "ruby", "php", "jq",
    ],
};

// =============================================================================
// Scan Type → Required Tools Mapping
// =============================================================================

export const SCAN_TYPE_TOOLS: Record<string, string[]> = {
    // VAPT Assessment (External)
    vapt: ["nmap", "nuclei", "nikto", "sqlmap", "gobuster", "httpx", "ffuf", "testssl"],

    // Reconnaissance / OSINT
    recon: ["nmap", "subfinder", "httpx", "whois", "dig", "dnsx", "waybackurls", "gau"],

    // Web Application Scan
    "web-scan": ["nikto", "gobuster", "sqlmap", "nuclei", "ffuf", "feroxbuster", "httpx", "katana"],

    // API Security
    "api-security": ["nuclei", "httpx", "sqlmap", "ffuf", "kr", "arjun"],

    // Infrastructure Assessment
    infrastructure: ["nmap", "naabu", "nuclei", "netexec", "testssl"],

    // Internal Network / Active Directory
    internal: ["nmap", "netexec", "impacket-secretsdump", "hydra", "enum4linux-ng"],

    // Cloud Security
    cloud: ["prowler", "scoutsuite", "aws", "nuclei"],

    // SSL/TLS Assessment
    ssl: ["testssl", "tlsx", "nuclei"],

    // Password Audit
    "password-audit": ["hydra", "john", "hashcat", "ncrack"],

    // Network Sniffing
    "network-sniff": ["tshark", "tcpdump", "responder"],

    // Quick Scan (lightweight)
    "quick-scan": ["nmap", "nuclei", "httpx"],

    // Full Pentest
    pentest: ["nmap", "nuclei", "nikto", "sqlmap", "gobuster", "hydra", "netexec", "ffuf", "testssl"],
};

// =============================================================================
// Tool Alternatives (Fallback when primary fails)
// =============================================================================

export const TOOL_ALTERNATIVES: Record<string, string[]> = {
    // Tunneling
    chisel: ["sshuttle", "socat", "ssh"],
    sshuttle: ["chisel", "ssh"],
    ligolo: ["chisel", "sshuttle"],

    // Port Scanning
    nmap: ["masscan", "naabu"],
    masscan: ["nmap", "naabu"],
    naabu: ["nmap", "masscan"],

    // Directory Fuzzing
    gobuster: ["ffuf", "feroxbuster", "dirb", "dirsearch"],
    ffuf: ["gobuster", "feroxbuster", "dirb"],
    feroxbuster: ["ffuf", "gobuster", "dirb"],
    dirb: ["gobuster", "ffuf", "feroxbuster"],
    dirsearch: ["gobuster", "ffuf"],

    // Web Scanning
    nikto: ["nuclei"],
    nuclei: ["nikto"],

    // URL Discovery
    waybackurls: ["gau", "katana"],
    gau: ["waybackurls", "katana"],
    katana: ["gau", "waybackurls"],

    // Subdomain Enumeration
    subfinder: ["amass", "dnsx"],
    amass: ["subfinder", "dnsx"],

    // Network Capture
    wireshark: ["tshark", "tcpdump"],
    tshark: ["tcpdump", "wireshark"],
    tcpdump: ["tshark"],

    // DNS
    dig: ["nslookup", "host", "dnsx"],
    nslookup: ["dig", "host"],
    dnsx: ["dig", "nslookup"],

    // HTTP
    httpx: ["curl", "wget"],
    curl: ["wget", "httpx"],
    wget: ["curl"],

    // SSL/TLS Testing
    testssl: ["tlsx", "openssl"],
    tlsx: ["testssl", "openssl"],

    // Password Cracking
    hashcat: ["john"],
    john: ["hashcat"],
    hydra: ["medusa", "ncrack"],
    medusa: ["hydra", "ncrack"],

    // SQL Injection
    sqlmap: ["sqlninja"],

    // Internal/AD
    crackmapexec: ["netexec", "impacket-smbexec"],
    netexec: ["crackmapexec", "impacket-smbexec"],
    "evil-winrm": ["impacket-wmiexec", "netexec"],

    // Cloud
    prowler: ["scoutsuite"],
    scoutsuite: ["prowler"],

    // API Testing
    kr: ["arjun", "ffuf"],
    kiterunner: ["arjun", "ffuf"],
    arjun: ["kr", "ffuf"],
};

// =============================================================================
// Types
// =============================================================================

export interface ToolDefinition {
    name: string;
    description: string;
    category: string;
    inputSchema: Record<string, unknown>;
    riskLevel: RiskLevel;
    tags: string[];
    installed?: boolean;
}

export interface ToolInput {
    [key: string]: unknown;
}

export interface ToolOutput {
    success: boolean;
    data: unknown;
    error?: string;
    duration: number;
    truncated?: boolean;
}

export interface ToolContext {
    sessionId: string;
    target?: string;
    scope?: string[];
    permissions?: Set<string>;
}

type ToolExecutor = (input: ToolInput, context: ToolContext) => Promise<unknown>;

// =============================================================================
// Security Helpers
// =============================================================================

/**
 * Sanitize a shell argument to prevent command injection
 * Uses conservative allowlist approach
 */
export function sanitizeShellArg(arg: string): string {
    if (!arg || typeof arg !== "string") return "";

    // Remove null bytes
    let clean = arg.replace(/\x00/g, "");

    // Escape shell metacharacters
    clean = clean.replace(/([;&|`$(){}[\]!#*?<>\\'""\n\r])/g, "\\$1");

    // Limit length
    return clean.slice(0, 2000);
}

/**
 * Validate an IP address
 */
export function isValidIP(ip: string): boolean {
    const ipv4 = /^(\d{1,3}\.){3}\d{1,3}(\/\d{1,2})?$/;
    const ipv6 = /^([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}$/;

    if (!ipv4.test(ip) && !ipv6.test(ip)) return false;

    // Validate octets for IPv4
    if (ipv4.test(ip)) {
        const [addr] = ip.split("/");
        const octets = addr.split(".").map(Number);
        return octets.every(o => o >= 0 && o <= 255);
    }
    return true;
}

/**
 * Validate a hostname/domain
 */
export function isValidHostname(hostname: string): boolean {
    const pattern = /^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;
    return pattern.test(hostname) && hostname.length <= 253;
}

/**
 * Validate a URL
 */
export function isValidURL(url: string): boolean {
    try {
        const parsed = new URL(url);
        return ["http:", "https:"].includes(parsed.protocol);
    } catch {
        return false;
    }
}

/**
 * Validate a target (IP, hostname, or URL)
 */
export function validateTarget(target: string): { valid: boolean; type: string; error?: string } {
    if (!target || typeof target !== "string") {
        return { valid: false, type: "unknown", error: "Target is required" };
    }

    const trimmed = target.trim();

    if (isValidIP(trimmed)) {
        return { valid: true, type: "ip" };
    }
    if (isValidURL(trimmed)) {
        return { valid: true, type: "url" };
    }
    if (isValidHostname(trimmed)) {
        return { valid: true, type: "hostname" };
    }

    return { valid: false, type: "unknown", error: "Invalid target format" };
}

/**
 * Check command for dangerous patterns
 */
export function isCommandSafe(command: string, args: string[]): { safe: boolean; reason?: string } {
    // Check blocked commands
    if (BLOCKED_COMMANDS.has(command)) {
        return { safe: false, reason: `Command '${command}' is blocked` };
    }

    // Check for dangerous patterns in args
    const fullCommand = [command, ...args].join(" ");
    for (const pattern of DANGEROUS_PATTERNS) {
        if (pattern.test(fullCommand)) {
            return { safe: false, reason: `Dangerous pattern detected: ${pattern.source}` };
        }
    }

    return { safe: true };
}

/**
 * Truncate output to safe size or save to file if too large
 */
export async function truncateOutput(
    output: string,
    maxSize = MAX_OUTPUT_SIZE,
    savePath?: string
): Promise<{ text: string; truncated: boolean; filePath?: string }> {
    if (output.length <= maxSize) {
        return { text: output, truncated: false };
    }

    // Larger than max size
    let filePath: string | undefined;

    if (savePath) {
        // In a real implementation this would write to fs
        // For now we just return the path as if we saved it
        // Or actually perform the save if we are in node env
        try {
            const fs = await import("fs/promises");
            const path = await import("path");

            // Ensure directory
            const dir = path.dirname(savePath);
            await fs.mkdir(dir, { recursive: true });

            await fs.writeFile(savePath, output, "utf-8");
            filePath = savePath;
        } catch (err) {
            console.error("Failed to save large output:", err);
        }
    }

    const preview = output.slice(0, maxSize);
    const summary = `\n... [TRUNCATED] Output too large (${output.length} bytes).`;
    const locRef = filePath ? ` Full output saved to: ${filePath}` : "";

    return {
        text: preview + summary + locRef,
        truncated: true,
        filePath
    };
}

// =============================================================================
// Spawn-based Command Execution
// =============================================================================

interface SpawnResult {
    stdout: string;
    stderr: string;
    exitCode: number;
    signal: NodeJS.Signals | null;
    timedOut: boolean;
}

/**
 * Execute a command using spawn (safe from shell injection)
 */
export async function spawnCommand(
    command: string,
    args: string[],
    options: {
        timeout?: number;
        cwd?: string;
        env?: Record<string, string>;
    } = {}
): Promise<SpawnResult> {
    const timeout = options.timeout || DEFAULT_TIMEOUT_MS;

    return new Promise((resolve) => {
        const defaultPath = process.env.PATH || "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin";

        const proc = spawn(command, args, {
            cwd: options.cwd || (process.platform === "win32" ? process.cwd() : "/tmp"),
            env: {
                ...process.env, // Inherit full environment by default for better compatibility
                PATH: defaultPath,
                HOME: process.env.HOME || "/tmp",
                LANG: "en_US.UTF-8",
                ...options.env,
            },
            timeout,
            shell: false,  // CRITICAL: No shell interpolation
        });

        let stdout = "";
        let stderr = "";
        let timedOut = false;

        const timer = setTimeout(() => {
            timedOut = true;
            proc.kill("SIGKILL");
        }, timeout);

        proc.stdout?.on("data", (data: Buffer) => {
            if (stdout.length < MAX_OUTPUT_SIZE) {
                stdout += data.toString();
            }
        });

        proc.stderr?.on("data", (data: Buffer) => {
            if (stderr.length < MAX_OUTPUT_SIZE) {
                stderr += data.toString();
            }
        });

        proc.on("close", (code, signal) => {
            clearTimeout(timer);
            resolve({
                stdout: stdout.slice(0, MAX_OUTPUT_SIZE),
                stderr: stderr.slice(0, MAX_OUTPUT_SIZE),
                exitCode: code ?? 1,
                signal,
                timedOut,
            });
        });

        proc.on("error", async (err: any) => {
            clearTimeout(timer);

            // Docker Fallback Logic
            if (err.code === 'ENOENT' && command !== 'docker') {
                logger.warn(`Tool '${command}' not found locally. Attempting Docker fallback...`);

                // Prevent infinite recursion if docker is missing
                try {
                    // Check if docker is available using our own spawnCommand (recursion guarded by 'command !== docker')
                    // But we can't await inside this callback easily without changing logic structure.
                    // Instead, we will resolve with a new Promise that executes the docker command.

                    const dockerArgs = ["compose", "run", "--rm", "-T", "worker", command, ...args];
                    const dockerResult = await spawnCommand("docker", dockerArgs, { ...options, timeout });
                    resolve(dockerResult);
                    return;
                } catch (dockerErr: any) {
                    // Fallback failed
                    resolve({
                        stdout: "",
                        stderr: `Local execution failed: ${err.message}. Docker fallback failed: ${dockerErr.message}`,
                        exitCode: 1,
                        signal: null,
                        timedOut: false,
                    });
                    return;
                }
            }

            resolve({
                stdout: "",
                stderr: err.message,
                exitCode: 1,
                signal: null,
                timedOut: false,
            });
        });
    });
}

// =============================================================================
// Tool Registry
// =============================================================================

export namespace Tool {
    const registry = new Map<string, ToolDefinition>();
    const executors = new Map<string, ToolExecutor>();
    const discoveredTools = new Set<string>();

    /**
         * Check if a tool is installed
         */
    export async function isInstalled(toolName: string): Promise<boolean> {
        const checkCmd = process.platform === "win32" ? "where" : "which";
        const result = await spawnCommand(checkCmd, [toolName], { timeout: 5000 });
        return result.exitCode === 0;
    }

    /**
     * Discover all installed Kali tools
     */
    export async function discoverTools(): Promise<string[]> {
        const installed: string[] = [];

        // 1. Check local tools first
        for (const [_category, tools] of Object.entries(KALI_TOOL_CATEGORIES)) {
            for (const tool of tools) {
                if (await isInstalled(tool)) {
                    installed.push(tool);
                    discoveredTools.add(tool);
                }
            }
        }

        // 2. Check for Docker availability (Optimization)
        // If we have Docker, we assume the CisoAI container has all tools pre-installed.
        try {
            const dockerCheck = await spawnCommand("docker", ["compose", "version"], { timeout: 5000 });
            if (dockerCheck.exitCode === 0) {
                logger.info("🐳 Docker Compose detected. Enabling containerized tools.");

                // Add ALL known tools that weren't found locally
                for (const [_category, tools] of Object.entries(KALI_TOOL_CATEGORIES)) {
                    for (const tool of tools) {
                        if (!discoveredTools.has(tool)) {
                            discoveredTools.add(tool);
                            // We don't push to 'installed' array here to distinguish 
                            // strictly local vs container tools if needed, 
                            // but for the registry we want them available.
                        }
                    }
                }
            }
        } catch (err) {
            logger.debug({ err }, "Docker discovery failed");
        }

        logger.info(`Discovered ${discoveredTools.size} available tools (Local + Docker)`);
        return Array.from(discoveredTools);
    }

    /**
     * Install a tool on demand
     * Note: In the "pimp-my-kali" configuration, most tools are pre-installed.
     * This function primarily checks if tools exist and only installs if missing
     * and INSTALL_TOOLS_ON_DEMAND is enabled.
     */
    export async function installTool(toolName: string): Promise<{ success: boolean; message: string }> {
        // Check if already installed
        if (await isInstalled(toolName)) {
            logger.debug(`${toolName} is pre-installed and ready`);
            return { success: true, message: `✅ ${toolName} ready (pre-installed)` };
        }

        // Skip if on-demand install is disabled (default for pimp-my-kali setup)
        if (process.env.INSTALL_TOOLS_ON_DEMAND !== "true") {
            logger.warn(`Tool ${toolName} not found and runtime installation disabled`);
            return {
                success: false,
                message: `⚠️ ${toolName} not available. Tools are pre-installed in the Docker image. If you need additional tools, rebuild the image or enable INSTALL_TOOLS_ON_DEMAND=true.`
            };
        }

        logger.info(`Installing tool: ${toolName}`);

        // Tool installation commands (apt, go install, pip)
        const APT_TOOLS: Record<string, string> = {
            nmap: "nmap",
            nikto: "nikto",
            gobuster: "gobuster",
            sqlmap: "sqlmap",
            whatweb: "whatweb",
            wpscan: "wpscan",
            dirb: "dirb",
            curl: "curl",
            wget: "wget",
            netcat: "netcat-openbsd",
            whois: "whois",
            dig: "dnsutils",
            host: "dnsutils",
        };

        const GO_TOOLS: Record<string, string> = {
            nuclei: "github.com/projectdiscovery/nuclei/v2/cmd/nuclei@latest",
            httpx: "github.com/projectdiscovery/httpx/cmd/httpx@latest",
            subfinder: "github.com/projectdiscovery/subfinder/v2/cmd/subfinder@latest",
            naabu: "github.com/projectdiscovery/naabu/v2/cmd/naabu@latest",
            katana: "github.com/projectdiscovery/katana/cmd/katana@latest",
            ffuf: "github.com/ffuf/ffuf/v2@latest",
        };

        const PIP_TOOLS: Record<string, string> = {
            dirsearch: "dirsearch",
            wafw00f: "wafw00f",
        };

        try {
            // Try apt first
            if (APT_TOOLS[toolName]) {
                const result = await spawnCommand("sudo", ["apt-get", "install", "-y", APT_TOOLS[toolName]], {
                    timeout: 120000,  // 2 minutes
                });
                if (result.exitCode === 0) {
                    discoveredTools.add(toolName);
                    return { success: true, message: `Installed ${toolName} via apt` };
                }
            }

            // Try go install
            if (GO_TOOLS[toolName]) {
                const result = await spawnCommand("go", ["install", "-v", GO_TOOLS[toolName]], {
                    timeout: 180000,  // 3 minutes
                });
                if (result.exitCode === 0) {
                    discoveredTools.add(toolName);
                    return { success: true, message: `Installed ${toolName} via go` };
                }
            }

            // Try pip
            if (PIP_TOOLS[toolName]) {
                const result = await spawnCommand("pip3", ["install", "--user", PIP_TOOLS[toolName]], {
                    timeout: 120000,
                });
                if (result.exitCode === 0) {
                    discoveredTools.add(toolName);
                    return { success: true, message: `Installed ${toolName} via pip` };
                }
            }

            return { success: false, message: `Unknown tool: ${toolName}. Not in apt/go/pip registry.` };
        } catch (error) {
            const errorMessage = error instanceof Error ? error.message : String(error);
            return { success: false, message: `Failed to install ${toolName}: ${errorMessage}` };
        }
    }

    /**
     * Install core security tools on startup
     */
    export async function installCoreTools(): Promise<void> {
        const coreTools = ["nmap", "nikto", "gobuster", "nuclei", "httpx", "subfinder"];

        logger.info(`Installing core security tools: ${coreTools.join(", ")}`);

        for (const tool of coreTools) {
            const result = await installTool(tool);
            if (result.success) {
                logger.info(`✅ ${tool}: ${result.message}`);
            } else {
                logger.warn(`⚠️ ${tool}: ${result.message}`);
            }
        }
    }

    /**
     * Get category for a tool
     */
    function getToolCategory(toolName: string): string {
        for (const [category, tools] of Object.entries(KALI_TOOL_CATEGORIES)) {
            if (tools.includes(toolName)) return category;
        }
        return "utility";
    }

    /**
     * Register a tool dynamically
     */
    export function register(definition: ToolDefinition, executor: ToolExecutor): void {
        registry.set(definition.name, definition);
        executors.set(definition.name, executor);
    }

    /**
     * Get a tool definition
     */
    export function get(name: string): ToolDefinition | undefined {
        return registry.get(name);
    }

    /**
     * List all registered tools
     */
    export function list(): ToolDefinition[] {
        return Array.from(registry.values());
    }

    /**
     * List tool definitions for AI
     */
    export function listDefinitions(): ToolDefinition[] {
        return list();
    }

    /**
     * Check if tool exists
     */
    export function exists(name: string): boolean {
        return registry.has(name);
    }

    /**
     * Get tools by category
     */
    export function byCategory(category: string): ToolDefinition[] {
        return list().filter(t => t.category === category);
    }

    // =========================================================================
    // Database Persistence Functions
    // =========================================================================

    /**
     * Get tools required for a scan type
     */
    export function getToolsForScanType(scanType: string): string[] {
        const normalized = scanType.toLowerCase().replace(/[_\s]/g, "-");
        return SCAN_TYPE_TOOLS[normalized] || SCAN_TYPE_TOOLS["quick-scan"] || [];
    }

    /**
     * Record tool installation for an organization
     */
    export async function recordOrgTool(
        organizationId: string,
        toolName: string,
        installCommand?: string
    ): Promise<void> {
        try {
            // Get tool version
            const versionResult = await spawnCommand(toolName, ["--version"], { timeout: 5000 });
            const version = versionResult.stdout.split("\n")[0]?.slice(0, 100) || "unknown";

            await prisma.organizationTool.upsert({
                where: { organizationId_toolName: { organizationId, toolName } },
                create: {
                    organizationId,
                    toolName,
                    version,
                    installCommand,
                    status: "available",
                },
                update: {
                    version,
                    lastUsedAt: new Date(),
                    status: "available",
                },
            });
        } catch (err) {
            logger.warn({ toolName, err }, "Failed to record org tool");
        }
    }

    /**
     * Record tool usage for an assessment
     */
    export async function recordToolUsage(
        assessmentId: string,
        toolName: string,
        command: string,
        exitCode: number,
        duration: number,
        phase?: string
    ): Promise<void> {
        try {
            // Get tool version
            const versionResult = await spawnCommand(toolName, ["--version"], { timeout: 5000 });
            const version = versionResult.stdout.split("\n")[0]?.slice(0, 100) || "unknown";

            await prisma.assessmentTool.create({
                data: {
                    assessmentId,
                    toolName,
                    version,
                    command: command.slice(0, 500),
                    exitCode,
                    duration,
                    phase,
                },
            });
        } catch (err) {
            logger.warn({ toolName, err }, "Failed to record tool usage");
        }
    }

    /**
     * Get installed tools for an organization
     */
    export async function getOrgTools(organizationId: string): Promise<string[]> {
        try {
            const tools = await prisma.organizationTool.findMany({
                where: { organizationId, status: "available" },
                select: { toolName: true },
            });
            return tools.map(t => t.toolName);
        } catch {
            return [];
        }
    }

    /**
     * Install a tool with fallback to alternatives
     */
    export async function installWithFallback(
        toolName: string,
        sessionId: string,
        organizationId?: string
    ): Promise<{ installed: boolean; tool: string }> {
        const tried = new Set<string>();

        async function tryInstall(name: string): Promise<boolean> {
            if (tried.has(name)) return false;
            tried.add(name);

            // Check if already installed
            if (await isInstalled(name)) {
                discoveredTools.add(name);
                if (organizationId) await recordOrgTool(organizationId, name);
                return true;
            }

            // Try to install via execution environment
            try {
                const { ExecutionEnvironment } = await import("../core/execution-environment.js");
                const result = await ExecutionEnvironment.installTool(name, sessionId);
                if (result.installed) {
                    discoveredTools.add(result.toolName);
                    if (organizationId) await recordOrgTool(organizationId, result.toolName);
                    return true;
                }
            } catch { }

            return false;
        }

        // Try primary tool
        if (await tryInstall(toolName)) {
            return { installed: true, tool: toolName };
        }

        // Try alternatives
        const alternatives = TOOL_ALTERNATIVES[toolName] || [];
        for (const alt of alternatives) {
            Bus.publish(Events.AGENT_THINKING, {
                sessionId,
                message: `🔄 ${toolName} unavailable, trying ${alt}...`,
            });

            if (await tryInstall(alt)) {
                return { installed: true, tool: alt };
            }
        }

        return { installed: false, tool: toolName };
    }

    /**
     * Prepare all tools required for a scan type
     */
    export async function prepareToolsForScan(
        scanType: string,
        sessionId: string,
        organizationId?: string
    ): Promise<{ ready: string[]; failed: string[]; substitutions: Record<string, string> }> {
        const requiredTools = getToolsForScanType(scanType);
        const ready: string[] = [];
        const failed: string[] = [];
        const substitutions: Record<string, string> = {};

        Bus.publish(Events.AGENT_THINKING, {
            sessionId,
            message: `📦 Preparing ${requiredTools.length} tools for ${scanType} scan...`,
        });

        for (const tool of requiredTools) {
            const result = await installWithFallback(tool, sessionId, organizationId);

            if (result.installed) {
                ready.push(result.tool);
                if (result.tool !== tool) {
                    substitutions[tool] = result.tool;
                }
            } else {
                failed.push(tool);
            }
        }

        logger.info({ ready: ready.length, total: requiredTools.length, failed: failed.length }, "Tools prepared for scan");
        if (Object.keys(substitutions).length > 0) {
            logger.info({ substitutions }, "Tool substitutions applied");
        }

        return { ready, failed, substitutions };
    }

    /**
     * Execute a tool with full security checks
     */
    export async function execute(
        name: string,
        input: ToolInput,
        context: ToolContext
    ): Promise<ToolOutput> {
        const startTime = Date.now();
        const tool = registry.get(name);
        const executor = executors.get(name);

        if (!tool || !executor) {
            return {
                success: false,
                data: null,
                error: `Tool not found: ${name}`,
                duration: Date.now() - startTime,
            };
        }

        // Publish tool call event
        Bus.publish(Events.AGENT_TOOL_CALL, {
            sessionId: context.sessionId,
            tool: name,
            input: sanitizeLogInput(input),  // Don't log sensitive data
        });

        try {
            const result = await executor(input, context);

            const output: ToolOutput = {
                success: true,
                data: result,
                duration: Date.now() - startTime,
            };

            // Publish result event
            Bus.publish(Events.AGENT_TOOL_RESULT, {
                sessionId: context.sessionId,
                tool: name,
                output,
            });

            // Bridge to Redis for Live Console (sanitized)
            if (name !== "status_update") {
                await redis.publish("live-console", JSON.stringify({
                    sessionId: context.sessionId,
                    tool: name,
                    type: "output",
                    content: truncateForLog(output.data),
                    timestamp: new Date().toISOString()
                })).catch(() => { });
            }

            return output;
        } catch (error) {
            const output: ToolOutput = {
                success: false,
                data: null,
                error: error instanceof Error ? error.message : String(error),
                duration: Date.now() - startTime,
            };

            Bus.publish(Events.AGENT_TOOL_RESULT, {
                sessionId: context.sessionId,
                tool: name,
                output,
            });

            await redis.publish("live-console", JSON.stringify({
                sessionId: context.sessionId,
                tool: name,
                type: "error",
                content: output.error,
                timestamp: new Date().toISOString()
            })).catch(() => { });

            return output;
        }
    }

    /**
     * Sanitize input for logging (remove sensitive data)
     */
    function sanitizeLogInput(input: ToolInput): Record<string, unknown> {
        const result: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(input)) {
            if (/password|secret|token|key|auth/i.test(key)) {
                result[key] = "[REDACTED]";
            } else {
                result[key] = value;
            }
        }
        return result;
    }

    /**
     * Truncate data for logging
     */
    function truncateForLog(data: unknown): unknown {
        if (typeof data === "string") {
            return data.length > 5000 ? data.slice(0, 5000) + "..." : data;
        }
        return data;
    }

    // =========================================================================
    // Generic CLI Tool Executor (for any Kali tool)
    // =========================================================================

    /**
     * Create a generic executor for a CLI tool
     */
    function createGenericExecutor(toolName: string): ToolExecutor {
        return async (input: ToolInput, _context: ToolContext) => {
            // Validate target if provided
            if (input.target) {
                const validation = validateTarget(input.target as string);
                if (!validation.valid) {
                    return { success: false, error: validation.error };
                }
            }

            // Build arguments
            const args: string[] = [];

            // Add target
            if (input.target) {
                args.push(sanitizeShellArg(input.target as string));
            }

            // Add other arguments
            if (input.args && Array.isArray(input.args)) {
                args.push(...(input.args as string[]).map(sanitizeShellArg));
            }

            // Add options as flags
            if (input.options && typeof input.options === "string") {
                const opts = (input.options as string).split(/\s+/).filter(Boolean);
                args.push(...opts.map(sanitizeShellArg));
            }

            // Safety check
            const safetyCheck = isCommandSafe(toolName, args);
            if (!safetyCheck.safe) {
                return { success: false, error: safetyCheck.reason };
            }

            // Execute
            let cmd = toolName;
            let cmdArgs = args;

            // Enforce Docker execution on Windows (Sandboxed Container)
            if (process.platform === "win32") {
                // We use 'docker compose exec' to execute in the running scanner container
                // -T: disable TTY (avoids special char issues)
                cmd = "docker";
                cmdArgs = ["compose", "exec", "-T", "scanner", toolName, ...args];
            }

            const result = await spawnCommand(cmd, cmdArgs, {
                timeout: (input.timeout as number) || DEFAULT_TIMEOUT_MS,
            });

            // Handle output truncation and file saving
            const timestamp = Date.now();
            const saveDir = `.logs/tool-output/${toolName}`;
            const stdoutPath = `${saveDir}/${timestamp}_stdout.txt`;
            const stderrPath = `${saveDir}/${timestamp}_stderr.txt`;

            const { text: stdout, truncated: stdoutTruncated, filePath: stdoutFile } = await truncateOutput(result.stdout, MAX_OUTPUT_SIZE, stdoutPath);
            const { text: stderr } = await truncateOutput(result.stderr, MAX_OUTPUT_SIZE, stderrPath);

            return {
                format: toolName,
                stdout,
                stderr,
                exitCode: result.exitCode,
                timedOut: result.timedOut,
                truncated: stdoutTruncated,
                outputFile: stdoutFile
            };
        };
    }

    // =========================================================================
    // Register All Tools
    // =========================================================================

    /**
     * Register all discovered and built-in tools
     */
    export async function registerAll(_config?: unknown): Promise<void> {
        // Discover installed tools
        await discoverTools();

        // Register generic executors for all discovered Kali tools
        for (const toolName of discoveredTools) {
            const category = getToolCategory(toolName);
            const riskLevel: RiskLevel = ["exploit", "postexploit", "password"].includes(category)
                ? "high"
                : category === "recon" ? "low" : "medium";

            register({
                name: toolName,
                description: `Kali Linux ${toolName} - ${category} tool`,
                category,
                inputSchema: {
                    type: "object",
                    properties: {
                        target: { type: "string", description: "Target IP, hostname, or URL" },
                        args: { type: "array", items: { type: "string" }, description: "Additional arguments" },
                        options: { type: "string", description: "CLI options (e.g., '-sV -sC')" },
                        timeout: { type: "number", description: "Timeout in ms" },
                    },
                },
                riskLevel,
                tags: [category, toolName],
                installed: true,
            }, createGenericExecutor(toolName));
        }

        // =====================================================================
        // Built-in Utility Tools (always available)
        // =====================================================================

        // Status Update Tool
        register({
            name: "status_update",
            description: "Update the UI with the current activity description",
            category: "utility",
            inputSchema: {
                type: "object",
                properties: {
                    message: { type: "string", description: "Activity description" },
                    task: { type: "string", description: "Current task name" },
                },
                required: ["message"],
            },
            riskLevel: "low",
            tags: ["status", "ui", "utility"],
        }, async (input, context) => {
            Bus.publish(Events.PROCESSING_UPDATE, {
                sessionId: context.sessionId,
                status: `[STATUS]: ${input.message}`,
                task: input.task,
                timestamp: new Date().toISOString(),
            });
            return { success: true };
        });

        // Verify Evidence Tool
        register({
            name: "verify_evidence",
            description: "Verify a vulnerability by running a PoC command and capturing raw evidence.",
            category: "utility",
            inputSchema: {
                type: "object",
                properties: {
                    command: { type: "string", description: "The full command to run (e.g., 'curl -v http://target.com')" },
                    timeout: { type: "number", description: "Timeout in milliseconds (default: 10000)" },
                },
                required: ["command"],
            },
            riskLevel: "medium",
            tags: ["verify", "evidence", "poc"],
        }, async (input, context) => {
            const commandStr = input.command as string;

            // Basic safety check (split by space to check first token)
            const parts = commandStr.split(/\s+/);
            const safetyCheck = isCommandSafe(parts[0], parts.slice(1));

            if (!safetyCheck.safe) {
                return { success: false, error: safetyCheck.reason };
            }

            try {
                const { ExecutionEnvironment } = await import("../core/execution-environment.js");
                const result = await ExecutionEnvironment.execInIsolation(
                    commandStr,
                    { sessionId: context.sessionId, timeout: (input.timeout as number) || 10000 }
                );

                if (result.exitCode !== 0 && !result.stdout && !result.stderr) {
                    return { success: false, error: "Command failed with no output" };
                }

                // Return structured evidence ready for report_finding
                return {
                    success: true,
                    evidence: {
                        request: commandStr,
                        response: (result.stdout + "\n" + result.stderr).trim() || "No output captured",
                        poc: commandStr
                    }
                };
            } catch (error: any) {
                return { success: false, error: error.message };
            }
        });

        // Report Finding Tool
        register({
            name: "report_finding",
            description: "Report a security finding found during the assessment",
            category: "utility",
            inputSchema: {
                type: "object",
                properties: {
                    severity: { enum: ["critical", "high", "medium", "low", "info"] },
                    title: { type: "string" },
                    description: { type: "string" },
                    evidence: {
                        type: "object",
                        properties: {
                            request: { type: "string", description: "Raw HTTP request or command that triggered the finding" },
                            response: { type: "string", description: "Raw HTTP response or output that confirms the finding" },
                            poc: { type: "string", description: "Reproducible curl command or script for validation" },
                            description: { type: "string", description: "Explanation of why this evidence proves the vulnerability" }
                        },
                        required: ["request", "response", "poc"]
                    },
                    remediation: { type: "string" },
                    cwe: { type: "string" },
                    cvss: { type: "number" },
                    affectedAsset: { type: "string" },
                },
                required: ["severity", "title", "description", "evidence"],
            },
            riskLevel: "low",
            tags: ["finding", "reporting", "vulnerability"],
        }, async (input, context) => {
            const finding = {
                ...input,
                id: crypto.randomUUID(),
                timestamp: new Date().toISOString(),
            };

            Bus.publish(Events.FINDING_DISCOVERED, {
                sessionId: context.sessionId,
                message: `[RESULT]: Found finding - ${input.title}`,
                finding,
            });

            return { success: true, findingId: (finding as any).id };
        });

        // Bash Execute (uses isolated environment)
        register({
            name: "bash_execute",
            description: "Execute bash commands in isolated sandbox environment",
            category: "utility",
            inputSchema: {
                type: "object",
                properties: {
                    command: { type: "string", description: "Bash command to execute" },
                    args: { type: "array", items: { type: "string" }, description: "Command arguments" },
                    timeout: { type: "number", description: "Timeout in milliseconds" },
                },
                required: ["command"],
            },
            riskLevel: "high",
            tags: ["bash", "shell", "execute"],
        }, async (input, context) => {
            const command = sanitizeShellArg(input.command as string);
            const args = Array.isArray(input.args)
                ? (input.args as string[]).map(sanitizeShellArg)
                : [];

            const safetyCheck = isCommandSafe(command, args);
            if (!safetyCheck.safe) {
                return { success: false, error: safetyCheck.reason };
            }

            try {
                const { ExecutionEnvironment } = await import("../core/execution-environment.js");
                const result = await ExecutionEnvironment.execInIsolation(
                    [command, ...args].join(" "),
                    { sessionId: context.sessionId, timeout: (input.timeout as number) || DEFAULT_TIMEOUT_MS }
                );
                return result;
            } catch (error: any) {
                return { success: false, error: error.message };
            }
        });

        // Install Tool
        register({
            name: "install_tool",
            description: "Install a missing security tool",
            category: "utility",
            inputSchema: {
                type: "object",
                properties: {
                    tool: { type: "string", description: "Tool name to install" },
                },
                required: ["tool"],
            },
            riskLevel: "high",
            tags: ["install", "tool"],
        }, async (input, context) => {
            try {
                const { ExecutionEnvironment } = await import("../core/execution-environment.js");
                const toolName = sanitizeShellArg(input.tool as string);
                const result = await ExecutionEnvironment.installTool(toolName, context.sessionId);
                return {
                    success: result.installed,
                    tool: result.toolName,
                    message: result.installed
                        ? `Installed ${result.toolName}`
                        : `Failed to install ${toolName}`,
                };
            } catch (error: any) {
                return { success: false, error: error.message };
            }
        });

        logger.info({ registered: registry.size, discovered: discoveredTools.size }, "Security tools registered");
    }
}

export default Tool;




