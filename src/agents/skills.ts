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
// Constants & Configuration
// =============================================================================

/** Maximum skills per Claude API request (Claude limit) */
const MAX_SKILLS_PER_REQUEST = 8;

/** Maximum file size for skill files (100KB) */
const MAX_SKILL_FILE_SIZE = 100 * 1024;

/** Maximum files per skill directory */
const MAX_FILES_PER_SKILL = 20;

/** Allowed file extensions for skill files */
const ALLOWED_SKILL_EXTENSIONS = new Set([
  "md", "txt", "yaml", "yml", "json", "py", "js", "ts", "sh"
]);

/** Skills directory relative to project root */
const SKILLS_DIR = ".claude/skills";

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

  /** Priority for skill selection (higher = more preferred, default 50) */
  priority?: number;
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
  | "reporting"
  | "bugbounty"
  | "container-security"
  | "vapt";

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

/** Extended request for skill selection with user input support */
export interface SkillSelectionRequest {
  context: AssessmentContext;
  /** Free-text description from UI */
  userDescription?: string;
  /** Explicit skill IDs selected by user */
  explicitSkillIds?: string[];
  /** Maximum skills to return */
  maxSkills?: number;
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
   * Validate skill directory name - prevent path traversal
   */
  function isValidSkillName(name: string): boolean {
    return /^[a-zA-Z0-9_-]+$/.test(name) &&
      !name.includes('..') &&
      !name.startsWith('.');
  }

  /**
   * Initialize and load all skills
   */
  export async function init(): Promise<void> {
    console.log(`🚀 Initializing CisoAI skills...`);
    const loadedPaths: string[] = [];

    // Priority 1: Environment variable path (for production deployment)
    if (process.env.CISOAI_SKILLS_PATH) {
      const envPath = process.env.CISOAI_SKILLS_PATH;
      const loaded = await loadFromDirectory(envPath);
      if (loaded > 0) loadedPaths.push(`${envPath} (${loaded})`);
    }

    // Priority 2: Project skills directory (PRIMARY - this is where your skills live)
    const projectSkillsDir = join(process.cwd(), SKILLS_DIR);
    const projectLoaded = await loadFromDirectory(projectSkillsDir);
    if (projectLoaded > 0) loadedPaths.push(`${projectSkillsDir} (${projectLoaded})`);

    // Priority 3: Fallback to built-in skills if no/few custom skills loaded
    if (registry.size < 5) {
      await loadBuiltinSkills();
    }

    const customCount = Array.from(registry.values()).filter(s => s.source === "custom").length;
    const builtinCount = registry.size - customCount;

    console.log(`📚 Skills loaded: ${customCount} custom + ${builtinCount} builtin = ${registry.size} total`);
    if (loadedPaths.length > 0) {
      console.log(`📂 Sources: ${loadedPaths.join(", ")}`);
    }
  }

  /**
   * Load skills from a directory with security checks
   * @returns Number of skills loaded
   */
  async function loadFromDirectory(dir: string): Promise<number> {
    try {
      // Check directory exists
      const dirStat = await stat(dir);
      if (!dirStat.isDirectory()) return 0;

      const entries = await readdir(dir, { withFileTypes: true });
      let loadedCount = 0;

      for (const entry of entries) {
        // Skip non-directories and validate name (path traversal protection)
        if (!entry.isDirectory() || !isValidSkillName(entry.name)) {
          if (entry.isDirectory() && !isValidSkillName(entry.name)) {
            console.warn(`   ⚠️ Skipping invalid skill name: ${entry.name}`);
          }
          continue;
        }

        const skillDir = join(dir, entry.name);
        const skillMdPath = join(skillDir, "SKILL.md");

        try {
          await stat(skillMdPath);
          await loadSkillFromDirectory(skillDir);
          loadedCount++;
        } catch {
          // No SKILL.md in this directory, skip silently
        }
      }

      if (loadedCount > 0) {
        console.log(`   📁 Loaded ${loadedCount} skills from ${dir}`);
      }
      return loadedCount;
    } catch (err: any) {
      if (err.code !== "ENOENT") {
        console.warn(`❌ Failed to load skills from ${dir}:`, err.message);
      }
      return 0;
    }
  }

  async function loadSkillFromDirectory(dir: string): Promise<void> {
    try {
      const skillMdContent = await readFile(join(dir, "SKILL.md"), "utf-8");
      const { frontmatter, body } = parseMarkdownWithFrontmatter(skillMdContent);

      if (!frontmatter.name) {
        console.warn(`   ⚠️ Skill missing name in ${dir}`);
        return;
      }

      const files = await loadSkillFiles(dir);

      // Map category from frontmatter (handle various naming conventions)
      let category: SkillCategory = frontmatter.category ?? "web-application";
      // Handle skill directories that match category names
      const dirName = basename(dir);
      if (!frontmatter.category && ["api-security", "web-app", "vapt", "bugbounty", "cloud-security", "external-recon", "internal-pentest", "mobile-security", "desktop-security", "code-review", "container-security", "pwnwiki", "internal-network"].includes(dirName)) {
        // Map directory names to categories
        const categoryMap: Record<string, SkillCategory> = {
          "api-security": "api-security",
          "web-app": "web-application",
          "webapp-vapt": "web-application",
          "vapt": "vapt",
          "bugbounty": "bugbounty",
          "cloud-security": "cloud-security",
          "external-recon": "external-pentest",
          "internal-pentest": "internal-pentest",
          "internal-network": "internal-pentest",
          "mobile-security": "mobile-security",
          "desktop-security": "desktop-security",
          "code-review": "code-review",
          "container-security": "container-security",
          "pwnwiki": "red-team",
        };
        category = categoryMap[dirName] ?? category;
      }

      const skill: Skill = {
        id: `skill_${frontmatter.name.toLowerCase().replace(/[^a-z0-9]/g, "-")}`,
        displayTitle: frontmatter.display_title ?? frontmatter.name.replace(/-/g, " ").replace(/\b\w/g, (c: string) => c.toUpperCase()),
        description: typeof frontmatter.description === 'string' ? frontmatter.description : "",
        category,
        tags: Array.isArray(frontmatter.tags) ? frontmatter.tags : [],
        source: "custom",
        version: frontmatter.version ?? new Date().toISOString().split('T')[0],
        skillContent: body.trim(),
        files,
        requires: Array.isArray(frontmatter.requires) ? frontmatter.requires : undefined,
        tokenEstimate: estimateTokens(body + files.map(f => f.content).join("\n")),
        priority: typeof frontmatter.priority === 'number' ? frontmatter.priority : 50,
      };
      register(skill);
    } catch (err: any) {
      console.warn(`   ❌ Failed to load skill from ${basename(dir)}:`, err.message);
    }
  }

  /**
   * Load skill files with security limits
   */
  async function loadSkillFiles(dir: string): Promise<SkillFile[]> {
    const files: SkillFile[] = [];
    let fileCount = 0;

    async function walkDir(currentDir: string): Promise<void> {
      if (fileCount >= MAX_FILES_PER_SKILL) return;

      const entries = await readdir(currentDir, { withFileTypes: true });

      for (const entry of entries) {
        if (fileCount >= MAX_FILES_PER_SKILL) break;

        const fullPath = join(currentDir, entry.name);

        if (entry.isDirectory()) {
          // Skip hidden directories
          if (entry.name.startsWith('.')) continue;
          await walkDir(fullPath);
        } else if (entry.isFile()) {
          // Check extension
          const ext = entry.name.split('.').pop()?.toLowerCase() ?? '';
          if (!ALLOWED_SKILL_EXTENSIONS.has(ext)) continue;

          // Check file size
          try {
            const fileStat = await stat(fullPath);
            if (fileStat.size > MAX_SKILL_FILE_SIZE) {
              console.warn(`   ⚠️ Skipping oversized file: ${entry.name} (${Math.round(fileStat.size / 1024)}KB)`);
              continue;
            }

            fileCount++;
            const content = await readFile(fullPath, "utf-8");
            files.push({
              path: relative(dir, fullPath),
              content,
              mimeType: getMimeType(entry.name),
            });
          } catch {
            // Skip unreadable files
          }
        }
      }
    }

    await walkDir(dir);
    return files;
  }

  /**
   * Parse markdown with YAML frontmatter safely
   */
  function parseMarkdownWithFrontmatter(content: string): { frontmatter: any; body: string } {
    // Support both \n and \r\n line endings
    const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
    if (!match) return { frontmatter: {}, body: content };

    try {
      // Parse YAML safely
      const frontmatter = parseYaml(match[1]);
      return { frontmatter: frontmatter ?? {}, body: match[2] };
    } catch (err) {
      console.warn(`   ⚠️ Failed to parse YAML frontmatter`);
      return { frontmatter: {}, body: content };
    }
  }

  /**
   * Register a skill with duplicate handling
   */
  export function register(skill: Skill): void {
    // Check for duplicates
    if (registry.has(skill.id)) {
      const existing = registry.get(skill.id)!;
      // Custom skills override built-in skills
      if (existing.source === "anthropic" && skill.source === "custom") {
        console.log(`   ⬆️ Custom skill "${skill.displayTitle}" overrides built-in`);
      } else if (existing.source === skill.source) {
        // Keep the one with higher priority
        if ((skill.priority ?? 50) <= (existing.priority ?? 50)) {
          return; // Keep existing, skip new
        }
        console.log(`   ⬆️ Higher priority skill replaces: ${skill.displayTitle}`);
      }
    }

    registry.set(skill.id, skill);

    // Update category index
    if (!categoryIndex.has(skill.category)) {
      categoryIndex.set(skill.category, new Set());
    }
    categoryIndex.get(skill.category)!.add(skill.id);

    // Update tag index (normalize to lowercase)
    for (const tag of skill.tags) {
      const normalizedTag = tag.toLowerCase();
      if (!tagIndex.has(normalizedTag)) {
        tagIndex.set(normalizedTag, new Set());
      }
      tagIndex.get(normalizedTag)!.add(skill.id);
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
   * Select skills for an assessment based on context and user input
   * Supports both automatic selection and explicit user selection
   */
  export function selectForAssessment(
    context: AssessmentContext,
    maxSkills?: number
  ): SkillSelection[];
  export function selectForAssessment(
    request: SkillSelectionRequest
  ): SkillSelection[];
  export function selectForAssessment(
    contextOrRequest: AssessmentContext | SkillSelectionRequest,
    maxSkillsArg?: number
  ): SkillSelection[] {
    // Handle overload
    const isRequest = 'context' in contextOrRequest && 'userDescription' in contextOrRequest || 'explicitSkillIds' in contextOrRequest;
    const context = isRequest ? (contextOrRequest as SkillSelectionRequest).context : contextOrRequest as AssessmentContext;
    const userDescription = isRequest ? (contextOrRequest as SkillSelectionRequest).userDescription : undefined;
    const explicitSkillIds = isRequest ? (contextOrRequest as SkillSelectionRequest).explicitSkillIds : undefined;
    const maxSkills = isRequest ? ((contextOrRequest as SkillSelectionRequest).maxSkills ?? MAX_SKILLS_PER_REQUEST) : (maxSkillsArg ?? MAX_SKILLS_PER_REQUEST);

    // If user explicitly selected skills, validate and return those
    if (explicitSkillIds && explicitSkillIds.length > 0) {
      const selections: SkillSelection[] = [];
      for (const id of explicitSkillIds.slice(0, maxSkills)) {
        const skill = registry.get(id);
        if (skill) {
          selections.push({ skill, score: 100, reason: "user-selected" });
        } else {
          console.warn(`   ⚠️ Unknown skill ID requested: ${id}`);
        }
      }
      if (selections.length > 0) {
        console.log(`📋 Using ${selections.length} user-selected skills`);
        return selections;
      }
    }

    const targetCategories = ASSESSMENT_SKILL_MAP[context.type] ?? [];
    const selections: SkillSelection[] = [];

    // Build comprehensive search context
    const searchContext = [
      context.type,
      context.target,
      ...(context.scope || []),
      context.methodology ?? "",
      ...(context.compliance ?? []),
      ...(context.constraints ?? []),
      userDescription ?? ""
    ].join(" ").toLowerCase();

    // Context detection flags
    const hasSourceAccess =
      searchContext.includes("source") ||
      searchContext.includes("code access") ||
      searchContext.includes("repository") ||
      searchContext.includes("github");

    const isWebApp =
      context.type.includes("web") ||
      searchContext.includes("http") ||
      searchContext.includes("website");

    const hasAPI =
      searchContext.includes("api") ||
      searchContext.includes("rest") ||
      searchContext.includes("graphql") ||
      searchContext.includes("endpoint");

    const isExternal =
      context.type.includes("external") ||
      !searchContext.includes("internal");

    const isBugBounty =
      searchContext.includes("bug bounty") ||
      searchContext.includes("bugbounty") ||
      searchContext.includes("bounty");

    const isVAPT =
      searchContext.includes("vapt") ||
      searchContext.includes("penetration test") ||
      searchContext.includes("pentest");

    // Score each skill
    for (const skill of registry.values()) {
      let score = 0;
      const reasons: string[] = [];
      const skillName = skill.displayTitle.toLowerCase();
      const skillContent = skill.skillContent.toLowerCase();

      // Skip code review skills if no source access
      if (skill.category === "code-review" && !hasSourceAccess) {
        continue;
      }

      // Base priority boost from skill metadata
      const priorityBoost = Math.floor(((skill.priority ?? 50) - 50) / 10);
      if (priorityBoost > 0) {
        score += priorityBoost;
        reasons.push(`priority:${skill.priority}`);
      }

      // Category match (highest weight)
      if (targetCategories.includes(skill.category)) {
        score += 25;
        reasons.push(`category:${skill.category}`);
      }

      // Tag matching with search context
      const searchWords = searchContext.split(/\s+/);
      for (const tag of skill.tags) {
        if (searchWords.some(w => w.includes(tag.toLowerCase()))) {
          score += 8;
          reasons.push(`tag:${tag}`);
        }
      }

      // Context-specific boosts
      if (isWebApp && (skillName.includes("web") || skill.category === "web-application")) {
        score += 15;
        reasons.push("web-context");
      }

      if (hasAPI && (skillName.includes("api") || skillContent.includes("api security"))) {
        score += 18;
        reasons.push("api-context");
      }

      if (isBugBounty && (skillName.includes("bug") || skill.category === "bugbounty")) {
        score += 20;
        reasons.push("bugbounty-context");
      }

      if (isVAPT && (skillName.includes("vapt") || skill.category === "vapt")) {
        score += 22;
        reasons.push("vapt-context");
      }

      // Compliance framework matching
      if (context.compliance) {
        for (const framework of context.compliance) {
          if (skillContent.includes(framework.toLowerCase())) {
            score += 12;
            reasons.push(`compliance:${framework}`);
          }
        }
      }

      // Penalty for internal skills on external assessments
      if (skillName.includes("internal") && isExternal && !skillName.includes("recon")) {
        score -= 15;
        reasons.push("internal-mismatch");
      }

      if (score > 0) {
        selections.push({ skill, score, reason: reasons.join(", ") || "relevance" });
      }
    }

    // Sort by score descending and return top N
    const sorted = selections.sort((a, b) => b.score - a.score);
    const result = sorted.slice(0, maxSkills);

    if (result.length > 0) {
      console.log(`📋 Selected ${result.length} skills for ${context.type}: ${result.map(s => s.skill.displayTitle).join(", ")}`);
    }

    return result;
  }

  /**
   * Build a cached system prompt with skills in pure Markdown format
   * Claude handles markdown natively for skills
   */
  export function buildCachedSystemPrompt(skills: Skill[], basePrompt?: string): {
    prompt: string;
    cacheBreakpoints: number[];
  } {
    const sections: string[] = [];
    const cacheBreakpoints: number[] = [];

    // Base prompt (cacheable)
    if (basePrompt) {
      sections.push(basePrompt);
      cacheBreakpoints.push(sections.join("\n").length);
    }

    // Skills in pure Markdown format (Claude accepts markdown natively)
    if (skills.length > 0) {
      sections.push("\n---\n");
      sections.push("# Security Skills Reference\n");
      sections.push("The following security methodologies and techniques are available for this assessment:\n");

      for (const skill of skills) {
        const safeTitle = escapeMarkdown(skill.displayTitle);
        const safeDescription = escapeMarkdown(skill.description);

        sections.push(`## ${safeTitle}`);
        if (safeDescription) {
          sections.push(`> ${safeDescription}\n`);
        }

        // Include the skill content as-is (it's already markdown)
        sections.push(skill.skillContent);
        sections.push("\n---\n");

        // Add cache breakpoint after each major skill (max 4 per Claude API)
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

  /**
   * Escape markdown special characters for safe interpolation
   */
  function escapeMarkdown(text: string): string {
    if (!text) return "";
    return text
      .replace(/\\/g, '\\\\')
      .replace(/\[/g, '\\[')
      .replace(/\]/g, '\\]')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function estimateTokens(text: string): number {
    return Math.ceil(text.length / 4);
  }

  /**
   * Reset all registries - useful for testing
   */
  export function reset(): void {
    registry.clear();
    categoryIndex.clear();
    tagIndex.clear();
    console.log("🔄 Skills registry reset");
  }

  /**
   * Get registry statistics
   */
  export function stats(): {
    total: number;
    custom: number;
    builtin: number;
    categories: string[];
    skills: { id: string; title: string; category: string; priority: number }[];
  } {
    const skills = Array.from(registry.values());
    return {
      total: skills.length,
      custom: skills.filter(s => s.source === "custom").length,
      builtin: skills.filter(s => s.source === "anthropic").length,
      categories: [...categoryIndex.keys()],
      skills: skills.map(s => ({
        id: s.id,
        title: s.displayTitle,
        category: s.category,
        priority: s.priority ?? 50
      }))
    };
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
\`\`\`

### Tools: subfinder, amass, theHarvester, shodan, censys`;

const REPORTING_SKILL = `## Security Reporting

### Executive Summary
- High-level risk posture
- Key themes and systematic issues
- Business impact assessment

### Technical Findings
- Description and technical impact
- Proof of Concept (PoC)
- Remediation guidance
- CVSS 3.1 scoring

### Methodology
- Scope and constraints
- Tools and techniques used
- Limitations of assessment

### Compliance Mapping
- Map findings to PCI, ISO, SOC2, etc.`;




