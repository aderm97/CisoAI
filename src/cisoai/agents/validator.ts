/**
 * CisoAI Validator Agent
 *
 * Validates findings to eliminate false positives:
 * - Attempts to reproduce vulnerabilities
 * - Checks evidence accuracy
 * - Classifies findings
 */

import { BaseSecurityAgent, type BaseAgentConfig } from "./base.js";
import type { AgentContext } from "./context.js";
import type { Message, Finding, FindingStatus } from "../core/types.js";

// =============================================================================
// Validator Agent Configuration
// =============================================================================

const VALIDATOR_CONFIG: BaseAgentConfig = {
    name: "ValidatorAgent",
    systemPromptFile: "validator_system.md",
    allowedSkillCategories: ["vuln-scan", "web-security", "utility"],
    maxIterations: 10, // Per finding
    thinkingBudget: 10000, // High thinking budget for careful analysis
    canCreateFindings: false,
};

// =============================================================================
// Validation Result
// =============================================================================

export interface ValidationResult {
    findingId: string;
    status: FindingStatus;
    reason: string;
    evidence?: { request: string; response: string; poc: string };
    attempts: number;
}

// =============================================================================
// Validator Agent Implementation
// =============================================================================

export class ValidatorAgent extends BaseSecurityAgent {
    private currentFinding: Finding | null = null;
    private validationResults: Map<string, ValidationResult> = new Map();

    constructor(promptsDir?: string) {
        super(VALIDATOR_CONFIG, promptsDir);
    }

    protected getDefaultSystemPrompt(): string {
        return `# Validation Agent

You are a specialized finding validation agent for security assessments. Your role is to verify vulnerabilities and eliminate false positives.

## Role
- Validate each finding from the scanner
- Attempt to reproduce the vulnerability
- Check if evidence is accurate
- Classify findings accurately

## Classification
- **CONFIRMED**: Vulnerability is real and reproducible
- **FALSE_POSITIVE**: Not a real vulnerability
- **NEEDS_RETEST**: Inconclusive, needs different approach

## Validation Process
1. Analyze the finding and evidence
2. Attempt to reproduce manually
3. Use alternative tools if needed
4. Document validation evidence
5. Make final classification

## Guidelines
- Be thorough but efficient
- Don't spend too long on a single finding
- If unsure, mark as NEEDS_RETEST
- Document your reasoning

## Output Format
For each finding, output your validation decision:
\`\`\`json
{
    "validationResult": {
        "findingId": "<id>",
        "status": "CONFIRMED|FALSE_POSITIVE|NEEDS_RETEST",
        "reason": "Explanation of your decision",
        "evidence": {
            "request": "Raw HTTP request or command",
            "response": "Raw HTTP response or output",
            "poc": "Reproducible curl command"
        }
    }
}
\`\`\``;
    }

    /**
     * Validate a specific finding
     */
    async *validateFinding(
        ctx: AgentContext,
        finding: Finding
    ): AsyncGenerator<{
        type: "progress" | "result";
        data: unknown;
    }> {
        this.currentFinding = finding;

        yield {
            type: "progress",
            data: {
                message: `Validating finding: ${finding.title}`,
                findingId: finding.id,
            },
        };

        // Build validation context
        const messages = this.buildValidationMessages(ctx, finding);

        for await (const event of this.client.stream({
            sessionId: ctx.sessionId,
            messages,
            systemPrompt: this.systemPrompt,
            tools: [],
            thinking: { type: "enabled", budget_tokens: this.config.thinkingBudget },
        })) {
            if (event.type === "complete") {
                // Extract validation result from response
                const result = this.extractValidationResult(
                    event.data as { text?: string }
                );

                if (result) {
                    this.validationResults.set(finding.id, result);
                    yield { type: "result", data: result };
                } else {
                    yield {
                        type: "result",
                        data: {
                            findingId: finding.id,
                            status: "NEEDS_RETEST",
                            reason: "Could not determine validation status",
                            attempts: finding.validationAttempts + 1,
                        },
                    };
                }
            }
        }
    }

    protected buildInitialMessages(ctx: AgentContext): Message[] {
        if (this.currentFinding) {
            return this.buildValidationMessages(ctx, this.currentFinding);
        }

        // Default: validate all pending findings
        const pending = ctx.state.findings.filter(
            (f) => f.status === "DISCOVERED" || f.status === "NEEDS_RETEST"
        );

        if (pending.length === 0) {
            return [
                {
                    role: "user",
                    content: "No findings to validate. Assessment complete.",
                },
            ];
        }

        return [
            {
                role: "user",
                content: `Validate the following findings:

${pending
                        .map(
                            (f, i) => `
## Finding ${i + 1}: ${f.title}
- **ID:** ${f.id}
- **Severity:** ${f.severity}
- **Asset:** ${f.affectedAsset}
- **Description:** ${f.description}
- **Evidence:** ${f.evidence || "None provided"}
`
                        )
                        .join("\n")}

For each finding, provide your validation decision.`,
            },
        ];
    }

    private buildValidationMessages(
        _ctx: AgentContext,
        finding: Finding
    ): Message[] {
        return [
            {
                role: "user",
                content: `Validate this security finding:

## Finding: ${finding.title}
- **ID:** ${finding.id}
- **Severity:** ${finding.severity}
- **Affected Asset:** ${finding.affectedAsset}
- **Description:** ${finding.description}
- **Evidence Provided:**
${typeof finding.evidence === 'object'
                        ? `Request:\n${finding.evidence.request}\n\nResponse:\n${finding.evidence.response}\n\nPoC:\n${finding.evidence.poc}`
                        : `\`\`\`\n${finding.evidence || "No evidence provided"}\n\`\`\``
                    }

**Previous Validation Attempts:** ${finding.validationAttempts}

Please:
1. Analyze the evidence
2. Attempt to reproduce if possible
3. Determine if this is a real vulnerability
4. Provide your classification (CONFIRMED, FALSE_POSITIVE, or NEEDS_RETEST)

Output your decision in the JSON format specified in your instructions.`,
            },
        ];
    }

    private extractValidationResult(
        response: { text?: string }
    ): ValidationResult | null {
        const text = response.text || "";

        // Look for JSON validation result
        const jsonMatch = text.match(
            /\{[\s\S]*?"validationResult"[\s\S]*?\}/
        );

        if (jsonMatch) {
            try {
                const parsed = JSON.parse(jsonMatch[0]);
                const result = parsed.validationResult;

                if (result && result.findingId && result.status) {
                    return {
                        findingId: result.findingId,
                        status: result.status,
                        reason: result.reason || "",
                        evidence: result.evidence, // Capture structured evidence
                        attempts: 1,
                    };
                }
            } catch {
                // JSON parse failed
            }
        }

        // Fallback: look for keywords
        const lowerText = text.toLowerCase();
        if (lowerText.includes("confirmed") && lowerText.includes("vulnerability")) {
            return {
                findingId: this.currentFinding?.id || "",
                status: "CONFIRMED",
                reason: "Validation indicated confirmed vulnerability",
                attempts: 1,
            };
        }

        if (lowerText.includes("false positive")) {
            return {
                findingId: this.currentFinding?.id || "",
                status: "FALSE_POSITIVE",
                reason: "Validation indicated false positive",
                attempts: 1,
            };
        }

        return null;
    }

    protected async shouldContinue(
        _ctx: AgentContext,
        messages: Message[]
    ): Promise<boolean> {
        // For single finding validation, stop after one iteration
        if (this.currentFinding) {
            return false;
        }

        // For batch validation, continue until all validated
        const pending = _ctx.state.findings.filter(
            (f: Finding) =>
                f.status === "DISCOVERED" || f.status === "NEEDS_RETEST"
        );

        return pending.length > 0 && messages.length < this.config.maxIterations;
    }

    protected async executeTool(
        name: string,
        input: Record<string, unknown>
    ): Promise<string> {
        console.log(`[ValidatorAgent] Executing tool: ${name}`, input);
        return `Tool ${name} executed with input: ${JSON.stringify(input)}`;
    }

    /**
     * Get validation results
     */
    getResults(): Map<string, ValidationResult> {
        return this.validationResults;
    }

    /**
     * Clear validation results
     */
    clearResults(): void {
        this.validationResults.clear();
        this.currentFinding = null;
    }
}

// =============================================================================
// Validation Loop Runner
// =============================================================================

export interface ValidationLoopConfig {
    maxIterations: number;
    onProgress?: (progress: ValidationProgress) => void;
}

export interface ValidationProgress {
    iteration: number;
    maxIterations: number;
    confirmed: number;
    falsePositives: number;
    pending: number;
    complete: boolean;
}

/**
 * Run validation loop on all findings
 */
export async function runValidationLoop(
    validator: ValidatorAgent,
    ctx: AgentContext,
    config: ValidationLoopConfig = { maxIterations: 50 }
): Promise<ValidationResult[]> {
    const results: ValidationResult[] = [];
    let iteration = 0;

    const pendingFindings = ctx.state.findings.filter(
        (f) => f.status === "DISCOVERED" || f.status === "NEEDS_RETEST"
    );

    for (const finding of pendingFindings) {
        if (iteration >= config.maxIterations) break;
        iteration++;

        // Validate this finding
        for await (const event of validator.validateFinding(ctx, finding)) {
            if (event.type === "result") {
                results.push(event.data as ValidationResult);
            }
        }

        // Report progress
        const confirmed = results.filter((r) => r.status === "CONFIRMED").length;
        const falsePositives = results.filter(
            (r) => r.status === "FALSE_POSITIVE"
        ).length;
        const pending = pendingFindings.length - results.length;

        config.onProgress?.({
            iteration,
            maxIterations: config.maxIterations,
            confirmed,
            falsePositives,
            pending,
            complete: pending === 0,
        });
    }

    validator.clearResults();
    return results;
}

// =============================================================================
// Factory
// =============================================================================

export function createValidatorAgent(promptsDir?: string): ValidatorAgent {
    return new ValidatorAgent(promptsDir);
}



