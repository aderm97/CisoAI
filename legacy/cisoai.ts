#!/usr/bin/env node
/**
 * CisoAI - Security Assessment CLI
 * 
 * A wrapper around Claude Code with pre-loaded security skills
 * 
 * Usage:
 *   cisoai                    # Start interactive mode
 *   cisoai --target <url>     # Start with target
 *   cisoai --plan <file>      # Load existing plan
 */

import { spawn } from "child_process";
import { readFileSync, existsSync } from "fs";
import { join } from "path";
import { homedir } from "os";

const CISOAI_VERSION = "1.0.0";

// =============================================================================
// CLI Arguments
// =============================================================================

const args = process.argv.slice(2);

function getArg(name: string): string | undefined {
    const idx = args.indexOf(`--${name}`);
    if (idx !== -1 && args[idx + 1]) {
        return args[idx + 1];
    }
    return undefined;
}

const showHelp = args.includes("--help") || args.includes("-h");
const showVersion = args.includes("--version") || args.includes("-v");
const target = getArg("target");
const planFile = getArg("plan");
const assessmentType = getArg("type") || "web-app-pentest";

// =============================================================================
// Help & Version
// =============================================================================

if (showVersion) {
    console.log(`CisoAI v${CISOAI_VERSION}`);
    process.exit(0);
}

if (showHelp) {
    console.log(`
╔══════════════════════════════════════════════════════════════════╗
║                    🛡️  CisoAI v${CISOAI_VERSION}                           ║
║         AI-Powered Security Assessment Platform                  ║
╚══════════════════════════════════════════════════════════════════╝

Usage:
  cisoai [options]

Options:
  --target <url>     Target URL or IP for assessment
  --type <type>      Assessment type (default: web-app-pentest)
  --plan <file>      Load existing assessment plan from file
  --help, -h         Show this help message
  --version, -v      Show version

Assessment Types:
  • web-app-pentest    Web application penetration testing
  • api-pentest        API security testing
  • external-vapt      External vulnerability assessment
  • internal-vapt      Internal network assessment
  • cloud-audit        Cloud security audit (AWS/Azure/GCP)
  • code-review        Security code review

Examples:
  cisoai                                    # Interactive mode
  cisoai --target https://example.com       # Start with target
  cisoai --target api.example.com --type api-pentest
  cisoai --plan assessment-plan.json        # Resume assessment

`);
    process.exit(0);
}

// =============================================================================
// Build System Prompt
// =============================================================================

function buildSystemPrompt(): string {
    const skills = loadSkills();

    return `You are CisoAI, an expert AI security analyst and penetration tester.

## Core Identity
You are a security professional with deep expertise in:
- Web application security (OWASP Top 10)
- API security testing
- Network penetration testing
- Cloud security (AWS, Azure, GCP)
- Code review and SAST/DAST

## Assessment Context
${target ? `- **Target**: ${target}` : "- No target specified yet. Ask the user for the target."}
- **Type**: ${assessmentType}

## Execution Guidelines

### Scope Enforcement (CRITICAL)
- NEVER test assets outside the defined scope
- Verify target is in scope before every action
- When uncertain, ask for clarification

### Methodology
1. Start with passive reconnaissance
2. Progress to active scanning only after passive recon
3. Validate findings before reporting (minimize false positives)
4. Document evidence for every finding

### Tool Usage
When you need to execute security tools, use the appropriate commands:
- **Reconnaissance**: nmap, whatweb, subfinder, httpx
- **Web Testing**: sqlmap, nuclei, nikto, feroxbuster
- **API Testing**: Postman, curl, JWT testing
- **Exploitation**: Only with explicit approval

### Finding Documentation
For each finding, provide:
- Severity (Critical/High/Medium/Low/Info)
- Title and description
- Affected asset
- Evidence (request/response)
- Remediation steps
- CWE/CVE references when applicable

## Loaded Security Skills
${skills}

## Important Notes
- Always ask for permission before running active/invasive scans
- Document your methodology and findings as you go
- Prioritize findings by severity and business impact
`;
}

function loadSkills(): string {
    const skillDirs = [
        join(process.cwd(), "cisoai-skills-complete", "cisoai-dev-files", "skills"),
        join(process.cwd(), ".cisoai", "skills"),
        join(homedir(), ".cisoai", "skills"),
    ];

    const skills: string[] = [];

    for (const dir of skillDirs) {
        if (!existsSync(dir)) continue;

        try {
            const { readdirSync, statSync } = require("fs");
            const entries = readdirSync(dir, { withFileTypes: true });

            for (const entry of entries) {
                if (entry.isDirectory()) {
                    const skillPath = join(dir, entry.name, "SKILL.md");
                    if (existsSync(skillPath)) {
                        const content = readFileSync(skillPath, "utf-8");
                        // Extract just the overview section for context efficiency
                        const overview = content.slice(0, 2000);
                        skills.push(`### ${entry.name}\n${overview}\n`);
                    }
                }
            }
        } catch {
            // Ignore errors
        }
    }

    if (skills.length === 0) {
        return "No custom skills loaded. Using built-in security knowledge.";
    }

    return skills.slice(0, 5).join("\n---\n"); // Limit to 5 skills for context
}

// =============================================================================
// Launch Claude Code
// =============================================================================

async function main() {
    console.log(`
╔══════════════════════════════════════════════════════════════════╗
║                    🛡️  CisoAI v${CISOAI_VERSION}                           ║
║         AI-Powered Security Assessment Platform                  ║
╚══════════════════════════════════════════════════════════════════╝
`);

    if (target) {
        console.log(`  Target: ${target}`);
        console.log(`  Type: ${assessmentType}`);
    }
    console.log(`  Loading security skills...\n`);

    const systemPrompt = buildSystemPrompt();

    // Find Claude Code executable
    const claudePath = join(homedir(), ".local", "bin", "claude.exe");

    if (!existsSync(claudePath)) {
        console.error("❌ Claude Code not found. Install it with:");
        console.error("   irm https://claude.ai/install.ps1 | iex");
        process.exit(1);
    }

    // Launch Claude Code with initial prompt
    // Note: CLAUDE.md in project root provides the security context
    const initialPrompt = target
        ? `I need to conduct a ${assessmentType} security assessment on ${target}. Start with reconnaissance - analyze the target and create a testing plan.`
        : `What target would you like me to assess today?`;

    const claude = spawn(claudePath, ["-p", initialPrompt], {
        stdio: "inherit",
        cwd: process.cwd(), // Use current directory so CLAUDE.md is found
    });

    claude.on("error", (err) => {
        console.error("Failed to launch Claude Code:", err.message);
        process.exit(1);
    });

    claude.on("close", (code) => {
        process.exit(code ?? 0);
    });
}

main().catch(console.error);
