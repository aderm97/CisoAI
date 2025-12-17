/**
 * ============================================================================
 * CISOai Skills & Assessment System - Combined Source Files
 * ============================================================================
 * 
 * This file combines all the key components:
 * 1. skills.ts - Skill registry and selection (up to 8 per task)
 * 2. planner.ts - AI-powered assessment planning
 * 3. agent-loop.ts - Agent-in-the-loop execution
 * 4. provider.ts - Claude API with prompt caching
 * 5. assessment.ts - REST API routes
 * 
 * Key Features:
 * - Up to 8 skills loaded per assessment (Claude API limit)
 * - Prompt caching for 90% cost reduction
 * - Human approval for high-risk actions
 * - Assessment types: external/internal VAPT, web/api/mobile/desktop,
 *   cloud, code-review, red-team, compliance, threat-model
 */


// ============================================================================
// FILE: skills.ts
// ============================================================================

/**
 * CISOai Skill System
 * 
 * Implements Claude's Agent Skills API pattern with:
 * - Up to 8 skills per request (Claude API limit)
 * - Prompt caching for cost/latency reduction (90% cost savings)
 * - Assessment-specific skill loading
 * - Custom security skills for all assessment types
 */

import { readFile, readdir, stat } from "fs/promises";
import { join, basename, relative } from "path";
import { parse as parseYaml } from "yaml";

// =============================================================================
// Types
// =============================================================================

export interface Skill {
  id: string;
  displayTitle: string;
  description: string;
  category: SkillCategory;
  tags: string[];
  source: "anthropic" | "custom";
  version: string;
  
  /** SKILL.md content */
  skillContent: string;
  
  /** Supporting files */
  files: SkillFile[];
  
  /** Required skills */
  requires?: string[];
  
  /** Estimated token count */
  tokenEstimate: number;
}

export interface SkillFile {
  path: string;
  content: string;
  mimeType: string;
}

export type SkillCategory =
  | "external-pentest"
  | "internal-pentest"
  | "web-application"
  | "api-security"
  | "mobile-security"
  | "desktop-security"
  | "cloud-security"
  | "code-review"
  | "compliance"
  | "red-team"
  | "osint"
  | "social-engineering"
  | "wireless"
  | "iot-ot"
  | "reporting";

export interface SkillSelection {
  skill: Skill;
  score: number;
  reason: string;
}

export interface AssessmentContext {
  type: AssessmentType;
  target: string;
  scope: string[];
  methodology?: string;
  compliance?: string[];
  constraints?: string[];
}

export type AssessmentType =
  | "external-vapt"
  | "internal-vapt"
  | "web-app-pentest"
  | "api-pentest"
  | "mobile-pentest"
  | "desktop-pentest"
  | "cloud-audit"
  | "code-review"
  | "red-team"
  | "compliance-audit"
  | "threat-model";

// =============================================================================
// Skill Registry
// =============================================================================

export namespace Skills {
  const registry = new Map<string, Skill>();
  const categoryIndex = new Map<SkillCategory, Set<string>>();
  const tagIndex = new Map<string, Set<string>>();

  // Assessment type to skill category mapping (max 8 skills)
  const ASSESSMENT_SKILL_MAP: Record<AssessmentType, SkillCategory[]> = {
    "external-vapt": ["external-pentest", "osint", "web-application", "api-security", "reporting"],
    "internal-vapt": ["internal-pentest", "wireless", "osint", "reporting"],
    "web-app-pentest": ["web-application", "api-security", "code-review", "osint", "reporting"],
    "api-pentest": ["api-security", "web-application", "code-review", "reporting"],
    "mobile-pentest": ["mobile-security", "api-security", "code-review", "osint", "reporting"],
    "desktop-pentest": ["desktop-security", "code-review", "reporting"],
    "cloud-audit": ["cloud-security", "compliance", "code-review", "reporting"],
    "code-review": ["code-review", "web-application", "api-security", "mobile-security"],
    "red-team": ["external-pentest", "internal-pentest", "social-engineering", "osint", "wireless"],
    "compliance-audit": ["compliance", "cloud-security", "code-review", "reporting"],
    "threat-model": ["code-review", "cloud-security", "api-security", "web-application"],
  };

  /**
   * Initialize and load all skills
   */
  export async function init(): Promise<void> {
    await loadFromDirectory(join(process.cwd(), ".cisoai", "skills"));
    
    const globalDir = join(
      process.env.XDG_CONFIG_HOME ?? join(require("os").homedir(), ".config"),
      "cisoai",
      "skills"
    );
    await loadFromDirectory(globalDir);

    await loadBuiltinSkills();
    console.log(`📚 Loaded ${registry.size} security skills`);
  }

  async function loadFromDirectory(dir: string): Promise<void> {
    try {
      const entries = await readdir(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isDirectory()) {
          const skillDir = join(dir, entry.name);
          const skillMdPath = join(skillDir, "SKILL.md");
          try {
            await stat(skillMdPath);
            await loadSkillFromDirectory(skillDir);
          } catch { /* No SKILL.md */ }
        }
      }
    } catch (err: any) {
      if (err.code !== "ENOENT") {
        console.warn(`Failed to load skills from ${dir}:`, err.message);
      }
    }
  }

  async function loadSkillFromDirectory(dir: string): Promise<void> {
    try {
      const skillMdContent = await readFile(join(dir, "SKILL.md"), "utf-8");
      const { frontmatter, body } = parseMarkdownWithFrontmatter(skillMdContent);

      if (!frontmatter.name) return;

      const files = await loadSkillFiles(dir);
      const skill: Skill = {
        id: `skill_${frontmatter.name.toLowerCase().replace(/[^a-z0-9]/g, "-")}`,
        displayTitle: frontmatter.display_title ?? frontmatter.name,
        description: frontmatter.description ?? "",
        category: frontmatter.category ?? "web-application",
        tags: frontmatter.tags ?? [],
        source: "custom",
        version: Date.now().toString(),
        skillContent: body.trim(),
        files,
        requires: frontmatter.requires,
        tokenEstimate: estimateTokens(body + files.map(f => f.content).join("\n")),
      };
      register(skill);
    } catch (err: any) {
      console.warn(`Failed to load skill from ${dir}:`, err.message);
    }
  }

  async function loadSkillFiles(dir: string): Promise<SkillFile[]> {
    const files: SkillFile[] = [];
    async function walkDir(currentDir: string): Promise<void> {
      const entries = await readdir(currentDir, { withFileTypes: true });
      for (const entry of entries) {
        const fullPath = join(currentDir, entry.name);
        if (entry.isDirectory()) {
          await walkDir(fullPath);
        } else if (entry.isFile()) {
          const content = await readFile(fullPath, "utf-8");
          files.push({
            path: relative(dir, fullPath),
            content,
            mimeType: getMimeType(entry.name),
          });
        }
      }
    }
    await walkDir(dir);
    return files;
  }

  function parseMarkdownWithFrontmatter(content: string): { frontmatter: any; body: string } {
    const match = content.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
    if (!match) return { frontmatter: {}, body: content };
    return { frontmatter: parseYaml(match[1]), body: match[2] };
  }

  export function register(skill: Skill): void {
    registry.set(skill.id, skill);
    if (!categoryIndex.has(skill.category)) categoryIndex.set(skill.category, new Set());
    categoryIndex.get(skill.category)!.add(skill.id);
    for (const tag of skill.tags) {
      if (!tagIndex.has(tag)) tagIndex.set(tag, new Set());
      tagIndex.get(tag)!.add(skill.id);
    }
  }

  export function get(id: string): Skill | undefined {
    return registry.get(id);
  }

  export function list(): Skill[] {
    return Array.from(registry.values());
  }

  export function byCategory(category: SkillCategory): Skill[] {
    const ids = categoryIndex.get(category);
    if (!ids) return [];
    return Array.from(ids).map((id) => registry.get(id)!).filter(Boolean);
  }

  /**
   * Select best skills for an assessment (max 8 per Claude API)
   */
  export function selectForAssessment(
    context: AssessmentContext,
    maxSkills: number = 8
  ): SkillSelection[] {
    const targetCategories = ASSESSMENT_SKILL_MAP[context.type] ?? [];
    const selections: SkillSelection[] = [];
    const taskDescription = [
      context.type, context.target, ...context.scope,
      context.methodology ?? "", ...(context.compliance ?? []), ...(context.constraints ?? [])
    ].join(" ").toLowerCase();

    for (const skill of registry.values()) {
      let score = 0;
      const reasons: string[] = [];

      // Category match (highest priority)
      if (targetCategories.includes(skill.category)) {
        score += 20;
        reasons.push(`category: ${skill.category}`);
      }

      // Tag matching
      const taskWords = taskDescription.split(/\s+/);
      for (const tag of skill.tags) {
        if (taskWords.some(w => w.includes(tag.toLowerCase()))) {
          score += 5;
          reasons.push(`tag: ${tag}`);
        }
      }

      // Compliance matching
      if (context.compliance) {
        for (const framework of context.compliance) {
          if (skill.skillContent.toLowerCase().includes(framework.toLowerCase())) {
            score += 10;
            reasons.push(`compliance: ${framework}`);
          }
        }
      }

      if (score > 0) {
        selections.push({ skill, score, reason: reasons.join(", ") || "relevance" });
      }
    }

    return selections.sort((a, b) => b.score - a.score).slice(0, maxSkills);
  }

  /**
   * Build system prompt from selected skills with cache control markers
   */
  export function buildCachedSystemPrompt(skills: Skill[], basePrompt?: string): {
    prompt: string;
    cacheBreakpoints: number[];
  } {
    const sections: string[] = [];
    const cacheBreakpoints: number[] = [];

    if (basePrompt) {
      sections.push(basePrompt);
      cacheBreakpoints.push(sections.join("\n").length);
    }

    if (skills.length > 0) {
      sections.push("\n## Loaded Security Skills\n");
      
      for (const skill of skills) {
        sections.push(`### ${skill.displayTitle}\n`);
        sections.push(skill.skillContent);
        sections.push("");
        
        // Add cache breakpoint after each major skill (up to 4 breakpoints)
        if (cacheBreakpoints.length < 4) {
          cacheBreakpoints.push(sections.join("\n").length);
        }
      }
    }

    return {
      prompt: sections.join("\n"),
      cacheBreakpoints,
    };
  }

  function estimateTokens(text: string): number {
    return Math.ceil(text.length / 4);
  }

  function getMimeType(filename: string): string {
    const ext = filename.split(".").pop()?.toLowerCase();
    const mimeTypes: Record<string, string> = {
      md: "text/markdown", py: "text/x-python", ts: "text/typescript",
      js: "text/javascript", json: "application/json", yaml: "text/yaml",
      yml: "text/yaml", sh: "text/x-shellscript", txt: "text/plain",
    };
    return mimeTypes[ext ?? ""] ?? "text/plain";
  }

  // ===========================================================================
  // Built-in Security Skills
  // ===========================================================================

  async function loadBuiltinSkills(): Promise<void> {
    const builtins: Array<{
      id: string;
      displayTitle: string;
      description: string;
      category: SkillCategory;
      tags: string[];
      skillContent: string;
    }> = [
      {
        id: "skill_external-pentest",
        displayTitle: "External Penetration Testing",
        description: "External network and perimeter security assessment",
        category: "external-pentest",
        tags: ["nmap", "masscan", "shodan", "perimeter", "external", "reconnaissance"],
        skillContent: EXTERNAL_PENTEST_SKILL,
      },
      {
        id: "skill_internal-pentest",
        displayTitle: "Internal Penetration Testing",
        description: "Internal network and Active Directory testing",
        category: "internal-pentest",
        tags: ["bloodhound", "crackmapexec", "responder", "ad", "lateral-movement"],
        skillContent: INTERNAL_PENTEST_SKILL,
      },
      {
        id: "skill_web-application",
        displayTitle: "Web Application Testing",
        description: "OWASP-based web application security testing",
        category: "web-application",
        tags: ["owasp", "burp", "sqlmap", "xss", "injection", "authentication"],
        skillContent: WEB_APPLICATION_SKILL,
      },
      {
        id: "skill_api-security",
        displayTitle: "API Security Testing",
        description: "REST, GraphQL, and API security assessment",
        category: "api-security",
        tags: ["api", "rest", "graphql", "swagger", "oauth", "jwt"],
        skillContent: API_SECURITY_SKILL,
      },
      {
        id: "skill_mobile-security",
        displayTitle: "Mobile Security Testing",
        description: "iOS and Android application security assessment",
        category: "mobile-security",
        tags: ["ios", "android", "mobile", "frida", "objection", "apk"],
        skillContent: MOBILE_SECURITY_SKILL,
      },
      {
        id: "skill_desktop-security",
        displayTitle: "Desktop Application Testing",
        description: "Windows, macOS, Linux application security",
        category: "desktop-security",
        tags: ["windows", "macos", "linux", "binary", "reverse-engineering"],
        skillContent: DESKTOP_SECURITY_SKILL,
      },
      {
        id: "skill_cloud-security",
        displayTitle: "Cloud Security Assessment",
        description: "AWS, Azure, GCP security configuration review",
        category: "cloud-security",
        tags: ["aws", "azure", "gcp", "iam", "s3", "kubernetes"],
        skillContent: CLOUD_SECURITY_SKILL,
      },
      {
        id: "skill_code-review",
        displayTitle: "Security Code Review",
        description: "Source code security analysis and SAST",
        category: "code-review",
        tags: ["sast", "code", "semgrep", "codeql", "vulnerabilities"],
        skillContent: CODE_REVIEW_SKILL,
      },
      {
        id: "skill_compliance",
        displayTitle: "Compliance Assessment",
        description: "PCI-DSS, ISO 27001, SOC2, HIPAA compliance",
        category: "compliance",
        tags: ["pci-dss", "iso27001", "soc2", "hipaa", "gdpr"],
        skillContent: COMPLIANCE_SKILL,
      },
      {
        id: "skill_osint",
        displayTitle: "OSINT Reconnaissance",
        description: "Open source intelligence gathering",
        category: "osint",
        tags: ["osint", "recon", "shodan", "censys", "subdomain"],
        skillContent: OSINT_SKILL,
      },
      {
        id: "skill_reporting",
        displayTitle: "Security Reporting",
        description: "Professional security report generation",
        category: "reporting",
        tags: ["report", "executive", "technical", "findings"],
        skillContent: REPORTING_SKILL,
      },
    ];

    for (const config of builtins) {
      register({
        ...config,
        source: "anthropic",
        version: "20251216",
        files: [],
        tokenEstimate: estimateTokens(config.skillContent),
      });
    }
  }
}

// =============================================================================
// Skill Content Templates
// =============================================================================

const EXTERNAL_PENTEST_SKILL = `## External Penetration Testing

### Phase 1: OSINT & Reconnaissance
- Subdomain enumeration: subfinder, amass, assetfinder
- DNS analysis: dnsenum, dnsrecon  
- Certificate transparency logs
- Shodan/Censys passive recon

### Phase 2: Active Scanning
\`\`\`bash
# Host discovery
nmap -sn -PE -PP -PM -PS21,22,23,25,80,443,3389 <target>

# Full port scan with service detection
nmap -sS -sV -sC -p- -T4 --min-rate=1000 <target>

# UDP top ports
nmap -sU --top-ports 100 -T4 <target>
\`\`\`

### Phase 3: Vulnerability Assessment
- CVE checking against discovered versions
- Default credential testing
- SSL/TLS configuration review
- Web application fingerprinting

### Phase 4: Exploitation
- Prioritize by CVSS score
- Test authentication bypasses
- Exploit misconfigured services

### Tools: nmap, masscan, nuclei, nikto, searchsploit`;

const INTERNAL_PENTEST_SKILL = `## Internal Penetration Testing

### Phase 1: Network Discovery
\`\`\`bash
# ARP scan
arp-scan -l

# SMB enumeration
crackmapexec smb <network>/24
\`\`\`

### Phase 2: Active Directory
\`\`\`bash
# BloodHound collection
bloodhound-python -d <domain> -u <user> -p <pass> -c all

# Kerberoasting
GetUserSPNs.py <domain>/<user>:<pass> -dc-ip <dc> -request
\`\`\`

### Phase 3: Credential Attacks
- LLMNR/NBT-NS poisoning (Responder)
- Kerberoasting, AS-REP roasting
- Password spraying
- Hash relay attacks

### Phase 4: Lateral Movement
- Pass-the-hash
- Golden/Silver ticket
- DCSync attack

### Tools: BloodHound, Rubeus, Mimikatz, CrackMapExec, Impacket`;

const WEB_APPLICATION_SKILL = `## Web Application Security (OWASP Top 10)

### A01: Broken Access Control
- IDOR, privilege escalation, path traversal

### A02: Cryptographic Failures  
- Weak encryption, exposed sensitive data

### A03: Injection
- SQL, Command, XSS, LDAP, Template injection

### A04: Insecure Design
- Business logic flaws, missing threat modeling

### A05: Security Misconfiguration
- Default credentials, verbose errors, missing headers

### Testing Workflow
1. Spider/crawl application
2. Identify entry points
3. Test authentication/authorization
4. Input validation testing
5. Session management review
6. Business logic testing

### Tools: Burp Suite, sqlmap, XSStrike, ffuf, nuclei`;

const API_SECURITY_SKILL = `## API Security Testing

### Authentication Issues
- API key exposure in URLs/headers
- JWT vulnerabilities (alg:none, weak secrets)
- OAuth misconfigurations
- Broken object-level authorization (BOLA)

### Input Validation
- Mass assignment
- SQL/NoSQL injection
- GraphQL injection
- Parameter pollution

### GraphQL Specific
\`\`\`graphql
# Introspection
{__schema{types{name,fields{name}}}}

# Batching attacks
[{query:"..."},{query:"..."}]
\`\`\`

### Rate Limiting
- Bypass techniques
- Resource exhaustion

### Tools: Postman, Burp Suite, GraphQL Voyager, Kiterunner`;

const MOBILE_SECURITY_SKILL = `## Mobile Application Security

### iOS Testing
\`\`\`bash
# Binary analysis
otool -L Payload/App.app/App
strings Payload/App.app/App | grep -i "api\\|key"

# Frida injection
frida -U -f com.app -l script.js

# SSL pinning bypass
objection -g "App" explore
ios sslpinning disable
\`\`\`

### Android Testing
\`\`\`bash
# Decompile
apktool d app.apk
jadx app.apk -d output/

# Search secrets
grep -r "api_key\\|secret" output/

# Frida bypass
frida -U -f com.app -l bypass.js
\`\`\`

### Checklist
1. Data storage security
2. Network security (SSL pinning)
3. Authentication mechanisms
4. Cryptographic implementations
5. Reverse engineering protections

### Tools: Frida, Objection, MobSF, jadx, apktool`;

const DESKTOP_SECURITY_SKILL = `## Desktop Application Security

### Windows
\`\`\`powershell
# Check DEP/ASLR
Get-ProcessMitigation -Name app.exe

# Strings analysis
strings64.exe app.exe | findstr /i "password api"
\`\`\`

### Electron Apps
\`\`\`bash
# Extract ASAR
npx asar extract app.asar extracted/

# Analyze for secrets
grep -r "password\\|secret" extracted/
\`\`\`

### Testing Areas
1. Memory security (sensitive data exposure)
2. File operations (path traversal, DLL hijacking)
3. IPC/RPC (named pipes, COM)
4. Cryptography (hardcoded keys)

### Tools: Ghidra, IDA Pro, x64dbg, Process Monitor`;

const CLOUD_SECURITY_SKILL = `## Cloud Security Assessment

### AWS
\`\`\`bash
# IAM review
aws iam list-policies --scope Local
aws iam get-policy-version --policy-arn <arn> --version-id <v>

# S3 security
aws s3api get-bucket-acl --bucket <n>
aws s3api get-public-access-block --bucket <n>
\`\`\`

### Common Issues
- Overly permissive IAM roles
- Public S3 buckets
- Unencrypted data at rest
- Missing CloudTrail logging
- Exposed EC2 user data credentials

### Azure: RBAC, Storage accounts, Key Vault, NSGs
### GCP: IAM, Storage buckets, Service accounts

### Tools: ScoutSuite, Prowler, Steampipe, CloudSploit`;

const CODE_REVIEW_SKILL = `## Security Code Review

### Injection Patterns
\`\`\`javascript
// SQL Injection
query = "SELECT * FROM users WHERE id = " + userId;

// Command Injection
exec("ls " + userInput);

// XSS
element.innerHTML = userContent;
\`\`\`

### Language-Specific
**JavaScript**: eval(), prototype pollution, path.join() with user input
**Python**: pickle.loads(), yaml.load() without SafeLoader, shell=True
**Java**: ObjectInputStream, XXE, LDAP injection

### Focus Areas
1. Input validation at boundaries
2. Authentication/authorization logic
3. Cryptographic implementations
4. Session management
5. Error handling (info leakage)

### Tools: Semgrep, CodeQL, Bandit, ESLint security plugins`;

const COMPLIANCE_SKILL = `## Compliance Assessment

### PCI DSS 4.0
1. Network security controls
2. Secure configurations
3. Protect stored account data
4. Strong cryptography for CHD
5. Malware protection
6. Secure development
7. Access control
8. Authentication
9. Physical security
10. Logging and monitoring
11. Security testing
12. Security policies

### ISO 27001 Domains
A.5-A.18: Policies, Organization, HR, Assets, Access, Crypto, Physical, Operations, Communications, Development, Suppliers, Incidents, Continuity, Compliance

### SOC 2 Principles
Security, Availability, Processing Integrity, Confidentiality, Privacy

### Approach
1. Scope definition → 2. Control mapping → 3. Evidence collection → 4. Gap analysis → 5. Remediation → 6. Validation`;

const OSINT_SKILL = `## OSINT Reconnaissance

### Subdomain Enumeration
\`\`\`bash
subfinder -d target.com -silent
amass enum -passive -d target.com
curl "https://crt.sh/?q=%.target.com&output=json" | jq '.[].name_value'
\`\`\`

### Email Discovery
\`\`\`bash
theHarvester -d target.com -l 500 -b all
\`\`\`

### Infrastructure
\`\`\`bash
shodan search "hostname:target.com"
shodan search "ssl.cert.subject.cn:target.com"
\`\`\`

### Data Sources
- Certificate transparency
- DNS records (MX, TXT, SPF)
- WHOIS historical
- Wayback Machine
- GitHub repositories
- LinkedIn profiles
- Job postings`;

const REPORTING_SKILL = `## Security Report Generation

### Executive Summary
- Assessment overview (type, period, scope)
- Key findings by severity
- Overall risk rating
- Top 3 recommendations

### Finding Template
\`\`\`
Title: [Vulnerability Name]
Severity: Critical/High/Medium/Low
CVSS: X.X (Vector)
CWE: CWE-XXX

Description: [Technical details]
Affected: [Systems/URLs]
Evidence: [Screenshots, requests]
Impact: [Business/technical]
Remediation: [Step-by-step fix]
References: [CVE, vendor docs]
\`\`\`

### Severity Ratings
- **Critical** (9.0-10.0): Immediate exploitation
- **High** (7.0-8.9): Urgent remediation
- **Medium** (4.0-6.9): Planned remediation
- **Low** (0.1-3.9): Best practice`;

export default Skills;


// ============================================================================
// FILE: planner.ts
// ============================================================================

/**
 * CISOai Planning System
 * 
 * AI-powered task planning with:
 * - Skill-based assessment planning
 * - Phase-based execution
 * - Prompt caching for efficiency
 * - Agent-in-the-loop execution
 */

import Anthropic from "@anthropic-ai/sdk";
import { randomUUID } from "crypto";
import { Skills, type Skill, type SkillSelection, type AssessmentContext, type AssessmentType } from "./skills";
import { Bus, Events } from "../bus/bus";

// =============================================================================
// Types
// =============================================================================

export interface ExecutionPlan {
  id: string;
  objective: AssessmentObjective;
  phases: PlanPhase[];
  selectedSkills: SkillSelection[];
  estimatedDuration: string;
  riskLevel: "low" | "medium" | "high";
  status: "draft" | "approved" | "in_progress" | "completed" | "failed";
  createdAt: string;
  updatedAt: string;
}

export interface AssessmentObjective {
  type: AssessmentType;
  target: string;
  scope: string[];
  constraints?: string[];
  compliance?: string[];
  methodology?: string;
  priority?: "speed" | "thoroughness" | "stealth";
}

export interface PlanPhase {
  id: string;
  name: string;
  description: string;
  tasks: PlanTask[];
  dependencies: string[];
  status: "pending" | "in_progress" | "completed" | "skipped" | "failed";
  startedAt?: string;
  completedAt?: string;
}

export interface PlanTask {
  id: string;
  name: string;
  description: string;
  toolName?: string;
  toolArgs?: Record<string, unknown>;
  skillId?: string;
  expectedOutput: string;
  validationCriteria: string[];
  status: "pending" | "in_progress" | "completed" | "failed";
  result?: TaskResult;
}

export interface TaskResult {
  success: boolean;
  output: unknown;
  findings: Finding[];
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

// =============================================================================
// Planner
// =============================================================================

export namespace Planner {
  let anthropic: Anthropic | null = null;

  export function init() {
    anthropic = new Anthropic();
  }

  /**
   * Create an execution plan for an assessment
   */
  export async function createPlan(
    sessionId: string,
    objective: AssessmentObjective
  ): Promise<ExecutionPlan> {
    if (!anthropic) init();

    Bus.publish(Events.AGENT_THINKING, {
      sessionId,
      message: "Analyzing assessment objective and selecting skills...",
    });

    // Step 1: Select relevant skills (max 8)
    const context: AssessmentContext = {
      type: objective.type,
      target: objective.target,
      scope: objective.scope,
      methodology: objective.methodology,
      compliance: objective.compliance,
      constraints: objective.constraints,
    };

    const selectedSkills = Skills.selectForAssessment(context, 8);
    
    Bus.publish(Events.AGENT_THINKING, {
      sessionId,
      message: `Selected ${selectedSkills.length} skills: ${selectedSkills.map(s => s.skill.displayTitle).join(", ")}`,
    });

    // Step 2: Build system prompt with cache control
    const { prompt: systemPrompt, cacheBreakpoints } = Skills.buildCachedSystemPrompt(
      selectedSkills.map(s => s.skill),
      PLANNER_BASE_PROMPT
    );

    // Step 3: Generate plan using AI with prompt caching
    const userPrompt = buildPlannerUserPrompt(objective, selectedSkills);

    const response = await anthropic!.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 8192,
      system: [
        {
          type: "text",
          text: systemPrompt,
          cache_control: { type: "ephemeral" },
        },
      ],
      messages: [{ role: "user", content: userPrompt }],
      temperature: 0.3,
    });

    // Step 4: Parse the plan
    const planContent = response.content[0];
    if (planContent.type !== "text") {
      throw new Error("Unexpected response type");
    }

    const plan = parsePlanFromResponse(planContent.text, objective, selectedSkills);

    Bus.publish(Events.AGENT_THINKING, {
      sessionId,
      message: `Created plan with ${plan.phases.length} phases`,
    });

    // Log cache usage
    const usage = response.usage as any;
    if (usage.cache_creation_input_tokens || usage.cache_read_input_tokens) {
      console.log(`📦 Cache: created=${usage.cache_creation_input_tokens ?? 0}, read=${usage.cache_read_input_tokens ?? 0}`);
    }

    return plan;
  }

  /**
   * Parse AI response into structured plan
   */
  function parsePlanFromResponse(
    text: string,
    objective: AssessmentObjective,
    selectedSkills: SkillSelection[]
  ): ExecutionPlan {
    // Try to extract JSON from response
    const jsonMatch = text.match(/```json\s*([\s\S]*?)\s*```/);
    
    let phases: PlanPhase[] = [];
    
    if (jsonMatch) {
      try {
        const parsed = JSON.parse(jsonMatch[1]);
        phases = parsed.phases ?? [];
      } catch {
        // Fall back to default phases
        phases = createDefaultPhases(objective);
      }
    } else {
      phases = createDefaultPhases(objective);
    }

    return {
      id: randomUUID(),
      objective,
      phases,
      selectedSkills,
      estimatedDuration: estimateDuration(phases),
      riskLevel: assessRiskLevel(objective),
      status: "draft",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  }

  /**
   * Create default phases based on assessment type
   */
  function createDefaultPhases(objective: AssessmentObjective): PlanPhase[] {
    const phaseTemplates: Record<AssessmentType, string[]> = {
      "external-vapt": ["Reconnaissance", "Scanning", "Enumeration", "Vulnerability Assessment", "Exploitation", "Reporting"],
      "internal-vapt": ["Network Discovery", "AD Enumeration", "Credential Attacks", "Lateral Movement", "Privilege Escalation", "Reporting"],
      "web-app-pentest": ["Information Gathering", "Authentication Testing", "Authorization Testing", "Input Validation", "Business Logic", "Reporting"],
      "api-pentest": ["API Discovery", "Authentication Testing", "Authorization Testing", "Input Validation", "Rate Limiting", "Reporting"],
      "mobile-pentest": ["Static Analysis", "Dynamic Analysis", "Network Analysis", "Local Storage", "Binary Protections", "Reporting"],
      "desktop-pentest": ["Static Analysis", "Runtime Analysis", "Memory Analysis", "IPC Testing", "Reporting"],
      "cloud-audit": ["IAM Review", "Storage Security", "Network Configuration", "Logging Review", "Compliance Check", "Reporting"],
      "code-review": ["Setup", "Automated Scanning", "Manual Review", "Finding Validation", "Reporting"],
      "red-team": ["OSINT", "Initial Access", "Execution", "Persistence", "Privilege Escalation", "Lateral Movement", "Exfiltration"],
      "compliance-audit": ["Scope Definition", "Control Mapping", "Evidence Collection", "Gap Analysis", "Remediation Planning"],
      "threat-model": ["Asset Identification", "Threat Identification", "Vulnerability Analysis", "Risk Assessment", "Mitigation Planning"],
    };

    const phaseNames = phaseTemplates[objective.type] ?? ["Planning", "Execution", "Reporting"];

    return phaseNames.map((name, idx) => ({
      id: `phase_${idx + 1}`,
      name,
      description: `${name} phase for ${objective.type}`,
      tasks: [],
      dependencies: idx > 0 ? [`phase_${idx}`] : [],
      status: "pending" as const,
    }));
  }

  function estimateDuration(phases: PlanPhase[]): string {
    const taskCount = phases.reduce((sum, p) => sum + p.tasks.length, 0);
    const hours = Math.max(1, Math.ceil(taskCount * 0.5));
    return hours > 8 ? `${Math.ceil(hours / 8)} days` : `${hours} hours`;
  }

  function assessRiskLevel(objective: AssessmentObjective): "low" | "medium" | "high" {
    const highRiskTypes: AssessmentType[] = ["red-team", "internal-vapt", "external-vapt"];
    const mediumRiskTypes: AssessmentType[] = ["web-app-pentest", "api-pentest", "mobile-pentest"];
    
    if (highRiskTypes.includes(objective.type)) return "high";
    if (mediumRiskTypes.includes(objective.type)) return "medium";
    return "low";
  }

  function buildPlannerUserPrompt(
    objective: AssessmentObjective,
    skills: SkillSelection[]
  ): string {
    return `Create a detailed execution plan for this security assessment:

## Assessment Objective
- **Type**: ${objective.type}
- **Target**: ${objective.target}
- **Scope**: ${objective.scope.join(", ")}
${objective.constraints ? `- **Constraints**: ${objective.constraints.join(", ")}` : ""}
${objective.compliance ? `- **Compliance**: ${objective.compliance.join(", ")}` : ""}
${objective.methodology ? `- **Methodology**: ${objective.methodology}` : ""}
${objective.priority ? `- **Priority**: ${objective.priority}` : ""}

## Selected Skills
${skills.map(s => `- ${s.skill.displayTitle} (${s.reason})`).join("\n")}

## Output Requirements
Return a JSON plan with this structure:
\`\`\`json
{
  "phases": [
    {
      "id": "phase_1",
      "name": "Phase Name",
      "description": "What this phase accomplishes",
      "tasks": [
        {
          "id": "task_1_1",
          "name": "Task Name",
          "description": "What this task does",
          "toolName": "nmap",
          "toolArgs": {"target": "${objective.target}", "ports": "1-65535"},
          "skillId": "skill_external-pentest",
          "expectedOutput": "List of open ports and services",
          "validationCriteria": ["Output contains port list", "No errors"]
        }
      ],
      "dependencies": []
    }
  ]
}
\`\`\`

Create a comprehensive plan with specific tasks for each phase.`;
  }
}

const PLANNER_BASE_PROMPT = `You are a security assessment planner with expertise in penetration testing, vulnerability assessment, and security auditing.

## Your Role
Create detailed, actionable execution plans for security assessments. Each plan should:
1. Follow industry-standard methodologies (PTES, OWASP, NIST)
2. Include specific tasks with tool commands
3. Consider scope constraints and compliance requirements
4. Prioritize based on risk and impact

## Planning Guidelines
- Start with passive reconnaissance before active scanning
- Always verify scope before testing
- Document evidence for all findings
- Include validation steps for each task
- Consider stealth requirements if specified

## Available Tools
- nmap, masscan, rustscan (network scanning)
- nuclei, nikto (vulnerability scanning)
- sqlmap, XSStrike (web testing)
- BloodHound, CrackMapExec (AD testing)
- Burp Suite, ffuf (web application)
- Frida, Objection (mobile)
- ScoutSuite, Prowler (cloud)
- Semgrep, CodeQL (code review)`;

// =============================================================================
// Executor
// =============================================================================

export namespace Executor {
  let anthropic: Anthropic | null = null;
  let activePlans = new Map<string, ExecutionPlan>();

  export function init() {
    anthropic = new Anthropic();
  }

  /**
   * Execute a plan with agent-in-the-loop
   */
  export async function* execute(
    sessionId: string,
    plan: ExecutionPlan
  ): AsyncGenerator<ExecutionEvent> {
    if (!anthropic) init();

    activePlans.set(plan.id, plan);
    plan.status = "in_progress";
    plan.updatedAt = new Date().toISOString();

    yield { type: "plan_started", planId: plan.id };

    try {
      // Execute phases sequentially
      for (const phase of plan.phases) {
        // Check dependencies
        const canStart = phase.dependencies.every(depId => {
          const dep = plan.phases.find(p => p.id === depId);
          return dep?.status === "completed";
        });

        if (!canStart) {
          phase.status = "skipped";
          yield { type: "phase_skipped", phaseId: phase.id, reason: "Dependencies not met" };
          continue;
        }

        yield { type: "phase_started", phaseId: phase.id, phaseName: phase.name };
        phase.status = "in_progress";
        phase.startedAt = new Date().toISOString();

        // Execute tasks within phase
        for (const task of phase.tasks) {
          yield* executeTask(sessionId, plan, phase, task);
        }

        phase.status = phase.tasks.every(t => t.status === "completed") ? "completed" : "failed";
        phase.completedAt = new Date().toISOString();

        yield { type: "phase_completed", phaseId: phase.id, status: phase.status };

        // Stop if critical phase failed
        if (phase.status === "failed" && isPhaseRequired(phase)) {
          plan.status = "failed";
          yield { type: "plan_failed", reason: `Required phase ${phase.name} failed` };
          return;
        }
      }

      plan.status = "completed";
      plan.updatedAt = new Date().toISOString();
      yield { type: "plan_completed", planId: plan.id };

    } catch (error) {
      plan.status = "failed";
      yield { type: "plan_failed", reason: String(error) };
    } finally {
      activePlans.delete(plan.id);
    }
  }

  /**
   * Execute a single task with AI guidance
   */
  async function* executeTask(
    sessionId: string,
    plan: ExecutionPlan,
    phase: PlanPhase,
    task: PlanTask
  ): AsyncGenerator<ExecutionEvent> {
    yield { type: "task_started", taskId: task.id, taskName: task.name };
    task.status = "in_progress";

    const startTime = Date.now();

    try {
      // Build context from selected skills
      const relevantSkill = plan.selectedSkills.find(s => s.skill.id === task.skillId);
      const skillContext = relevantSkill?.skill.skillContent ?? "";

      // Get AI guidance for task execution
      const guidance = await getTaskGuidance(sessionId, task, skillContext, plan.objective);

      yield { type: "task_guidance", taskId: task.id, guidance };

      // Execute the task (tool call or manual)
      if (task.toolName) {
        const toolResult = await executeToolTask(sessionId, task);
        
        yield { type: "task_tool_result", taskId: task.id, result: toolResult };

        // Analyze results for findings
        const findings = await analyzeForFindings(sessionId, task, toolResult, skillContext);
        
        for (const finding of findings) {
          yield { type: "finding_discovered", finding };
          Bus.publish(Events.FINDING_DISCOVERED, { sessionId, finding });
        }

        task.result = {
          success: true,
          output: toolResult,
          findings,
          duration: Date.now() - startTime,
        };
      } else {
        // Manual task - provide guidance only
        task.result = {
          success: true,
          output: guidance,
          findings: [],
          duration: Date.now() - startTime,
        };
      }

      task.status = "completed";
      yield { type: "task_completed", taskId: task.id, result: task.result };

    } catch (error) {
      task.status = "failed";
      task.result = {
        success: false,
        output: null,
        findings: [],
        duration: Date.now() - startTime,
        error: String(error),
      };
      yield { type: "task_failed", taskId: task.id, error: String(error) };
    }
  }

  /**
   * Get AI guidance for task execution
   */
  async function getTaskGuidance(
    sessionId: string,
    task: PlanTask,
    skillContext: string,
    objective: AssessmentObjective
  ): Promise<string> {
    const response = await anthropic!.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 2048,
      system: [
        {
          type: "text",
          text: `You are a security testing expert executing an assessment task.

## Skill Context
${skillContext}

## Guidelines
- Provide specific, actionable guidance
- Include exact commands when applicable
- Consider safety and scope constraints
- Note potential risks`,
          cache_control: { type: "ephemeral" },
        },
      ],
      messages: [{
        role: "user",
        content: `Execute this task:

**Task**: ${task.name}
**Description**: ${task.description}
**Target**: ${objective.target}
**Expected Output**: ${task.expectedOutput}

${task.toolName ? `**Tool**: ${task.toolName}\n**Args**: ${JSON.stringify(task.toolArgs)}` : ""}

Provide step-by-step guidance for executing this task.`,
      }],
      temperature: 0.3,
    });

    const content = response.content[0];
    return content.type === "text" ? content.text : "";
  }

  /**
   * Execute a tool-based task
   */
  async function executeToolTask(
    sessionId: string,
    task: PlanTask
  ): Promise<unknown> {
    // Import Tool dynamically to avoid circular dependency
    const { Tool } = await import("../tool/tool");
    
    const result = await Tool.execute(task.toolName!, task.toolArgs ?? {}, {
      sessionId,
    });

    return result;
  }

  /**
   * Analyze tool output for security findings
   */
  async function analyzeForFindings(
    sessionId: string,
    task: PlanTask,
    toolResult: unknown,
    skillContext: string
  ): Promise<Finding[]> {
    const response = await anthropic!.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 4096,
      system: [
        {
          type: "text",
          text: `You are a security analyst identifying vulnerabilities from tool output.

## Skill Context
${skillContext}

## Output Requirements
Return a JSON array of findings. Each finding should have:
- id: unique identifier
- severity: critical/high/medium/low/info
- title: brief description
- description: detailed explanation
- evidence: relevant output excerpt
- remediation: fix recommendation
- cwe: CWE ID if applicable
- cvss: CVSS score if calculable
- affectedAsset: what is affected`,
          cache_control: { type: "ephemeral" },
        },
      ],
      messages: [{
        role: "user",
        content: `Analyze this output for security findings:

**Task**: ${task.name}
**Tool**: ${task.toolName ?? "N/A"}

**Output**:
\`\`\`
${JSON.stringify(toolResult, null, 2).slice(0, 8000)}
\`\`\`

Return findings as JSON array. If no vulnerabilities found, return empty array [].`,
      }],
      temperature: 0.2,
    });

    const content = response.content[0];
    if (content.type !== "text") return [];

    try {
      const jsonMatch = content.text.match(/\[[\s\S]*\]/);
      if (jsonMatch) {
        const findings = JSON.parse(jsonMatch[0]) as Finding[];
        return findings.map(f => ({ ...f, id: f.id ?? randomUUID() }));
      }
    } catch {
      // Failed to parse findings
    }

    return [];
  }

  function isPhaseRequired(phase: PlanPhase): boolean {
    // First and last phases are typically required
    return phase.name.toLowerCase().includes("reconnaissance") ||
           phase.name.toLowerCase().includes("reporting") ||
           phase.dependencies.length === 0;
  }

  /**
   * Get active plan status
   */
  export function getPlanStatus(planId: string): ExecutionPlan | undefined {
    return activePlans.get(planId);
  }

  /**
   * Cancel plan execution
   */
  export function cancelPlan(planId: string): boolean {
    const plan = activePlans.get(planId);
    if (plan) {
      plan.status = "failed";
      activePlans.delete(planId);
      return true;
    }
    return false;
  }
}

// =============================================================================
// Event Types
// =============================================================================

export type ExecutionEvent =
  | { type: "plan_started"; planId: string }
  | { type: "plan_completed"; planId: string }
  | { type: "plan_failed"; reason: string }
  | { type: "phase_started"; phaseId: string; phaseName: string }
  | { type: "phase_completed"; phaseId: string; status: string }
  | { type: "phase_skipped"; phaseId: string; reason: string }
  | { type: "task_started"; taskId: string; taskName: string }
  | { type: "task_guidance"; taskId: string; guidance: string }
  | { type: "task_tool_result"; taskId: string; result: unknown }
  | { type: "task_completed"; taskId: string; result: TaskResult }
  | { type: "task_failed"; taskId: string; error: string }
  | { type: "finding_discovered"; finding: Finding };

export default { Planner, Executor };


// ============================================================================
// FILE: agent-loop.ts
// ============================================================================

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
import { Skills, type Skill, type SkillSelection, type AssessmentContext, type AssessmentType } from "./skills";
import { Provider, type ProviderResponse } from "../provider/provider";
import { Bus, Events } from "../bus/bus";
import { Permission, type PermissionRequest } from "../tool/permission";
import { Tool } from "../tool/tool";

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
   */
  private extractFindings(text: string): void {
    // Look for finding patterns in the text
    const findingPatterns = [
      /\*\*Severity:\s*(Critical|High|Medium|Low|Info)\*\*/gi,
      /CVE-\d{4}-\d+/g,
      /CWE-\d+/g,
      /CVSS:\s*(\d+\.?\d*)/gi,
    ];

    // Simple extraction - in production, use more sophisticated parsing
    const severityMatch = text.match(/severity[:\s]*(critical|high|medium|low|info)/i);
    const titleMatch = text.match(/finding[:\s]*([^\n]+)/i);

    if (severityMatch && titleMatch) {
      const finding: Finding = {
        id: randomUUID(),
        severity: severityMatch[1].toLowerCase() as any,
        title: titleMatch[1].trim(),
        description: text.slice(0, 500),
      };

      // Check for CVE
      const cveMatch = text.match(/CVE-\d{4}-\d+/);
      if (cveMatch) finding.cwe = cveMatch[0];

      // Check for CVSS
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


// ============================================================================
// FILE: provider.ts
// ============================================================================

/**
 * AI Provider with Prompt Caching
 * 
 * Features:
 * - Model capability tiers (fast/balanced/capable/most-capable)
 * - Prompt caching for 90% cost reduction
 * - Up to 4 cache breakpoints
 * - Low-latency streaming
 */

import Anthropic from "@anthropic-ai/sdk";
import { Bus, Events } from "../bus/bus";

// ============================================================================
// TYPES
// ============================================================================

export type ModelTier = "fast" | "balanced" | "capable" | "most-capable";

export interface ModelConfig {
  id: string;
  provider: "anthropic";
  tier: ModelTier;
  maxTokens: number;
  contextWindow: number;
  supportsVision: boolean;
  supportsTools: boolean;
  supportsCaching: boolean;
  costPer1kInput: number;
  costPer1kOutput: number;
  cacheCostPer1kRead: number;
  cacheCostPer1kWrite: number;
}

export interface Message {
  role: "user" | "assistant" | "system";
  content: string | ContentBlock[];
}

export interface ContentBlock {
  type: "text" | "image" | "tool_use" | "tool_result";
  text?: string;
  source?: { type: "base64"; media_type: string; data: string };
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
  tool_use_id?: string;
  content?: string;
  cache_control?: { type: "ephemeral" };
}

export interface ToolDefinition {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

export interface StreamCallbacks {
  onStart?: () => void;
  onText?: (text: string) => void;
  onToolUse?: (tool: { id: string; name: string; input: unknown }) => void;
  onComplete?: (response: ProviderResponse) => void;
  onError?: (error: Error) => void;
}

export interface ProviderRequest {
  messages: Message[];
  systemPrompt?: string;
  /** System prompt sections with cache control (up to 4) */
  systemSections?: Array<{ text: string; cache?: boolean }>;
  tools?: ToolDefinition[];
  maxTokens?: number;
  temperature?: number;
  stopSequences?: string[];
  sessionId?: string;
}

export interface ProviderResponse {
  content: string;
  toolCalls: Array<{ id: string; name: string; input: unknown }>;
  usage: {
    inputTokens: number;
    outputTokens: number;
    cacheCreationTokens?: number;
    cacheReadTokens?: number;
  };
  stopReason: "end_turn" | "tool_use" | "max_tokens" | "stop_sequence";
}

// ============================================================================
// MODEL REGISTRY
// ============================================================================

const MODELS: Record<string, ModelConfig> = {
  "claude-opus-4-20250514": {
    id: "claude-opus-4-20250514",
    provider: "anthropic",
    tier: "most-capable",
    maxTokens: 32768,
    contextWindow: 200000,
    supportsVision: true,
    supportsTools: true,
    supportsCaching: true,
    costPer1kInput: 0.015,
    costPer1kOutput: 0.075,
    cacheCostPer1kRead: 0.00375,
    cacheCostPer1kWrite: 0.01875,
  },
  "claude-sonnet-4-20250514": {
    id: "claude-sonnet-4-20250514",
    provider: "anthropic",
    tier: "capable",
    maxTokens: 16384,
    contextWindow: 200000,
    supportsVision: true,
    supportsTools: true,
    supportsCaching: true,
    costPer1kInput: 0.003,
    costPer1kOutput: 0.015,
    cacheCostPer1kRead: 0.00075,
    cacheCostPer1kWrite: 0.00375,
  },
  "claude-3-5-sonnet-20241022": {
    id: "claude-3-5-sonnet-20241022",
    provider: "anthropic",
    tier: "balanced",
    maxTokens: 8192,
    contextWindow: 200000,
    supportsVision: true,
    supportsTools: true,
    supportsCaching: true,
    costPer1kInput: 0.003,
    costPer1kOutput: 0.015,
    cacheCostPer1kRead: 0.00075,
    cacheCostPer1kWrite: 0.00375,
  },
  "claude-3-5-haiku-20241022": {
    id: "claude-3-5-haiku-20241022",
    provider: "anthropic",
    tier: "fast",
    maxTokens: 8192,
    contextWindow: 200000,
    supportsVision: true,
    supportsTools: true,
    supportsCaching: true,
    costPer1kInput: 0.0008,
    costPer1kOutput: 0.004,
    cacheCostPer1kRead: 0.0002,
    cacheCostPer1kWrite: 0.001,
  },
};

const TASK_MODEL_MAP: Record<string, ModelTier> = {
  "code-review": "most-capable",
  "security-audit": "most-capable",
  "architecture-review": "most-capable",
  "threat-model": "most-capable",
  "vapt": "capable",
  "vulnerability-scan": "capable",
  "penetration-test": "capable",
  "red-team": "capable",
  "compliance": "balanced",
  "report-generation": "balanced",
  "chat": "balanced",
  "quick-scan": "fast",
  "osint": "fast",
};

// ============================================================================
// PROVIDER
// ============================================================================

export namespace Provider {
  let anthropic: Anthropic | null = null;
  let defaultModel = "claude-sonnet-4-20250514";

  export function init(config: { anthropicApiKey?: string } = {}) {
    anthropic = config.anthropicApiKey
      ? new Anthropic({ apiKey: config.anthropicApiKey })
      : new Anthropic();
  }

  export function getModelForTask(task: string): ModelConfig {
    const tier = TASK_MODEL_MAP[task] ?? "balanced";
    return getModelByTier(tier);
  }

  export function getModelByTier(tier: ModelTier): ModelConfig {
    const models = Object.values(MODELS).filter((m) => m.tier === tier);
    return models[0] ?? MODELS[defaultModel];
  }

  export function getModel(modelId: string): ModelConfig | undefined {
    return MODELS[modelId];
  }

  export function setDefaultModel(modelId: string) {
    if (MODELS[modelId]) defaultModel = modelId;
  }

  /**
   * Stream with prompt caching
   */
  export async function stream(
    request: ProviderRequest,
    callbacks: StreamCallbacks,
    modelId?: string
  ): Promise<ProviderResponse> {
    if (!anthropic) init();
    
    const model = modelId ? MODELS[modelId] : MODELS[defaultModel];
    if (!model) throw new Error(`Unknown model: ${modelId}`);

    const response: ProviderResponse = {
      content: "",
      toolCalls: [],
      usage: { inputTokens: 0, outputTokens: 0 },
      stopReason: "end_turn",
    };

    // Build system with cache control
    let system: any;
    if (request.systemSections?.length) {
      system = request.systemSections.map((s, i) => ({
        type: "text",
        text: s.text,
        ...(s.cache && i < 4 ? { cache_control: { type: "ephemeral" } } : {}),
      }));
    } else if (request.systemPrompt) {
      system = [{
        type: "text",
        text: request.systemPrompt,
        cache_control: { type: "ephemeral" },
      }];
    }

    const messages = request.messages
      .filter((m) => m.role !== "system")
      .map((m) => ({
        role: m.role as "user" | "assistant",
        content: m.content,
      }));

    try {
      callbacks.onStart?.();

      const streamResult = anthropic!.messages.stream({
        model: model.id,
        max_tokens: request.maxTokens ?? model.maxTokens,
        system,
        messages: messages as any,
        tools: request.tools as any,
        temperature: request.temperature ?? 0.7,
        stop_sequences: request.stopSequences,
      });

      let currentToolId: string | null = null;
      let currentToolName: string | null = null;
      let currentToolInput = "";

      for await (const event of streamResult) {
        switch (event.type) {
          case "content_block_start":
            if (event.content_block.type === "tool_use") {
              currentToolId = event.content_block.id;
              currentToolName = event.content_block.name;
              currentToolInput = "";
            }
            break;

          case "content_block_delta":
            if (event.delta.type === "text_delta") {
              response.content += event.delta.text;
              callbacks.onText?.(event.delta.text);
              if (request.sessionId) {
                Bus.publish(Events.AGENT_STREAMING, {
                  sessionId: request.sessionId,
                  chunk: event.delta.text,
                });
              }
            } else if (event.delta.type === "input_json_delta") {
              currentToolInput += event.delta.partial_json;
            }
            break;

          case "content_block_stop":
            if (currentToolId && currentToolName) {
              try {
                const input = JSON.parse(currentToolInput || "{}");
                const toolCall = { id: currentToolId, name: currentToolName, input };
                response.toolCalls.push(toolCall);
                callbacks.onToolUse?.(toolCall);
                if (request.sessionId) {
                  Bus.publish(Events.AGENT_TOOL_CALL, { sessionId: request.sessionId, ...toolCall });
                }
              } catch {}
              currentToolId = null;
              currentToolName = null;
              currentToolInput = "";
            }
            break;

          case "message_delta":
            if (event.delta.stop_reason) response.stopReason = event.delta.stop_reason as any;
            if (event.usage) response.usage.outputTokens = event.usage.output_tokens;
            break;

          case "message_start":
            if (event.message.usage) {
              response.usage.inputTokens = event.message.usage.input_tokens;
              const u = event.message.usage as any;
              if (u.cache_creation_input_tokens) response.usage.cacheCreationTokens = u.cache_creation_input_tokens;
              if (u.cache_read_input_tokens) response.usage.cacheReadTokens = u.cache_read_input_tokens;
            }
            break;
        }
      }

      if (response.usage.cacheCreationTokens || response.usage.cacheReadTokens) {
        console.log(`📦 Cache: write=${response.usage.cacheCreationTokens ?? 0}, read=${response.usage.cacheReadTokens ?? 0}`);
      }

      callbacks.onComplete?.(response);
      return response;
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error));
      callbacks.onError?.(err);
      throw err;
    }
  }

  export async function complete(request: ProviderRequest, modelId?: string): Promise<ProviderResponse> {
    let response: ProviderResponse = {
      content: "",
      toolCalls: [],
      usage: { inputTokens: 0, outputTokens: 0 },
      stopReason: "end_turn",
    };
    await stream(request, {
      onText: (t) => { response.content += t; },
      onToolUse: (t) => { response.toolCalls.push(t); },
      onComplete: (r) => { response = r; },
    }, modelId);
    return response;
  }

  /**
   * Calculate cost savings from caching
   */
  export function calculateCacheSavings(
    modelId: string,
    inputTokens: number,
    cacheReadTokens: number
  ): { withoutCache: number; withCache: number; savingsPercent: number } {
    const model = MODELS[modelId];
    if (!model) return { withoutCache: 0, withCache: 0, savingsPercent: 0 };
    
    const withoutCache = (inputTokens / 1000) * model.costPer1kInput;
    const withCache = ((inputTokens - cacheReadTokens) / 1000) * model.costPer1kInput +
                      (cacheReadTokens / 1000) * model.cacheCostPer1kRead;
    const savingsPercent = withoutCache > 0 ? ((withoutCache - withCache) / withoutCache) * 100 : 0;
    
    return { withoutCache, withCache, savingsPercent };
  }
}

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export function createToolDefinition(name: string, description: string, schema: Record<string, unknown>): ToolDefinition {
  return { name, description, input_schema: { type: "object", ...schema } };
}


// ============================================================================
// FILE: assessment.ts (API Routes)
// ============================================================================

/**
 * Assessment API Routes
 * 
 * Endpoints for creating and executing security assessments with:
 * - Up to 8 skills loaded per assessment
 * - Prompt caching for efficiency
 * - Agent-in-the-loop execution
 */

import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { Skills, type AssessmentContext, type AssessmentType } from "../skills/skills";
import { Planner, Executor, type AssessmentObjective, type ExecutionEvent } from "../skills/planner";
import { Bus, Events } from "../bus/bus";
import { Session } from "../session/session";
import { randomUUID } from "crypto";

export const assessmentRoutes = new Hono();

// ============================================================================
// Create Assessment Plan
// ============================================================================

assessmentRoutes.post("/plan", async (c) => {
  const body = await c.req.json<{
    type: AssessmentType;
    target: string;
    scope: string[];
    constraints?: string[];
    compliance?: string[];
    methodology?: string;
    priority?: "speed" | "thoroughness" | "stealth";
  }>();

  const sessionId = c.req.header("x-session-id") ?? randomUUID();

  // Validate required fields
  if (!body.type || !body.target || !body.scope?.length) {
    return c.json({ error: "Missing required fields: type, target, scope" }, 400);
  }

  try {
    const objective: AssessmentObjective = {
      type: body.type,
      target: body.target,
      scope: body.scope,
      constraints: body.constraints,
      compliance: body.compliance,
      methodology: body.methodology,
      priority: body.priority,
    };

    // Create the plan (selects skills, generates phases/tasks)
    const plan = await Planner.createPlan(sessionId, objective);

    return c.json({
      planId: plan.id,
      phases: plan.phases.length,
      taskCount: plan.phases.reduce((sum, p) => sum + p.tasks.length, 0),
      skills: plan.selectedSkills.map((s) => ({
        id: s.skill.id,
        name: s.skill.displayTitle,
        score: s.score,
        reason: s.reason,
      })),
      estimatedDuration: plan.estimatedDuration,
      riskLevel: plan.riskLevel,
      status: plan.status,
      plan, // Full plan for inspection
    });
  } catch (error) {
    console.error("Plan creation failed:", error);
    return c.json({ error: String(error) }, 500);
  }
});

// ============================================================================
// Execute Assessment (SSE Stream)
// ============================================================================

assessmentRoutes.post("/execute", async (c) => {
  const body = await c.req.json<{
    type: AssessmentType;
    target: string;
    scope: string[];
    constraints?: string[];
    compliance?: string[];
    methodology?: string;
    priority?: "speed" | "thoroughness" | "stealth";
    autoApprove?: boolean; // Auto-approve low-risk tasks
  }>();

  const sessionId = c.req.header("x-session-id") ?? randomUUID();

  if (!body.type || !body.target || !body.scope?.length) {
    return c.json({ error: "Missing required fields" }, 400);
  }

  // Create session for this assessment
  const session = await Session.create({
    agent: "assessment",
    metadata: { assessmentType: body.type, target: body.target },
  });

  return streamSSE(c, async (stream) => {
    try {
      const objective: AssessmentObjective = {
        type: body.type,
        target: body.target,
        scope: body.scope,
        constraints: body.constraints,
        compliance: body.compliance,
        methodology: body.methodology,
        priority: body.priority,
      };

      // Create plan
      await stream.writeSSE({
        event: "status",
        data: JSON.stringify({ message: "Creating assessment plan..." }),
      });

      const plan = await Planner.createPlan(session.id, objective);

      await stream.writeSSE({
        event: "plan_created",
        data: JSON.stringify({
          planId: plan.id,
          phases: plan.phases.length,
          skills: plan.selectedSkills.map((s) => s.skill.displayTitle),
        }),
      });

      // Execute plan with streaming events
      for await (const event of Executor.execute(session.id, plan)) {
        await stream.writeSSE({
          event: event.type,
          data: JSON.stringify(event),
        });

        // Small delay to prevent overwhelming the client
        await new Promise((resolve) => setTimeout(resolve, 50));
      }

      await stream.writeSSE({
        event: "complete",
        data: JSON.stringify({ planId: plan.id, status: plan.status }),
      });
    } catch (error) {
      await stream.writeSSE({
        event: "error",
        data: JSON.stringify({ error: String(error) }),
      });
    }
  });
});

// ============================================================================
// List Available Skills
// ============================================================================

assessmentRoutes.get("/skills", async (c) => {
  const category = c.req.query("category");
  
  let skills = Skills.list();
  
  if (category) {
    skills = Skills.byCategory(category as any);
  }

  return c.json({
    count: skills.length,
    skills: skills.map((s) => ({
      id: s.id,
      name: s.displayTitle,
      description: s.description,
      category: s.category,
      tags: s.tags,
      source: s.source,
      tokenEstimate: s.tokenEstimate,
    })),
  });
});

// ============================================================================
// Get Skills for Assessment Type
// ============================================================================

assessmentRoutes.post("/skills/select", async (c) => {
  const body = await c.req.json<{
    type: AssessmentType;
    target: string;
    scope: string[];
    compliance?: string[];
    maxSkills?: number;
  }>();

  const context: AssessmentContext = {
    type: body.type,
    target: body.target,
    scope: body.scope,
    compliance: body.compliance,
  };

  const selections = Skills.selectForAssessment(context, body.maxSkills ?? 8);

  return c.json({
    count: selections.length,
    maxAllowed: 8,
    totalTokens: selections.reduce((sum, s) => sum + s.skill.tokenEstimate, 0),
    skills: selections.map((s) => ({
      id: s.skill.id,
      name: s.skill.displayTitle,
      category: s.skill.category,
      score: s.score,
      reason: s.reason,
      tokenEstimate: s.skill.tokenEstimate,
    })),
  });
});

// ============================================================================
// Get Assessment Types
// ============================================================================

assessmentRoutes.get("/types", async (c) => {
  const types: Array<{
    id: AssessmentType;
    name: string;
    description: string;
    defaultSkillCount: number;
  }> = [
    {
      id: "external-vapt",
      name: "External VAPT",
      description: "External network penetration testing and vulnerability assessment",
      defaultSkillCount: 5,
    },
    {
      id: "internal-vapt",
      name: "Internal VAPT",
      description: "Internal network and Active Directory security assessment",
      defaultSkillCount: 4,
    },
    {
      id: "web-app-pentest",
      name: "Web Application Pentest",
      description: "OWASP-based web application security testing",
      defaultSkillCount: 5,
    },
    {
      id: "api-pentest",
      name: "API Security Testing",
      description: "REST, GraphQL, and API security assessment",
      defaultSkillCount: 4,
    },
    {
      id: "mobile-pentest",
      name: "Mobile App Pentest",
      description: "iOS and Android application security testing",
      defaultSkillCount: 5,
    },
    {
      id: "desktop-pentest",
      name: "Desktop App Pentest",
      description: "Windows, macOS, Linux application security",
      defaultSkillCount: 3,
    },
    {
      id: "cloud-audit",
      name: "Cloud Security Audit",
      description: "AWS, Azure, GCP security configuration review",
      defaultSkillCount: 4,
    },
    {
      id: "code-review",
      name: "Security Code Review",
      description: "Source code security analysis and SAST",
      defaultSkillCount: 4,
    },
    {
      id: "red-team",
      name: "Red Team Assessment",
      description: "Adversary simulation and attack chain testing",
      defaultSkillCount: 5,
    },
    {
      id: "compliance-audit",
      name: "Compliance Audit",
      description: "PCI-DSS, ISO 27001, SOC2, HIPAA compliance",
      defaultSkillCount: 4,
    },
    {
      id: "threat-model",
      name: "Threat Modeling",
      description: "Architecture security review and threat analysis",
      defaultSkillCount: 4,
    },
  ];

  return c.json({ types });
});

export default assessmentRoutes;
