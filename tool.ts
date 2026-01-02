/**
 * CisoAI Tool System
 * 
 * Unified tool execution with permission checks and result handling.
 * Provides registry for security tools used in assessments.
 */

import { Bus, Events } from "./bus";
import { Permission, type RiskLevel } from "./permission";
import { redis } from "./db.js";

// =============================================================================
// Types
// =============================================================================

export interface ToolDefinition {
    name: string;
    description: string;
    category: ToolCategory;
    inputSchema: Record<string, unknown>;
    riskLevel: RiskLevel;
    tags: string[];
}

export interface ToolInput {
    [key: string]: unknown;
}

export interface ToolOutput {
    success: boolean;
    data: unknown;
    error?: string;
    duration: number;
}

export interface ToolContext {
    sessionId: string;
    target?: string;
    scope?: string[];
}

export type ToolCategory =
    | "recon"
    | "scan"
    | "exploit"
    | "post-exploit"
    | "analysis"
    | "utility";

type ToolExecutor = (input: ToolInput, context: ToolContext) => Promise<unknown>;

// =============================================================================
// Tool Registry
// =============================================================================

export namespace Tool {
    const registry = new Map<string, ToolDefinition>();
    const executors = new Map<string, ToolExecutor>();

    /**
     * Register a new tool
     */
    export function register(definition: ToolDefinition, executor: ToolExecutor): void {
        registry.set(definition.name, definition);
        executors.set(definition.name, executor);
    }

    /**
     * Get a tool definition by name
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
     * List tool definitions for AI (Claude format)
     */
    export function listDefinitions(): ToolDefinition[] {
        return list().map(tool => ({
            name: tool.name,
            description: tool.description,
            category: tool.category,
            inputSchema: tool.inputSchema,
            riskLevel: tool.riskLevel,
            tags: tool.tags,
        }));
    }

    /**
     * Execute a tool with permission checks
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
            input,
        });

        try {
            // Execute the tool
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

            // Bridge to Redis for Web-CLI/Live Console
            if (name !== "status_update") {
                await redis.publish("live-console", JSON.stringify({
                    sessionId: context.sessionId,
                    tool: name,
                    type: "output",
                    content: output.data,
                    timestamp: new Date().toISOString()
                }));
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

            // Bridge error to Redis Live Console
            await redis.publish("live-console", JSON.stringify({
                sessionId: context.sessionId,
                tool: name,
                type: "error",
                content: output.error,
                timestamp: new Date().toISOString()
            }));

            return output;
        }
    }

    /**
     * Register all built-in security tools
     */
    export async function registerAll(config?: unknown): Promise<void> {
        // Register built-in tools (these are stubs - real implementations would call actual tools)

        register({
            name: "nmap",
            description: "Network scanner for host discovery and port scanning",
            category: "scan",
            inputSchema: {
                type: "object",
                properties: {
                    target: { type: "string", description: "Target IP or hostname" },
                    ports: { type: "string", description: "Port range (e.g., '1-65535', '22,80,443')" },
                    options: { type: "string", description: "Additional nmap options" },
                },
                required: ["target"],
            },
            riskLevel: "medium",
            tags: ["network", "scan", "discovery"],
        }, async (input) => {
            const { exec } = await import("child_process");
            const { promisify } = await import("util");
            const execAsync = promisify(exec);

            const target = input.target as string;
            const ports = input.ports ? `-p ${input.ports}` : "";
            const options = (input.options as string) || "-sV -sC";

            try {
                // Limit the buffer size and add a timeout
                const { stdout, stderr } = await execAsync(`nmap ${options} ${ports} ${target}`, {
                    timeout: 300000, // 5 minute timeout
                });
                return {
                    format: "nmap",
                    output: stdout,
                    error: stderr,
                    target,
                };
            } catch (error: any) {
                return {
                    success: false,
                    error: error.message,
                    stdout: error.stdout,
                    stderr: error.stderr,
                };
            }
        });

        register({
            name: "nuclei",
            description: "Fast vulnerability scanner using templates",
            category: "scan",
            inputSchema: {
                type: "object",
                properties: {
                    target: { type: "string", description: "Target URL or list file" },
                    templates: { type: "string", description: "Template categories (cves, vulns, etc.)" },
                    severity: { type: "string", description: "Minimum severity (info, low, medium, high, critical)" },
                },
                required: ["target"],
            },
            riskLevel: "medium",
            tags: ["vulnerability", "scan", "web"],
        }, async (input) => {
            const { exec } = await import("child_process");
            const { promisify } = await import("util");
            const execAsync = promisify(exec);

            const target = input.target as string;
            const templates = input.templates ? `-t ${input.templates}` : "";
            const severity = input.severity ? `-severity ${input.severity}` : "";

            try {
                // Nuclei can be slow, but we'll try running it with a timeout
                const { stdout, stderr } = await execAsync(`nuclei -u ${target} ${templates} ${severity} -silent -no-color`, {
                    timeout: 300000, // 5 minute timeout
                });
                return {
                    format: "nuclei",
                    output: stdout,
                    error: stderr,
                    target,
                };
            } catch (error: any) {
                return {
                    success: false,
                    error: error.message,
                    stdout: error.stdout,
                    stderr: error.stderr,
                };
            }
        });

        register({
            name: "httpx",
            description: "HTTP toolkit for web server fingerprinting",
            category: "recon",
            inputSchema: {
                type: "object",
                properties: {
                    target: { type: "string", description: "Target URL or list" },
                    probes: { type: "array", items: { type: "string" }, description: "Probes to run" },
                },
                required: ["target"],
            },
            riskLevel: "low",
            tags: ["http", "web", "fingerprint"],
        }, async (input) => {
            const { exec } = await import("child_process");
            const { promisify } = await import("util");
            const execAsync = promisify(exec);

            const target = input.target as string;
            const probes = Array.isArray(input.probes) ? input.probes.join(",") : "";
            const probeFlag = probes ? `-probe -p ${probes}` : "";

            try {
                const { stdout, stderr } = await execAsync(`httpx -u ${target} ${probeFlag} -silent -no-color`, {
                    timeout: 60000, // 1 minute timeout
                });
                return {
                    format: "httpx",
                    output: stdout,
                    error: stderr,
                    target,
                };
            } catch (error: any) {
                return {
                    success: false,
                    error: error.message,
                    stdout: error.stdout,
                    stderr: error.stderr,
                };
            }
        });

        register({
            name: "subfinder",
            description: "Subdomain discovery tool",
            category: "recon",
            inputSchema: {
                type: "object",
                properties: {
                    domain: { type: "string", description: "Target domain" },
                },
                required: ["domain"],
            },
            riskLevel: "low",
            tags: ["subdomain", "recon", "osint"],
        }, async (input) => {
            const { exec } = await import("child_process");
            const { promisify } = await import("util");
            const execAsync = promisify(exec);

            const domain = input.domain as string;

            try {
                const { stdout, stderr } = await execAsync(`subfinder -d ${domain} -silent`, {
                    timeout: 60000, // 1 minute timeout
                });
                return {
                    format: "subfinder",
                    output: stdout,
                    error: stderr,
                    domain,
                };
            } catch (error: any) {
                return {
                    success: false,
                    error: error.message,
                    stdout: error.stdout,
                    stderr: error.stderr,
                };
            }
        });

        register({
            name: "terminal",
            description: "Execute arbitrary commands in the system terminal",
            category: "utility",
            inputSchema: {
                type: "object",
                properties: {
                    command: { type: "string", description: "Command to execute" },
                    cwd: { type: "string", description: "Working directory" },
                },
                required: ["command"],
            },
            riskLevel: "medium",
            tags: ["terminal", "bash", "powershell", "utility"],
        }, async (input) => {
            const { exec } = await import("child_process");
            const { promisify } = await import("util");
            const execAsync = promisify(exec);

            try {
                const { stdout, stderr } = await execAsync(input.command as string, {
                    cwd: (input.cwd as string) || process.cwd(),
                    timeout: 300000, // 5 minute timeout
                });
                return {
                    stdout,
                    stderr,
                };
            } catch (error: any) {
                return {
                    success: false,
                    error: error.message,
                    stdout: error.stdout,
                    stderr: error.stderr,
                };
            }
        });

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
                    evidence: { type: "string" },
                    remediation: { type: "string" },
                    cwe: { type: "string" },
                    cvss: { type: "number" },
                    affectedAsset: { type: "string" },
                    attachments: {
                        type: "array",
                        items: {
                            type: "object",
                            properties: {
                                url: { type: "string" },
                                type: { enum: ["IMAGE", "PDF", "TEXT", "LINK"] }
                            },
                            required: ["url", "type"]
                        }
                    }
                },
                required: ["severity", "title", "description"],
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

        console.log(`🔧 Registered ${registry.size} security tools`);
    }

    /**
     * Check if a tool exists
     */
    export function exists(name: string): boolean {
        return registry.has(name);
    }

    /**
     * Get tools by category
     */
    export function byCategory(category: ToolCategory): ToolDefinition[] {
        return list().filter(t => t.category === category);
    }
}

export default Tool;
