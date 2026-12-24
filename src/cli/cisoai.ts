#!/usr/bin/env tsx
/**
 * TYGR Security Intelligence CLI
 * 
 * AI-Powered Command Line Interface
 * Multi-Provider Support: Claude, Gemini, Kimi, OpenAI
 * Interactive Authentication & Skill Loading
 */

import { prisma } from "../core/db.js";
import Anthropic from "@anthropic-ai/sdk";
import { exec } from "child_process";
import { promisify } from "util";
import fs from "fs/promises";
import path from "path";
import * as readline from "readline";

const execAsync = promisify(exec);
const SKILLS_DIR = "/app/.agent/skills";

// Provider Types
type ProviderType = "claude" | "gemini" | "kimi" | "openai";

interface ToolDef {
    name: string;
    description: string;
    input_schema: any;
}

// Base Tools
const BASE_TOOLS: ToolDef[] = [
    {
        name: "run_command",
        description: "Execute a shell command to gather security information. Use existing tools like nmap, nuclei, httpx, subfinder.",
        input_schema: {
            type: "object",
            properties: {
                command: { type: "string", description: "The command line to execute." }
            },
            required: ["command"]
        }
    },
    {
        name: "verify_evidence",
        description: "Verify a vulnerability by running a PoC command and capturing raw evidence.",
        input_schema: {
            type: "object",
            properties: {
                command: { type: "string", description: "The full command to run (e.g., 'curl -v http://target.com')" },
                timeout: { type: "number", description: "Timeout in milliseconds (default: 10000)" },
            },
            required: ["command"]
        }
    },
    {
        name: "report_finding",
        description: "Report a security finding to the database.",
        input_schema: {
            type: "object",
            properties: {
                target: { type: "string" },
                title: { type: "string" },
                description: { type: "string" },
                severity: { type: "string", enum: ["CRITICAL", "HIGH", "MEDIUM", "LOW", "INFO"] },
                evidence: {
                    type: "object",
                    properties: {
                        request: { type: "string" },
                        response: { type: "string" },
                        poc: { type: "string" }
                    },
                    required: ["request", "response", "poc"]
                },
                remediation: { type: "string" }
            },
            required: ["target", "title", "description", "severity", "evidence"]
        }
    }
];

// --- INTERACTIVE HELPERS ---

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
});

function askQuestion(query: string): Promise<string> {
    return new Promise(resolve => rl.question(query, resolve));
}

async function selectModel(): Promise<ProviderType> {
    console.log("\n🤖 Select AI Model Provider:");
    console.log("---------------------------");
    console.log("1. Claude 3.5 Sonnet (Anthropic)");
    console.log("2. Kimi (Moonshot AI)");
    console.log("3. OpenAI (GPT-4)");
    console.log("4. Gemini (Google)");
    console.log("---------------------------");

    while (true) {
        const choice = await askQuestion("Select [1-4]: ");
        if (choice === "1") return "claude";
        if (choice === "2") return "kimi";
        if (choice === "3") return "openai";
        if (choice === "4") return "gemini";
        console.log("Invalid selection. Try again.");
    }
}

async function promptByKey(provider: ProviderType): Promise<string> {
    console.log(`\n🔑 Enter API Key for ${provider.toUpperCase()}:`);
    console.log("(Input will be visible, ensure safe environment)");
    // Note: 'readline' doesn't support hidden input easily effectively in all shells without deps.
    // Given the environment constraints, we accept visible input for now.
    const key = await askQuestion("> ");
    if (!key.trim()) {
        console.log("Key cannot be empty.");
        return promptByKey(provider);
    }
    return key.trim();
}

// --- MAIN FLOW ---

async function main() {
    const args = process.argv.slice(2);

    // Command handling (non-interactive legacy check)
    if (args[0] === "status") {
        await handleStatus();
        process.exit(0);
    }
    if (args[0] === "whoami") {
        console.log("Tygr Agent");
        process.exit(0);
    }

    let userPrompt = args.join(" ");

    // If no prompt provided in args, ask for it
    if (!userPrompt) {
        console.log("\n🛡️  TYGR Security Agent");
        userPrompt = await askQuestion("\n📝 Enter your security assessment task:\n> ");
        if (!userPrompt) {
            console.log("Task required.");
            process.exit(1);
        }
    }

    // 1. Select Model
    const provider = await selectModel();

    // 2. Request Key
    const apiKey = await promptByKey(provider);

    // 3. Load Skills
    console.log("\n📚 Loading skills based on task...");
    const skillsContext = await loadSkills();

    // 4. Run Agent
    await runAgent(userPrompt, provider, apiKey, skillsContext);

    rl.close();
}


async function loadSkills(): Promise<string> {
    try {
        let context = "\n\nAVAILABLE SKILLS & METHODOLOGIES:\n";

        async function findSkills(dir: string) {
            try {
                const entries = await fs.readdir(dir, { withFileTypes: true });
                for (const entry of entries) {
                    const fullPath = path.join(dir, entry.name);
                    if (entry.isDirectory()) {
                        await findSkills(fullPath);
                    } else if (entry.name === "SKILL.md") {
                        const content = await fs.readFile(fullPath, "utf-8");
                        // We include the whole content or a refined summary to give the LLM full context
                        // Including the whole methodology is powerful for 3.5 Sonnet context window.
                        context += `\n--- SKILL DEFINITION START ---\n${content}\n--- SKILL DEFINITION END ---\n`;
                    }
                }
            } catch (e) {
                // Ignore missing dirs
            }
        }

        await findSkills(SKILLS_DIR);
        return context;

    } catch (e) {
        return "";
    }
}

async function runAgent(userPrompt: string, provider: ProviderType, apiKey: string, skillsContext: string) {
    console.log(`\n🚀 Initializing ${provider.toUpperCase()} Agent...`);

    const systemPrompt = `You are Tygr, an elite security agent used by authorized pentesters. 
Your goal is to perform security assessments, find vulnerabilities, and report them.
You operate in a Kali Linux environment with access to standard tools (nmap, nuclei, subfinder, httpx, etc.).

${skillsContext}

GUIDANCE:
- Analyze the user's request and the available skills.
- Use 'run_command' to execute tools.
- Use 'report_finding' when you confirm a vulnerability.
- Be concise.
`;

    if (provider === "claude") {
        await runClaude(apiKey, systemPrompt, userPrompt);
    } else if (provider === "gemini") {
        await runGemini(apiKey, systemPrompt, userPrompt);
    } else if (provider === "openai" || provider === "kimi") {
        await runOpenAICompatible(apiKey, systemPrompt, userPrompt, provider);
    }
}

// --- CLAUDE ---
async function runClaude(apiKey: string, system: string, prompt: string) {
    const anthropic = new Anthropic({ apiKey });
    let messages: any[] = [{ role: "user", content: prompt }];

    console.log("Thinking...");

    const MAX_TURNS = 15;
    for (let i = 0; i < MAX_TURNS; i++) {
        try {
            // console.log(`[Turn ${i+1}]`);
            const response = await anthropic.messages.create({
                model: "claude-3-5-sonnet-20241022",
                max_tokens: 4096,
                system: system,
                messages: messages,
                tools: BASE_TOOLS as any
            });

            const content = response.content;

            // Print text
            content.forEach(b => {
                if (b.type === 'text') console.log(`\n💬 ${b.text}`);
            });

            // Tools
            const toolCalls = content.filter(b => b.type === 'tool_use');
            if (toolCalls.length === 0) break; // Done

            messages.push({ role: "assistant", content: content });

            for (const tool of toolCalls) {
                if (tool.type !== 'tool_use') continue;
                const result = await executeTool(tool.name, tool.input);
                messages.push({
                    role: "user",
                    content: [{ type: "tool_result", tool_use_id: tool.id, content: result }]
                });
            }

        } catch (e: any) {
            console.error("Claude Error:", e.message);
            // Prompt to retry key? For simple CLI, just exit.
            break;
        }
    }
}

// --- GEMINI (Using OpenAI Compat or Rest if simpler, strictly for demo purposes here) ---
async function runGemini(apiKey: string, system: string, prompt: string) {
    // Google GenAI often supports OpenAI compat now, but SDK is preferred.
    // For this environment without extra SDKs, we might warn user.
    console.log("⚠️  Native Gemini SDK not loaded. Attempting via HTTP REST (generativelanguage.googleapis.com)...");

    // Simplified text-only fallback for Gemini REST
    try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-pro:generateContent?key=${apiKey}`;
        const body = {
            contents: [
                { role: "user", parts: [{ text: system + "\n\n" + prompt }] }
            ]
        };
        const res = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body)
        });
        const data = await res.json() as any;
        if (data.error) throw new Error(data.error.message);

        const text = data.candidates?.[0]?.content?.parts?.[0]?.text || "(No response)";
        console.log(`\n💬 ${text}`);
    } catch (e: any) {
        console.error("Gemini Error:", e.message);
    }
}

// --- OPENAI / KIMI ---
async function runOpenAICompatible(apiKey: string, system: string, prompt: string, provider: string) {
    const baseUrl = provider === "kimi" ? "https://api.moonshot.cn/v1" : "https://api.openai.com/v1";
    const model = provider === "kimi" ? (process.env.KIMI_MODEL || "moonshot-v1-8k") : "gpt-4-turbo-preview";

    console.log(`Connecting to ${provider} (${model})...`);

    // Simple text loop for now (Tool calling requires more complex JSON handling for OpenAI spec vs Claude)
    // We will just invoke one turn.
    try {
        const res = await fetch(`${baseUrl}/chat/completions`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${apiKey}`
            },
            body: JSON.stringify({
                model: model,
                messages: [
                    { role: "system", content: system },
                    { role: "user", content: prompt }
                ]
            })
        });
        const data = await res.json() as any;
        if (data.error) throw new Error(data.error.message);
        console.log(`\n💬 ${data.choices[0].message.content}`);
    } catch (e: any) {
        console.error("API Error:", e.message);
    }
}

async function executeTool(name: string, input: any): Promise<string> {
    console.log(`\n🛠️  Tool: ${name}`);
    try {
        if (name === "run_command") {
            const cmd = input.command;
            console.log(`   > ${cmd}`);
            const { stdout, stderr } = await execAsync(cmd);
            let out = stdout + (stderr ? `\nSTDERR:\n${stderr}` : "");
            if (out.length > 20000) out = out.substring(0, 20000) + "...(truncated)";
            return out || "(no output)";
        }
        else if (name === "verify_evidence") {
            const cmd = input.command;
            console.log(`   🔎 Verifying: ${cmd}`);
            try {
                const { stdout, stderr } = await execAsync(cmd);
                const output = (stdout + "\n" + stderr).trim() || "(no output)";

                // Return structured evidence JSON string
                return JSON.stringify({
                    evidence: {
                        request: cmd,
                        response: output.length > 5000 ? output.substring(0, 5000) + "...(truncated)" : output,
                        poc: cmd
                    }
                }, null, 2);
            } catch (err: any) {
                return JSON.stringify({ error: err.message });
            }
        }
        else if (name === "report_finding") {
            const finding = await saveFinding(input);
            console.log(`   ✅ Saved Finding: ${finding.title}`);
            return `Finding ID: ${finding.id}`;
        }
    } catch (e: any) {
        console.error(`   ❌ Failed: ${e.message}`);
        return `Error: ${e.message}`;
    }
    return "Unknown tool";
}

async function saveFinding(data: any) {
    let assessment = await prisma.assessment.findFirst({
        where: { target: data.target, status: "IN_PROGRESS" },
        orderBy: { createdAt: 'desc' }
    });
    if (!assessment) {
        const org = await prisma.organization.findFirst({ where: { slug: "default" } });
        if (!org) throw new Error("Default org not found");
        assessment = await prisma.assessment.create({
            data: {
                target: data.target,
                name: `CLI Assessment: ${data.target}`,
                type: "VAPT",
                status: "IN_PROGRESS",
                organizationId: org.id,
                sourceType: "cli-agent"
            }
        });
    }
    const finding = await prisma.finding.create({
        data: {
            assessmentId: assessment.id,
            title: data.title,
            description: data.description,
            severity: data.severity,
            asset: data.target,
            status: "OPEN",
            triageStatus: "CONFIRMED",
            category: "tygr-cli",
            revalidationStatus: "PENDING",
            evidence: data.evidence, // Store structured evidence directly
            remediation: data.remediation
        }
    });
    await prisma.feedItem.create({
        data: {
            assessmentId: assessment.id,
            type: "VULNERABILITY_FOUND",
            title: `New Finding: ${data.title}`,
            description: `Tygr Agent discovered ${data.severity} vulnerability on ${data.target}`,
            impact: data.severity
        }
    });
    return finding;
}

// Legacy
async function handleStatus() {
    console.log("Status: OK");
}

main().catch(console.error);
