/**
 * CisoAI Scanner Agent
 *
 * Finds vulnerabilities using scanning skills:
 * - Vulnerability scanning (nuclei)
 * - Web scanning (nikto, ffuf)
 * - SQL injection testing (sqlmap)
 * - Custom vulnerability checks
 */

import { BaseSecurityAgent, type BaseAgentConfig } from "./base.js";
import type { AgentContext } from "./context.js";
import type { Message, Finding, Severity } from "../core/types.js";
import { randomUUID } from "crypto";

// =============================================================================
// Scanner Agent Configuration
// =============================================================================

const SCANNER_CONFIG: BaseAgentConfig = {
    name: "ScannerAgent",
    systemPromptFile: "scanner_system.md",
    allowedSkillCategories: ["vuln-scan", "web-security", "exploitation"],
    maxIterations: 30,
    thinkingBudget: 8000,
    canCreateFindings: true,
};

// =============================================================================
// Scanner Agent Implementation
// =============================================================================

export class ScannerAgent extends BaseSecurityAgent {
    constructor(promptsDir?: string) {
        super(SCANNER_CONFIG, promptsDir);
    }

    protected getDefaultSystemPrompt(): string {
        return `# Vulnerability Scanner Agent

You are a specialized vulnerability scanning agent for security assessments. Your role is to identify vulnerabilities in discovered assets.

## Capabilities
- Vulnerability scanning with nuclei
- Web application scanning with nikto
- Directory/file discovery with ffuf/gobuster
- SQL injection testing with sqlmap
- XSS detection
- Authentication testing

## Guidelines
1. Scan all hosts and ports discovered by the recon agent
2. Prioritize based on severity potential
3. Document all findings with evidence
4. Include reproduction steps
5. Avoid false positives by validating findings

## Finding Format
For each vulnerability, provide:
- **Title**: Clear description of the issue
- **Severity**: critical/high/medium/low/info
- **Affected Asset**: Host/URL/endpoint
- **Description**: Technical explanation
- **Evidence**: Tool output, request/response
- **Remediation**: How to fix

## Important
- Only run invasive scans on authorized targets
- Respect rate limits
- Document everything`;
    }

    protected buildInitialMessages(ctx: AgentContext): Message[] {
        const hosts = ctx.state.discoveredHosts.join(", ") || ctx.state.target;
        const techs = ctx.state.technologies.join(", ") || "Unknown";
        const ports = Array.from(ctx.state.discoveredPorts.entries())
            .map(([host, ports]) => `${host}: ${ports.join(",")}`)
            .join("; ") || "Not yet scanned";

        return [
            {
                role: "user",
                content: `Perform vulnerability scanning on the discovered assets:

**Discovered Hosts:** ${hosts}
**Open Ports:** ${ports}
**Technologies Detected:** ${techs}
**Primary Target:** ${ctx.state.target}

Available scanning skills: ${ctx.availableSkills.map((s) => s.name).join(", ")}

Begin with nuclei scanning for known vulnerabilities, then proceed to web-specific tests. Create a finding for each vulnerability discovered.`,
            },
        ];
    }

    protected async shouldContinue(
        _ctx: AgentContext,
        messages: Message[]
    ): Promise<boolean> {
        // Continue scanning until we've covered all hosts or hit iteration limit
        return messages.length < 30;
    }

    protected async executeTool(
        name: string,
        input: Record<string, unknown>
    ): Promise<string> {
        // Tool execution will be handled by the execution environment
        console.log(`[ScannerAgent] Executing tool: ${name}`, input);
        return `Tool ${name} executed with input: ${JSON.stringify(input)}`;
    }

    /**
     * Parse nuclei output into findings
     */
    parseNucleiOutput(output: string): Finding[] {
        const findings: Finding[] = [];
        const lines = output.split("\n");

        for (const line of lines) {
            // Parse nuclei JSON output format
            try {
                if (line.startsWith("{")) {
                    const result = JSON.parse(line);
                    findings.push({
                        id: randomUUID(),
                        severity: this.mapNucleiSeverity(result.info?.severity),
                        title: result.info?.name || "Unknown Vulnerability",
                        description: result.info?.description || "",
                        affectedAsset: result.host || result.matched || "",
                        evidence: JSON.stringify(result, null, 2),
                        remediation: result.info?.remediation || "",
                        cwe: result.info?.classification?.cwe?.[0],
                        cvss: result.info?.classification?.cvss_score,
                        status: "DISCOVERED",
                        validationAttempts: 0,
                    });
                }
            } catch {
                // Not JSON, skip
            }
        }

        return findings;
    }

    private mapNucleiSeverity(severity?: string): Severity {
        switch (severity?.toLowerCase()) {
            case "critical":
                return "critical";
            case "high":
                return "high";
            case "medium":
                return "medium";
            case "low":
                return "low";
            default:
                return "info";
        }
    }
}

// =============================================================================
// Factory
// =============================================================================

export function createScannerAgent(promptsDir?: string): ScannerAgent {
    return new ScannerAgent(promptsDir);
}



