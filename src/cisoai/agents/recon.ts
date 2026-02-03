/**
 * CisoAI Recon Agent
 *
 * Discovers attack surface using reconnaissance skills:
 * - Port scanning (nmap, masscan)
 * - Subdomain enumeration (subfinder, amass)
 * - HTTP probing (httpx)
 * - DNS enumeration (dnsx)
 */

import { BaseSecurityAgent, type BaseAgentConfig } from "./base.js";
import type { AgentContext } from "./context.js";
import type { Message } from "../core/types.js";

// =============================================================================
// Recon Agent Configuration
// =============================================================================

const RECON_CONFIG: BaseAgentConfig = {
    name: "ReconAgent",
    systemPromptFile: "recon_system.md",
    allowedSkillCategories: ["recon", "network", "enumeration"],
    maxIterations: 20,
    thinkingBudget: 4000,
    canCreateFindings: false, // Recon doesn't create findings directly
};

// =============================================================================
// Recon Agent Implementation
// =============================================================================

export class ReconAgent extends BaseSecurityAgent {
    constructor(promptsDir?: string) {
        super(RECON_CONFIG, promptsDir);
    }

    protected getDefaultSystemPrompt(): string {
        return `# Reconnaissance Agent

You are a specialized reconnaissance agent for security assessments. Your role is to discover the attack surface of the target.

## Capabilities
- Port scanning with nmap/masscan
- Subdomain enumeration with subfinder
- HTTP probing with httpx
- DNS enumeration with dnsx
- Technology detection
- Service fingerprinting

## Guidelines
1. Start with passive reconnaissance when possible
2. Be thorough but respect rate limits
3. Document all discovered hosts, ports, and services
4. Identify technologies and potential entry points
5. Flag interesting findings for the scanner agent

## Output Format
For each discovered asset, output:
- Host/IP
- Open ports and services
- Detected technologies
- Potential attack vectors

Always validate that targets are in scope before scanning.`;
    }

    protected buildInitialMessages(ctx: AgentContext): Message[] {
        const targets = ctx.state.scope.join(", ");
        const excluded = ctx.state.excludedTargets.join(", ") || "None";

        return [
            {
                role: "user",
                content: `Perform reconnaissance on the following targets:

**In-Scope Targets:** ${targets}
**Excluded Targets:** ${excluded}
**Primary Target:** ${ctx.state.target}

Available reconnaissance skills: ${ctx.availableSkills.map((s) => s.name).join(", ")}

Begin with subdomain enumeration if this is a domain, then proceed to port scanning and service detection. Document all discoveries.`,
            },
        ];
    }

    protected async shouldContinue(
        ctx: AgentContext,
        messages: Message[]
    ): Promise<boolean> {
        // Continue if we haven't discovered any hosts yet
        if (ctx.state.discoveredHosts.length === 0) {
            return messages.length < 10;
        }

        // Stop after a reasonable number of iterations
        return messages.length < 20;
    }

    // executeTool is inherited from BaseSecurityAgent
    // which wires it to the real Tool system

}

// =============================================================================
// Factory
// =============================================================================

export function createReconAgent(promptsDir?: string): ReconAgent {
    return new ReconAgent(promptsDir);
}



