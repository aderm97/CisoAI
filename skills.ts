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
import { homedir } from "os";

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
    // Priority 1: Environment variable path (for deployments)
    if (process.env.CISOAI_SKILLS_PATH) {
      await loadFromDirectory(process.env.CISOAI_SKILLS_PATH);
    }

    // Priority 2: Project-local skills (development)
    await loadFromDirectory(join(process.cwd(), ".cisoai", "skills"));

    // Priority 3: Skills in cisoai-skills-complete directory (this project's actual location)
    await loadFromDirectory(join(process.cwd(), "cisoai-skills-complete", "cisoai-dev-files", "skills"));

    // Priority 4: User's global config directory
    const globalDir = join(
      process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"),
      "cisoai",
      "skills"
    );
    await loadFromDirectory(globalDir);

    // Priority 5: Load built-in skills (always loaded as fallback)
    await loadBuiltinSkills();

    console.log(`📚 Loaded ${registry.size} security skills (${registry.size - 11} custom + 11 builtin)`);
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
   * Select best skills for an assessment with context-aware filtering
   * - Excludes code review if no source access
   * - Dynamically adjusts skill count based on relevance (not fixed at 8)
   * - Applies negative scoring for irrelevant skills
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

    // Context flags for smart filtering
    const hasSourceAccess = taskDescription.includes("source") ||
      taskDescription.includes("code access") ||
      taskDescription.includes("repository");
    const isWebApp = context.type.includes("web") || taskDescription.includes("http");
    const hasAPI = taskDescription.includes("api") || taskDescription.includes("rest") ||
      taskDescription.includes("graphql");
    const isExternal = context.type.includes("external") || !taskDescription.includes("internal");

    for (const skill of registry.values()) {
      let score = 0;
      const reasons: string[] = [];
      const skillName = skill.displayTitle.toLowerCase();
      const skillContent = skill.skillContent.toLowerCase();

      // === NEGATIVE SCORING (exclusions) ===

      // Exclude code review skills if no source access
      if ((skillName.includes("code review") || skillName.includes("source code") ||
        skill.category === "code-review") && !hasSourceAccess) {
        continue; // Skip this skill entirely
      }

      // Exclude internal network skills for external assessments
      if (skillName.includes("internal") && isExternal && !skillName.includes("recon")) {
        score -= 10;
        reasons.push("less relevant for external");
      }

      // === POSITIVE SCORING ===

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

      // Web-specific bonuses
      if (isWebApp && (skillName.includes("web") || skill.category === "web-application")) {
        score += 10;
        reasons.push("web-focused");
      }

      // API-specific bonuses
      if (hasAPI && (skillName.includes("api") || skillContent.includes("api security"))) {
        score += 15;
        reasons.push("api-focused");
      }

      // Compliance matching
      if (context.compliance) {
        for (const framework of context.compliance) {
          if (skillContent.includes(framework.toLowerCase())) {
            score += 10;
            reasons.push(`compliance: ${framework}`);
          }
        }
      }

      // Only include if score is positive
      if (score > 0) {
        selections.push({ skill, score, reason: reasons.join(", ") || "relevance" });
      }
    }

    // Dynamic skill count: use fewer skills if relevance is low
    const sorted = selections.sort((a, b) => b.score - a.score);

    // Only include skills with significant relevance (score > 10)
    const highRelevance = sorted.filter(s => s.score >= 15);
    const mediumRelevance = sorted.filter(s => s.score >= 10 && s.score < 15);

    // Take all high relevance + some medium relevance, up to max
    const result = [...highRelevance, ...mediumRelevance].slice(0, maxSkills);

    return result;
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
