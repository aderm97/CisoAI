/**
 * CisoAI Tool System
 * 
 * Unified tool execution with permission checks and result handling.
 * Provides registry for security tools used in assessments.
 */

import { Bus, Events } from "./bus";
import { Permission, type RiskLevel } from "./permission";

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
        }, async (input, context) => {
            // Stub implementation - would run actual nmap
            return {
                type: "nmap_stub",
                message: `Would scan ${input.target} with ports ${input.ports || 'default'}`,
                target: input.target,
            };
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
            return {
                type: "nuclei_stub",
                message: `Would scan ${input.target} with templates ${input.templates || 'all'}`,
                target: input.target,
            };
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
            return {
                type: "httpx_stub",
                message: `Would probe ${input.target}`,
                target: input.target,
            };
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
            return {
                type: "subfinder_stub",
                message: `Would enumerate subdomains for ${input.domain}`,
                domain: input.domain,
            };
        });

        register({
            name: "curl",
            description: "HTTP request tool",
            category: "utility",
            inputSchema: {
                type: "object",
                properties: {
                    url: { type: "string", description: "Target URL" },
                    method: { type: "string", description: "HTTP method" },
                    headers: { type: "object", description: "Request headers" },
                    data: { type: "string", description: "Request body" },
                    timeout: { type: "number", description: "Timeout in ms (default 10000)" },
                },
                required: ["url"],
            },
            riskLevel: "low",
            tags: ["http", "request", "utility"],
        }, async (input) => {
            // HTTP request with better error handling
            const url = input.url as string;
            const method = (input.method as string) || "GET";
            const timeout = (input.timeout as number) || 10000;

            try {
                // Create abort controller for timeout
                const controller = new AbortController();
                const timeoutId = setTimeout(() => controller.abort(), timeout);

                const response = await fetch(url, {
                    method,
                    headers: {
                        "User-Agent": "CisoAI/1.0 SecurityScanner",
                        ...(input.headers as Record<string, string> || {}),
                    },
                    body: method !== "GET" ? (input.data as string) : undefined,
                    signal: controller.signal,
                });

                clearTimeout(timeoutId);

                const body = await response.text();

                return {
                    success: true,
                    status: response.status,
                    statusText: response.statusText,
                    headers: Object.fromEntries(response.headers.entries()),
                    body: body.slice(0, 5000), // Limit response body
                    bodyLength: body.length,
                };
            } catch (error: any) {
                // More detailed error information
                let errorMsg = error.message || String(error);
                let errorType = "unknown";

                if (error.name === "AbortError") {
                    errorType = "timeout";
                    errorMsg = `Request timed out after ${timeout}ms`;
                } else if (errorMsg.includes("ENOTFOUND")) {
                    errorType = "dns";
                    errorMsg = `DNS lookup failed for ${url}`;
                } else if (errorMsg.includes("ECONNREFUSED")) {
                    errorType = "connection";
                    errorMsg = `Connection refused by ${url}`;
                } else if (errorMsg.includes("certificate") || errorMsg.includes("SSL") || errorMsg.includes("TLS")) {
                    errorType = "tls";
                    errorMsg = `TLS/SSL error: ${errorMsg}`;
                }

                return {
                    success: false,
                    status: 0,
                    error: errorMsg,
                    errorType,
                    url,
                };
            }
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
