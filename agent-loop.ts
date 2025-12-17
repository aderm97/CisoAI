/**
 * Agent-in-the-Loop Execution Engine
 * 
 * Orchestrates security assessments with:
 * - Up to 8 skills loaded per task (Claude API limit)
 * - Prompt caching for 90% cost/85% latency reduction
 * - Human approval for high-risk actions
 * - Real-time progress streaming
 */

import Anthropic from "@anthropic-ai/sdk";
import { randomUUID } from "crypto";
import { Skills, type Skill, type SkillSelection, type AssessmentContext, type AssessmentType } from "./skills.js";
import { Bus, Events } from "./bus.js";
import { Permission, type PermissionRequest } from "./permission.js";
import { Tool } from "./tool.js";

// =============================================================================
// Types
// =============================================================================

export interface AgentLoopConfig {
  sessionId: string;
  assessmentType: AssessmentType;
  target: string;
  scope: string[];
  compliance?: string[];
  constraints?: string[];
  maxSkills?: number;
  autoApproveRisk?: "low" | "medium" | "high" | "none";
  onProgress?: (event: AgentEvent) => void;
  onApprovalRequired?: (request: ApprovalRequest) => Promise<boolean>;
}

export interface AgentEvent {
  type:
  | "skills_loaded"
  | "thinking"
  | "tool_call"
  | "tool_result"
  | "finding"
  | "phase_complete"
  | "approval_required"
  | "streaming"
  | "complete"
  | "error";
  data: unknown;
  timestamp: string;
}

export interface ApprovalRequest {
  id: string;
  action: string;
  description: string;
  risk: "low" | "medium" | "high";
  target?: string;
  tool?: string;
  args?: Record<string, unknown>;
}

export interface AgentLoopResult {
  success: boolean;
  findings: Finding[];
  phases: PhaseResult[];
  skillsUsed: string[];
  tokensUsed: { input: number; output: number; cached: number };
  duration: number;
  error?: string;
}

export interface Finding {
  id: string;
  severity: "critical" | "high" | "medium" | "low" | "info";
  title: string;
  description: string;
  evidence?: string;
  remediation?: string;
  cwe?: string;
  cvss?: number;
  affectedAsset?: string;
}

export interface PhaseResult {
  name: string;
  status: "completed" | "skipped" | "failed";
  taskCount: number;
  findingCount: number;
  duration: number;
}

// =============================================================================
// Agent Loop Implementation
// =============================================================================

export class AgentLoop {
  private anthropic: Anthropic;
  private config: AgentLoopConfig;
  private skills: SkillSelection[] = [];
  private findings: Finding[] = [];
  private phases: PhaseResult[] = [];
  private messages: Array<{ role: "user" | "assistant"; content: string }> = [];
  private tokensUsed = { input: 0, output: 0, cached: 0 };
  private startTime = 0;

  constructor(config: AgentLoopConfig) {
    this.config = config;
    this.anthropic = new Anthropic();
  }

  /**
   * Run the agent loop
   */
  async run(): Promise<AgentLoopResult> {
    this.startTime = Date.now();

    try {
      // Step 1: Load skills for this assessment (max 8)
      await this.loadSkills();

      // Step 2: Build initial prompt with cached skill knowledge
      const systemPrompt = this.buildSystemPrompt();

      // Step 3: Start the assessment loop
      await this.executeAssessmentLoop(systemPrompt);

      return {
        success: true,
        findings: this.findings,
        phases: this.phases,
        skillsUsed: this.skills.map(s => s.skill.id),
        tokensUsed: this.tokensUsed,
        duration: Date.now() - this.startTime,
      };

    } catch (error) {
      this.emit({
        type: "error",
        data: { error: String(error) },
        timestamp: new Date().toISOString(),
      });

      return {
        success: false,
        findings: this.findings,
        phases: this.phases,
        skillsUsed: this.skills.map(s => s.skill.id),
        tokensUsed: this.tokensUsed,
        duration: Date.now() - this.startTime,
        error: String(error),
      };
    }
  }

  /**
   * Load skills for the assessment (max 8)
   */
  private async loadSkills(): Promise<void> {
    const context: AssessmentContext = {
      type: this.config.assessmentType,
      target: this.config.target,
      scope: this.config.scope,
      compliance: this.config.compliance,
      constraints: this.config.constraints,
    };

    this.skills = Skills.selectForAssessment(context, this.config.maxSkills ?? 8);

    this.emit({
      type: "skills_loaded",
      data: {
        count: this.skills.length,
        skills: this.skills.map(s => ({
          id: s.skill.id,
          name: s.skill.displayTitle,
          score: s.score,
          reason: s.reason,
        })),
        totalTokens: this.skills.reduce((sum, s) => sum + s.skill.tokenEstimate, 0),
      },
      timestamp: new Date().toISOString(),
    });
  }

  /**
   * Build system prompt with skill knowledge and cache control
   */
  private buildSystemPrompt(): Array<{ type: "text"; text: string; cache_control?: { type: "ephemeral" } }> {
    const sections: Array<{ type: "text"; text: string; cache_control?: { type: "ephemeral" } }> = [];

    // Base system prompt (cached)
    sections.push({
      type: "text",
      text: this.getBaseSystemPrompt(),
      cache_control: { type: "ephemeral" },
    });

    // Skill knowledge sections (up to 3 more cache breakpoints)
    // Group skills to fit within 4 total cache breakpoints
    const skillGroups = this.groupSkillsForCaching(this.skills, 3);

    for (const group of skillGroups) {
      const skillContent = group.map(s =>
        `## ${s.skill.displayTitle}\n${s.skill.skillContent}`
      ).join("\n\n");

      sections.push({
        type: "text",
        text: skillContent,
        cache_control: { type: "ephemeral" },
      });
    }

    return sections;
  }

  /**
   * Group skills for efficient caching (up to 4 cache breakpoints total)
   */
  private groupSkillsForCaching(skills: SkillSelection[], maxGroups: number): SkillSelection[][] {
    if (skills.length <= maxGroups) {
      return skills.map(s => [s]);
    }

    const groupSize = Math.ceil(skills.length / maxGroups);
    const groups: SkillSelection[][] = [];

    for (let i = 0; i < skills.length; i += groupSize) {
      groups.push(skills.slice(i, i + groupSize));
    }

    return groups;
  }

  /**
   * Execute the main assessment loop
   */
  private async executeAssessmentLoop(systemPrompt: Array<{ type: "text"; text: string; cache_control?: { type: "ephemeral" } }>): Promise<void> {
    // Initial user message with assessment objective
    this.messages.push({
      role: "user",
      content: this.buildInitialPrompt(),
    });

    let continueLoop = true;
    let iterations = 0;
    const maxIterations = 50; // Safety limit

    while (continueLoop && iterations < maxIterations) {
      iterations++;

      this.emit({
        type: "thinking",
        data: { iteration: iterations },
        timestamp: new Date().toISOString(),
      });

      // Call Claude with cached system prompt
      const response = await this.anthropic.messages.create({
        model: "claude-sonnet-4-20250514",
        max_tokens: 8192,
        system: systemPrompt as any,
        messages: this.messages as any,
        tools: this.getToolDefinitions(),
        temperature: 0.3,
      });

      // Track token usage
      const usage = response.usage as any;
      this.tokensUsed.input += usage.input_tokens ?? 0;
      this.tokensUsed.output += usage.output_tokens ?? 0;
      this.tokensUsed.cached += usage.cache_read_input_tokens ?? 0;

      // Process response
      let assistantContent = "";
      const toolCalls: Array<{ id: string; name: string; input: unknown }> = [];

      for (const block of response.content) {
        if (block.type === "text") {
          assistantContent += block.text;
          this.emit({
            type: "streaming",
            data: { text: block.text },
            timestamp: new Date().toISOString(),
          });
        } else if (block.type === "tool_use") {
          toolCalls.push({
            id: block.id,
            name: block.name,
            input: block.input as Record<string, unknown>,
          });
        }
      }

      // Add assistant message
      this.messages.push({
        role: "assistant",
        content: assistantContent || JSON.stringify(response.content),
      });

      // Handle tool calls
      if (toolCalls.length > 0) {
        const toolResults = await this.executeToolCalls(toolCalls);

        // Add tool results as user message
        this.messages.push({
          role: "user",
          content: toolResults.map(r => `Tool ${r.name} result: ${r.result}`).join("\n\n"),
        });
      }

      // Check if we should continue
      if (response.stop_reason === "end_turn" && toolCalls.length === 0) {
        continueLoop = false;
      }

      // Extract any findings from the response
      this.extractFindings(assistantContent);
    }

    this.emit({
      type: "complete",
      data: {
        iterations,
        findingCount: this.findings.length,
        tokensUsed: this.tokensUsed,
      },
      timestamp: new Date().toISOString(),
    });
  }

  /**
   * Execute tool calls with permission checks
   */
  private async executeToolCalls(
    toolCalls: Array<{ id: string; name: string; input: unknown }>
  ): Promise<Array<{ id: string; name: string; result: string }>> {
    const results: Array<{ id: string; name: string; result: string }> = [];

    for (const call of toolCalls) {
      this.emit({
        type: "tool_call",
        data: { tool: call.name, args: call.input },
        timestamp: new Date().toISOString(),
      });

      // Check if approval is required
      const risk = this.assessToolRisk(call.name, call.input as Record<string, unknown>);

      if (this.requiresApproval(risk)) {
        const approved = await this.requestApproval({
          id: randomUUID(),
          action: `Execute ${call.name}`,
          description: `Tool: ${call.name}\nArgs: ${JSON.stringify(call.input, null, 2)}`,
          risk,
          tool: call.name,
          args: call.input as Record<string, unknown>,
        });

        if (!approved) {
          results.push({
            id: call.id,
            name: call.name,
            result: "Action was not approved by user",
          });
          continue;
        }
      }

      // Execute the tool
      try {
        const output = await Tool.execute(call.name, call.input as Record<string, unknown>, {
          sessionId: this.config.sessionId,
        });

        const result = typeof output === "string" ? output : JSON.stringify(output);

        results.push({ id: call.id, name: call.name, result });

        this.emit({
          type: "tool_result",
          data: { tool: call.name, success: true, output: result.slice(0, 1000) },
          timestamp: new Date().toISOString(),
        });

      } catch (error) {
        results.push({
          id: call.id,
          name: call.name,
          result: `Error: ${String(error)}`,
        });

        this.emit({
          type: "tool_result",
          data: { tool: call.name, success: false, error: String(error) },
          timestamp: new Date().toISOString(),
        });
      }
    }

    return results;
  }

  /**
   * Assess risk level of a tool call
   */
  private assessToolRisk(toolName: string, args: Record<string, unknown>): "low" | "medium" | "high" {
    // High risk tools
    const highRiskTools = ["exploit", "metasploit", "payload", "shell", "reverse"];
    if (highRiskTools.some(t => toolName.toLowerCase().includes(t))) {
      return "high";
    }

    // Medium risk tools
    const mediumRiskTools = ["nmap", "scan", "brute", "fuzz", "inject"];
    if (mediumRiskTools.some(t => toolName.toLowerCase().includes(t))) {
      return "medium";
    }

    // Check for aggressive scan options
    if (args.aggressive || args.intensity === "high") {
      return "medium";
    }

    return "low";
  }

  /**
   * Check if approval is required based on risk level
   */
  private requiresApproval(risk: "low" | "medium" | "high"): boolean {
    const autoApprove = this.config.autoApproveRisk ?? "low";

    if (autoApprove === "none") return true;
    if (autoApprove === "high") return false;
    if (autoApprove === "medium" && (risk === "low" || risk === "medium")) return false;
    if (autoApprove === "low" && risk === "low") return false;

    return true;
  }

  /**
   * Request human approval for an action
   */
  private async requestApproval(request: ApprovalRequest): Promise<boolean> {
    this.emit({
      type: "approval_required",
      data: request,
      timestamp: new Date().toISOString(),
    });

    if (this.config.onApprovalRequired) {
      return this.config.onApprovalRequired(request);
    }

    // Default: wait for event bus approval
    return new Promise((resolve) => {
      const timeout = setTimeout(() => resolve(false), 300000); // 5 min timeout

      Bus.subscribe(`approval:${request.id}`, (approved: boolean) => {
        clearTimeout(timeout);
        resolve(approved);
      });
    });
  }

  /**
   * Extract findings from assistant response
   * Supports both structured JSON format and plain text patterns
   */
  private extractFindings(text: string): void {
    // Method 1: Try to extract structured JSON findings
    const jsonFindings = this.extractJsonFindings(text);
    if (jsonFindings.length > 0) {
      for (const finding of jsonFindings) {
        this.findings.push(finding);
        this.emit({
          type: "finding",
          data: finding,
          timestamp: new Date().toISOString(),
        });
      }
      return;
    }

    // Method 2: Fall back to regex-based extraction for plain text
    this.extractTextFindings(text);
  }

  /**
   * Extract findings from JSON blocks in the response
   */
  private extractJsonFindings(text: string): Finding[] {
    const findings: Finding[] = [];

    // Match JSON objects with "type": "FINDING"
    const jsonPattern = /\{[^{}]*"type"\s*:\s*"FINDING"[^{}]*\}/gi;
    const matches = text.match(jsonPattern);

    if (!matches) {
      // Try to find JSON in code blocks
      const codeBlockPattern = /```json\s*([\s\S]*?)```/gi;
      let codeMatch;
      while ((codeMatch = codeBlockPattern.exec(text)) !== null) {
        try {
          const parsed = JSON.parse(codeMatch[1]);
          if (parsed.type === "FINDING" || parsed.severity) {
            findings.push(this.normalizeFinding(parsed));
          } else if (Array.isArray(parsed)) {
            for (const item of parsed) {
              if (item.type === "FINDING" || item.severity) {
                findings.push(this.normalizeFinding(item));
              }
            }
          }
        } catch {
          // Not valid JSON, continue
        }
      }
    } else {
      for (const match of matches) {
        try {
          const parsed = JSON.parse(match);
          findings.push(this.normalizeFinding(parsed));
        } catch {
          // Not valid JSON, continue
        }
      }
    }

    return findings;
  }

  /**
   * Normalize a parsed finding object to our Finding interface
   */
  private normalizeFinding(obj: Record<string, unknown>): Finding {
    return {
      id: (obj.id as string) || randomUUID(),
      severity: this.normalizeSeverity(obj.severity as string),
      title: (obj.title as string) || "Untitled Finding",
      description: (obj.description as string) || "",
      evidence: obj.evidence as string,
      remediation: obj.remediation as string,
      cwe: obj.cwe as string,
      cvss: typeof obj.cvss === "number" ? obj.cvss : parseFloat(obj.cvss as string) || undefined,
      affectedAsset: (obj.affectedAsset || obj.affected_asset || obj.url) as string,
    };
  }

  /**
   * Normalize severity string to valid enum value
   */
  private normalizeSeverity(severity: string | undefined): Finding["severity"] {
    if (!severity) return "info";
    const normalized = severity.toLowerCase().trim();
    if (["critical", "high", "medium", "low", "info"].includes(normalized)) {
      return normalized as Finding["severity"];
    }
    return "info";
  }

  /**
   * Extract findings using regex patterns (fallback for plain text)
   */
  private extractTextFindings(text: string): void {
    // Look for markdown-style findings
    const findingPatterns = [
      // Pattern: **Finding: Title** with Severity
      /\*\*(?:Finding|Vulnerability)[:\s]*([^*\n]+)\*\*[\s\S]*?(?:Severity|Risk)[:\s]*(Critical|High|Medium|Low|Info)/gi,
      // Pattern: ## Title with severity in text
      /#{2,3}\s*([^\n]+)\n[\s\S]*?(?:Severity|Risk)[:\s]*(Critical|High|Medium|Low|Info)/gi,
    ];

    for (const pattern of findingPatterns) {
      let match;
      while ((match = pattern.exec(text)) !== null) {
        const finding: Finding = {
          id: randomUUID(),
          title: match[1].trim(),
          severity: this.normalizeSeverity(match[2]),
          description: text.slice(match.index, match.index + 500),
        };

        // Extract CVE if present
        const cveMatch = text.slice(match.index, match.index + 1000).match(/CVE-\d{4}-\d+/);
        if (cveMatch) finding.cwe = cveMatch[0];

        // Extract CVSS if present
        const cvssMatch = text.slice(match.index, match.index + 1000).match(/CVSS[:\s]*(\d+\.?\d*)/i);
        if (cvssMatch) finding.cvss = parseFloat(cvssMatch[1]);

        // Extract CWE if present
        const cweMatch = text.slice(match.index, match.index + 1000).match(/CWE-(\d+)/);
        if (cweMatch) finding.cwe = `CWE-${cweMatch[1]}`;

        this.findings.push(finding);
        this.emit({
          type: "finding",
          data: finding,
          timestamp: new Date().toISOString(),
        });
      }
    }

    // Simple fallback: look for severity keywords
    if (this.findings.length === 0) {
      const severityMatch = text.match(/severity[:\s]*(critical|high|medium|low|info)/i);
      const titleMatch = text.match(/(?:finding|vulnerability|issue)[:\s]*([^\n]+)/i);

      if (severityMatch && titleMatch) {
        const finding: Finding = {
          id: randomUUID(),
          severity: severityMatch[1].toLowerCase() as Finding["severity"],
          title: titleMatch[1].trim(),
          description: text.slice(0, 500),
        };

        const cveMatch = text.match(/CVE-\d{4}-\d+/);
        if (cveMatch) finding.cwe = cveMatch[0];

        const cvssMatch = text.match(/CVSS[:\s]*(\d+\.?\d*)/i);
        if (cvssMatch) finding.cvss = parseFloat(cvssMatch[1]);

        this.findings.push(finding);
        this.emit({
          type: "finding",
          data: finding,
          timestamp: new Date().toISOString(),
        });
      }
    }
  }

  /**
   * Emit an event
   */
  private emit(event: AgentEvent): void {
    if (this.config.onProgress) {
      this.config.onProgress(event);
    }

    Bus.publish(Events.AGENT_THINKING, {
      sessionId: this.config.sessionId,
      ...event,
    });
  }

  /**
   * Get base system prompt
   */
  private getBaseSystemPrompt(): string {
    return `You are CISOai, an expert AI security analyst conducting a ${this.config.assessmentType} assessment.

## Assessment Context
- **Target**: ${this.config.target}
- **Scope**: ${this.config.scope.join(", ")}
${this.config.compliance ? `- **Compliance**: ${this.config.compliance.join(", ")}` : ""}
${this.config.constraints ? `- **Constraints**: ${this.config.constraints.join(", ")}` : ""}

## Your Role
1. Execute the assessment methodically using available tools
2. Document all findings with severity, evidence, and remediation
3. Follow the loaded skill methodologies
4. Respect scope boundaries and constraints
5. Report findings in structured format

## Reporting Format
For each finding, include:
- **Severity**: Critical/High/Medium/Low/Info
- **Title**: Brief description
- **Description**: Technical details
- **Evidence**: Commands run and output
- **Remediation**: Fix recommendations
- **CWE/CVE**: If applicable

## Guidelines
- Start with passive reconnaissance before active scanning
- Verify scope before testing
- Document evidence for all findings
- Consider stealth if required`;
  }

  /**
   * Build initial assessment prompt
   */
  private buildInitialPrompt(): string {
    return `Begin the ${this.config.assessmentType} assessment of ${this.config.target}.

**Scope**: ${this.config.scope.join(", ")}
${this.config.compliance ? `\n**Compliance Requirements**: ${this.config.compliance.join(", ")}` : ""}
${this.config.constraints ? `\n**Constraints**: ${this.config.constraints.join(", ")}` : ""}

Use the loaded security skills to guide your methodology. Execute tools as needed and report all findings.

Start with initial reconnaissance and proceed systematically through the assessment phases.`;
  }

  /**
   * Get tool definitions for Claude
   */
  private getToolDefinitions(): any[] {
    return Tool.listDefinitions().map(def => ({
      name: def.name,
      description: def.description,
      input_schema: def.inputSchema,
    }));
  }
}

// =============================================================================
// Factory Function
// =============================================================================

export async function runAgentLoop(config: AgentLoopConfig): Promise<AgentLoopResult> {
  // Initialize skills if not already done
  await Skills.init();

  const agent = new AgentLoop(config);
  return agent.run();
}

export default { AgentLoop, runAgentLoop };
