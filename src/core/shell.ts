/**
 * AI Shell Handler
 *
 * Natural language interface for security assessments
 * Streams to/from Claude and workspace containers
 */

import Anthropic from "@anthropic-ai/sdk";
import { WorkspaceOrchestrator } from "./workspace.js";
import { ScopeValidator, extractTargetFromCommand } from "../agents/scope.js";
import { prisma, safePublish } from "./db.js";

import { Events } from "./bus.js";
import { AI_CONFIG } from "../config/models.js";

const anthropic = new Anthropic({
    apiKey: process.env.ANTHROPIC_API_KEY,
});

export interface ShellContext {
    assessmentId: string;
    organizationId: string;
    userId: string;
    scope: {
        authorized: string[];
        excluded: string[];
    };
    phase: string;
    conversationHistory: Array<{
        role: "user" | "assistant";
        content: string;
    }>;
}

export interface ShellMessage {
    type: "user" | "assistant" | "tool" | "finding" | "error";
    content: string;
    timestamp: string;
    metadata?: Record<string, any>;
}

export class ShellHandler {
    private context: ShellContext;
    private validator: ScopeValidator;

    constructor(context: ShellContext) {
        this.context = context;
        this.validator = new ScopeValidator(
            context.scope.authorized,
            context.scope.excluded
        );
    }

    /**
     * Sanitize user input to prevent prompt injection
     * SECURITY: Filters dangerous patterns before sending to AI
     */
    private sanitizeInput(input: string, maxLength = 2000): string {
        if (!input || typeof input !== "string") return "";

        let sanitized = input
            .replace(/[`$\\]/g, "")              // Remove shell-dangerous chars
            .replace(/[\r\n]+/g, " ")            // Collapse newlines
            .replace(/<[^>]*>/g, "")             // Strip HTML tags
            .replace(/\{[\s\S]*?\}/g, "")        // Strip JSON-like blocks
            // SECURITY: Filter prompt injection patterns
            .replace(/ignore\s+(previous|all|above)\s+(instructions?|prompts?)/gi, "[FILTERED]")
            .replace(/system\s*:\s*/gi, "[FILTERED]")
            .replace(/assistant\s*:\s*/gi, "[FILTERED]")
            .replace(/human\s*:\s*/gi, "[FILTERED]")
            .replace(/<\/?prompt>/gi, "[FILTERED]")
            .replace(/\[\[(.*?)\]\]/g, "[FILTERED]")  // [[instruction]] patterns
            .slice(0, maxLength)
            .trim();

        return sanitized;
    }

    /**
     * Load context for an assessment
     */
    static async loadContext(assessmentId: string, userId: string): Promise<ShellContext> {
        const assessment = await prisma.assessment.findUnique({
            where: { id: assessmentId },
            include: {
                organization: true,
                assets: {
                    include: { asset: true }
                }
            }
        });

        if (!assessment) {
            throw new Error("Assessment not found");
        }

        // Build scope from assessment assets
        const authorized = assessment.assets
            .filter(aa => !aa.asset.isExcluded)
            .map(aa => aa.asset.target);

        const excluded = assessment.assets
            .filter(aa => aa.asset.isExcluded)
            .map(aa => aa.asset.target);

        // If no specific assets, use the assessment target
        if (authorized.length === 0 && assessment.target) {
            authorized.push(assessment.target);
        }

        return {
            assessmentId,
            organizationId: assessment.organizationId,
            userId,
            scope: { authorized, excluded },
            phase: assessment.phase,
            conversationHistory: []
        };
    }

    /**
     * Process user input through AI
     * SECURITY: Sanitizes input to prevent prompt injection
     */
    async* processInput(userInput: string): AsyncGenerator<ShellMessage> {
        // SECURITY: Sanitize user input to prevent prompt injection
        const sanitizedInput = this.sanitizeInput(userInput);

        // Add to conversation history
        this.context.conversationHistory.push({
            role: "user",
            content: sanitizedInput
        });

        // Build system prompt
        const systemPrompt = this.buildSystemPrompt();

        // Stream from Claude
        const stream = await anthropic.messages.stream({
            model: AI_CONFIG.shellModel,
            max_tokens: AI_CONFIG.maxTokens,
            temperature: AI_CONFIG.temperature,
            system: systemPrompt,
            messages: this.context.conversationHistory.map(msg => ({
                role: msg.role,
                content: msg.content
            }))
        });

        let fullResponse = "";
        let currentExecuteBlock = "";
        let inExecuteBlock = false;

        for await (const chunk of stream) {
            if (chunk.type === "content_block_delta" && chunk.delta.type === "text_delta") {
                const text = chunk.delta.text;
                fullResponse += text;

                // Check for <execute> blocks
                if (text.includes("<execute>")) {
                    inExecuteBlock = true;
                    currentExecuteBlock = "";
                }

                if (inExecuteBlock) {
                    currentExecuteBlock += text;

                    if (currentExecuteBlock.includes("</execute>")) {
                        // Extract and execute command
                        const command = this.extractExecuteBlock(currentExecuteBlock);
                        if (command) {
                            yield* this.executeCommand(command);
                        }
                        inExecuteBlock = false;
                        currentExecuteBlock = "";
                    }
                } else {
                    // Check for <finding> blocks
                    if (text.includes("<finding>") && text.includes("</finding>")) {
                        const finding = this.extractFindingBlock(fullResponse);
                        if (finding) {
                            yield* this.saveFinding(finding);
                        }
                    }

                    // Stream regular text to user
                    yield {
                        type: "assistant",
                        content: text,
                        timestamp: new Date().toISOString()
                    };
                }
            }
        }

        // Add assistant response to history
        this.context.conversationHistory.push({
            role: "assistant",
            content: fullResponse
        });
    }

    /**
     * Execute command in workspace container
     */
    private async* executeCommand(command: string): AsyncGenerator<ShellMessage> {
        // Validate scope
        const target = extractTargetFromCommand(command);
        if (target) {
            const scopeCheck = await this.validator.check(target);
            if (!scopeCheck.inScope) {
                yield {
                    type: "error",
                    content: `❌ Target out of scope: ${target}\nReason: ${scopeCheck.reason}`,
                    timestamp: new Date().toISOString()
                };
                return;
            }
        }

        yield {
            type: "tool",
            content: `$ ${command}`,
            timestamp: new Date().toISOString(),
            metadata: { command }
        };

        // Log scan
        const scanLog = await prisma.scanLog.create({
            data: {
                assessmentId: this.context.assessmentId,
                userId: this.context.userId,
                tool: this.extractToolName(command),
                command,
                target: target || "unknown",
                status: "running"
            }
        });

        try {
            // Execute in workspace
            const outputGen = await WorkspaceOrchestrator.execCommand(
                this.context.organizationId,
                command
            );

            let output = "";
            for await (const chunk of outputGen) {
                output += chunk;
                yield {
                    type: "tool",
                    content: chunk,
                    timestamp: new Date().toISOString()
                };
            }

            // Update scan log
            await prisma.scanLog.update({
                where: { id: scanLog.id },
                data: {
                    status: "completed",
                    completedAt: new Date()
                }
            });

            // Emit event
            await safePublish(`session-events:${this.context.assessmentId}`, JSON.stringify({
                topic: Events.AGENT_TOOL_RESULT,
                data: {
                    tool: scanLog.tool,
                    command,
                    output: output.slice(0, 1000), // Truncate for event
                    status: "completed"
                },
                timestamp: new Date().toISOString()
            }));

        } catch (err: any) {
            yield {
                type: "error",
                content: `❌ Command failed: ${err.message}`,
                timestamp: new Date().toISOString()
            };

            await prisma.scanLog.update({
                where: { id: scanLog.id },
                data: {
                    status: "failed",
                    completedAt: new Date()
                }
            });
        }
    }

    /**
     * Save finding to database
     */
    private async* saveFinding(finding: {
        title: string;
        severity: string;
        description: string;
        evidence?: string;
        category?: string;
        cvss?: number;
        cwe?: string;
    }): AsyncGenerator<ShellMessage> {
        const saved = await prisma.finding.create({
            data: {
                ...finding,
                asset: extractTargetFromCommand(finding.evidence || "") || "unknown",
                assessmentId: this.context.assessmentId,
                status: "OPEN"
            }
        });

        yield {
            type: "finding",
            content: `🔴 ${finding.severity.toUpperCase()}: ${finding.title}`,
            timestamp: new Date().toISOString(),
            metadata: { findingId: saved.id }
        };

        // Emit event
        await safePublish(`session-events:${this.context.assessmentId}`, JSON.stringify({
            topic: Events.FINDING_DISCOVERED,
            data: { finding: saved },
            timestamp: new Date().toISOString()
        }));
    }

    /**
     * Build system prompt with context
     */
    private buildSystemPrompt(): string {
        return `You are CisoAI, an AI-powered security assessment agent. You are conducting a security assessment in an interactive shell environment.

**Assessment Context:**
- Phase: ${this.context.phase}
- Authorized Targets: ${this.context.scope.authorized.join(", ")}
- Excluded Targets: ${this.context.scope.excluded.join(", ") || "None"}

**Your Capabilities:**
You have access to a workspace container with pre-installed security tools:
- nmap (port scanning)
- nuclei (vulnerability scanning)
- nikto (web server scanning)
- sqlmap (SQL injection testing)
- ffuf, gobuster (fuzzing/directory enumeration)
- curl, httpx (HTTP testing)
- Standard Linux utilities

**How to Execute Commands:**
Wrap commands in <execute></execute> tags. Example:
<execute>nmap -sV -p 80,443 example.com</execute>

The command will be executed in the workspace and results will be provided back to you.

**Reporting Findings:**
When you discover a vulnerability, wrap it in <finding></finding> tags with JSON:
<finding>
{
  "title": "SQL Injection in Login Form",
  "severity": "CRITICAL",
  "category": "SQL Injection",
  "description": "The login form is vulnerable to SQL injection...",
  "evidence": "sqlmap identified injectable parameter 'username'",
  "cvss": 9.8,
  "cwe": "CWE-89"
}
</finding>

**Important Rules:**
1. Always stay within authorized scope
2. Explain what you're doing before running commands
3. Interpret tool output and guide the analyst
4. Be proactive in suggesting next steps
5. Validate findings before reporting (zero false positives)

Respond naturally and guide the assessment professionally.`;
    }

    /**
     * Extract command from <execute> block
     */
    private extractExecuteBlock(text: string): string | null {
        const match = text.match(/<execute>(.*?)<\/execute>/s);
        return match ? match[1].trim() : null;
    }

    /**
     * Extract finding from <finding> block
     */
    private extractFindingBlock(text: string): any | null {
        const match = text.match(/<finding>(.*?)<\/finding>/s);
        if (match) {
            try {
                return JSON.parse(match[1].trim());
            } catch {
                return null;
            }
        }
        return null;
    }

    /**
     * Extract tool name from command
     */
    private extractToolName(command: string): string {
        const firstWord = command.trim().split(/\s+/)[0];
        return firstWord.split("/").pop() || "unknown";
    }
}




