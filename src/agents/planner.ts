/**
 * CISOai Planning System
 * 
 * AI-powered task planning with:
 * - Skill-based assessment planning
 * - Methodology-aware phase generation (PTES, OWASP, MITRE ATT&CK)
 * - Prompt caching for efficiency
 * - Input sanitization and security
 * - Exponential backoff retry logic
 */

import Anthropic from "@anthropic-ai/sdk";
import { randomUUID } from "crypto";
import { Skills, type SkillSelection, type AssessmentContext, type AssessmentType } from "./skills.js";
import { Bus, Events } from "../core/bus.js";
import { logger } from "../lib/logger.js";

// =============================================================================
// Constants & Configuration
// =============================================================================

/** Claude model for planning */
const PLANNER_MODEL = "claude-3-haiku-20240307";

/** Max tokens for plan generation */
const PLANNER_MAX_TOKENS = 4096;

/** Temperature for deterministic outputs */
const PLANNER_TEMPERATURE = 0.3;

/** API request timeout in ms */

/** Maximum retry attempts */
const MAX_RETRIES = 3;

/** Base delay for exponential backoff */
const RETRY_BASE_DELAY_MS = 1000;

/** Maximum input length for sanitization */
const MAX_INPUT_LENGTH = 500;

/** Maximum skills per request */
const MAX_SKILLS_PER_REQUEST = 8;

// =============================================================================
// Security Helpers
// =============================================================================

/**
 * Sanitize user input to prevent prompt injection
 */
export function sanitizeInput(input: string, maxLength = MAX_INPUT_LENGTH): string {
  if (!input || typeof input !== "string") return "";
  return input
    .replace(/[`$\\]/g, "")          // Remove shell-dangerous chars
    .replace(/[\r\n]+/g, " ")        // Collapse newlines
    .replace(/<[^>]*>/g, "")         // Strip HTML tags
    .replace(/\{[\s\S]*?\}/g, "")    // Strip JSON-like blocks
    .slice(0, maxLength)
    .trim();
}

/**
 * Validate assessment objective
 */
export function validateObjective(objective: AssessmentObjective): void {
  if (!objective) throw new Error("Assessment objective is required");
  if (!objective.type) throw new Error("Assessment type is required");
  if (!objective.target) throw new Error("Target is required");
  if (!objective.scope || objective.scope.length === 0) {
    throw new Error("Scope is required");
  }
}

/**
 * Retry with exponential backoff
 */
async function callWithRetry<T>(
  fn: () => Promise<T>,
  sessionId: string,
  maxRetries = MAX_RETRIES
): Promise<T> {
  let lastError: Error | null = null;
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err: any) {
      lastError = err;
      const isRetryable = err.status === 429 || err.status >= 500;
      if (!isRetryable || attempt >= maxRetries - 1) {
        throw err;
      }
      const delay = RETRY_BASE_DELAY_MS * Math.pow(2, attempt);
      Bus.publish(Events.AGENT_THINKING, {
        sessionId,
        message: `API error, retrying in ${delay / 1000}s... (attempt ${attempt + 2}/${maxRetries})`,
      });
      await new Promise(r => setTimeout(r, delay));
    }
  }
  throw lastError;
}

// =============================================================================
// Types
// =============================================================================

export interface ExecutionPlan {
  id: string;
  organizationId?: string; // Optional organization context
  objective: AssessmentObjective;
  phases: PlanPhase[];
  selectedSkills: SkillSelection[];
  methodology: string;
  estimatedDuration: string;
  riskLevel: "low" | "medium" | "high";
  status: "draft" | "approved" | "in_progress" | "completed" | "failed";
  createdAt: string;
  updatedAt: string;
}

export interface AssessmentObjective {
  type: AssessmentType;
  target: string;
  name?: string;
  scope: string[];
  constraints?: string[];
  compliance?: string[];
  methodology?: string;
  priority?: "speed" | "thoroughness" | "stealth";
  isDemoMode?: boolean;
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
}

// =============================================================================
// Methodology Phase Templates
// =============================================================================

interface MethodologyTemplate {
  name: string;
  methodology: string;
  phases: Array<{
    name: string;
    description: string;
    tasks: Array<Omit<PlanTask, "id" | "status">>;
  }>;
}

const METHODOLOGY_PHASES: Record<AssessmentType, MethodologyTemplate> = {
  "external-vapt": {
    name: "External VAPT",
    methodology: "PTES (Penetration Testing Execution Standard)",
    phases: [
      {
        name: "Reconnaissance",
        description: "Gather intelligence about the target through passive and active information gathering techniques",
        tasks: [
          { name: "DNS Enumeration", description: "Enumerate DNS records, subdomains, and zone transfers", toolName: "terminal", expectedOutput: "DNS records and subdomains", validationCriteria: ["DNS records discovered", "Subdomains enumerated"] },
          { name: "WHOIS Lookup", description: "Gather domain registration and ownership information", toolName: "terminal", expectedOutput: "Domain ownership info", validationCriteria: ["Registrant identified", "Contact info gathered"] },
          { name: "Port Discovery", description: "Identify open ports and services on target hosts", toolName: "nmap", toolArgs: { scanType: "discovery" }, expectedOutput: "Open ports list", validationCriteria: ["Ports identified", "Services enumerated"] },
        ]
      },
      {
        name: "Scanning & Enumeration",
        description: "Perform active scanning to identify services, versions, and potential vulnerabilities",
        tasks: [
          { name: "Service Version Scan", description: "Identify service versions on open ports", toolName: "nmap", toolArgs: { scanType: "version" }, expectedOutput: "Service versions", validationCriteria: ["Versions detected"] },
          { name: "Vulnerability Scan", description: "Run vulnerability scanner against identified services", toolName: "nuclei", expectedOutput: "Vulnerability findings", validationCriteria: ["Scan completed", "CVEs identified"] },
        ]
      },
      {
        name: "Vulnerability Analysis",
        description: "Analyze discovered vulnerabilities for exploitability and impact",
        tasks: [
          { name: "CVE Research", description: "Research identified CVEs for exploit availability", toolName: "terminal", expectedOutput: "Exploit assessment", validationCriteria: ["Exploits identified"] },
          { name: "Manual Validation", description: "Manually validate high-severity findings", toolName: "terminal", expectedOutput: "Validated vulnerabilities", validationCriteria: ["PoC created"] },
        ]
      },
      {
        name: "Exploitation",
        description: "Attempt to exploit verified vulnerabilities to demonstrate impact",
        tasks: [
          { name: "Exploit Execution", description: "Execute validated exploits with caution", toolName: "terminal", expectedOutput: "Exploitation evidence", validationCriteria: ["Access gained", "Evidence captured"] },
        ]
      },
      {
        name: "Reporting",
        description: "Document all findings with evidence and remediation recommendations",
        tasks: [
          { name: "Generate Report", description: "Compile findings into structured report", toolName: "report_finding", expectedOutput: "Assessment report", validationCriteria: ["All findings documented", "Remediation provided"] },
        ]
      }
    ]
  },
  "internal-vapt": {
    name: "Internal VAPT",
    methodology: "PTES + Active Directory Attack Path",
    phases: [
      {
        name: "Network Discovery",
        description: "Map internal network topology and identify live hosts",
        tasks: [
          { name: "Host Discovery", description: "Identify live hosts on internal segments", toolName: "nmap", toolArgs: { scanType: "ping" }, expectedOutput: "Live hosts", validationCriteria: ["Hosts enumerated"] },
          { name: "Service Mapping", description: "Map services across discovered hosts", toolName: "nmap", toolArgs: { scanType: "service" }, expectedOutput: "Service map", validationCriteria: ["Services identified"] },
        ]
      },
      {
        name: "AD Enumeration",
        description: "Enumerate Active Directory structure, users, groups, and privileges",
        tasks: [
          { name: "Domain Enum", description: "Enumerate domain controllers and trusts", toolName: "terminal", expectedOutput: "AD structure", validationCriteria: ["DCs identified", "Trusts mapped"] },
          { name: "User Enum", description: "Enumerate domain users and groups", toolName: "terminal", expectedOutput: "User list", validationCriteria: ["Users enumerated"] },
        ]
      },
      {
        name: "Vulnerability Assessment",
        description: "Identify misconfigurations and vulnerabilities in internal systems",
        tasks: [
          { name: "Vuln Scan", description: "Scan internal hosts for vulnerabilities", toolName: "nuclei", expectedOutput: "Vulnerability findings", validationCriteria: ["Vulns identified"] },
        ]
      },
      {
        name: "Privilege Escalation",
        description: "Attempt to escalate privileges through identified attack paths",
        tasks: [
          { name: "Kerberoasting", description: "Extract service account hashes", toolName: "terminal", expectedOutput: "Hashes extracted", validationCriteria: ["Hashes obtained"] },
          { name: "Lateral Movement", description: "Move laterally using obtained credentials", toolName: "terminal", expectedOutput: "Access expanded", validationCriteria: ["New access gained"] },
        ]
      },
      {
        name: "Reporting",
        description: "Document findings and attack paths with remediation",
        tasks: [
          { name: "Generate Report", description: "Document all findings", toolName: "report_finding", expectedOutput: "Report", validationCriteria: ["Findings documented"] },
        ]
      }
    ]
  },
  "web-app-pentest": {
    name: "Web Application Pentest",
    methodology: "OWASP Testing Guide v4.2",
    phases: [
      {
        name: "Information Gathering",
        description: "Fingerprint web technologies, map application structure, and identify entry points",
        tasks: [
          { name: "Tech Fingerprint", description: "Identify web frameworks and technologies", toolName: "nuclei", expectedOutput: "Technology stack", validationCriteria: ["Framework identified"] },
          { name: "Directory Enum", description: "Discover hidden endpoints and directories", toolName: "terminal", expectedOutput: "Endpoint list", validationCriteria: ["Endpoints discovered"] },
        ]
      },
      {
        name: "Authentication Testing",
        description: "Test authentication mechanisms for weaknesses",
        tasks: [
          { name: "Auth Bypass", description: "Test for authentication bypass vulnerabilities", toolName: "terminal", expectedOutput: "Auth test results", validationCriteria: ["Auth tested"] },
          { name: "Session Analysis", description: "Analyze session management", toolName: "terminal", expectedOutput: "Session analysis", validationCriteria: ["Session tested"] },
        ]
      },
      {
        name: "Injection Testing",
        description: "Test all input vectors for injection vulnerabilities (SQLi, XSS, etc.)",
        tasks: [
          { name: "SQL Injection", description: "Test for SQL injection vulnerabilities", toolName: "terminal", expectedOutput: "SQLi results", validationCriteria: ["SQLi tested"] },
          { name: "XSS Testing", description: "Test for cross-site scripting", toolName: "terminal", expectedOutput: "XSS results", validationCriteria: ["XSS tested"] },
        ]
      },
      {
        name: "Business Logic Testing",
        description: "Test application business logic for flaws",
        tasks: [
          { name: "Logic Flaws", description: "Test business logic vulnerabilities", toolName: "terminal", expectedOutput: "Logic test results", validationCriteria: ["Logic tested"] },
        ]
      },
      {
        name: "Reporting",
        description: "Document findings following OWASP categories",
        tasks: [
          { name: "Generate Report", description: "Document OWASP findings", toolName: "report_finding", expectedOutput: "OWASP report", validationCriteria: ["Findings documented"] },
        ]
      }
    ]
  },
  "api-pentest": {
    name: "API Security Testing",
    methodology: "OWASP API Security Top 10",
    phases: [
      {
        name: "API Discovery",
        description: "Discover and document all API endpoints",
        tasks: [
          { name: "Endpoint Discovery", description: "Discover API endpoints", toolName: "terminal", expectedOutput: "API endpoints", validationCriteria: ["Endpoints discovered"] },
        ]
      },
      {
        name: "Authentication & Authorization",
        description: "Test BOLA, BFLA, and authentication mechanisms",
        tasks: [
          { name: "BOLA Testing", description: "Test Broken Object Level Authorization", toolName: "terminal", expectedOutput: "BOLA results", validationCriteria: ["BOLA tested"] },
          { name: "JWT Analysis", description: "Analyze JWT implementation", toolName: "terminal", expectedOutput: "JWT analysis", validationCriteria: ["JWT tested"] },
        ]
      },
      {
        name: "Injection & Input Validation",
        description: "Test API inputs for injection vulnerabilities",
        tasks: [
          { name: "API Injection", description: "Test API injection vectors", toolName: "terminal", expectedOutput: "Injection results", validationCriteria: ["Injection tested"] },
        ]
      },
      {
        name: "Rate Limiting & DoS",
        description: "Test rate limiting and resource consumption",
        tasks: [
          { name: "Rate Limit Test", description: "Test rate limiting", toolName: "terminal", expectedOutput: "Rate limit results", validationCriteria: ["Rate limits tested"] },
        ]
      },
      {
        name: "Reporting",
        description: "Document API security findings",
        tasks: [
          { name: "Generate Report", description: "Document API findings", toolName: "report_finding", expectedOutput: "API report", validationCriteria: ["Findings documented"] },
        ]
      }
    ]
  },
  "mobile-pentest": {
    name: "Mobile Application Pentest",
    methodology: "OWASP Mobile Security Testing Guide",
    phases: [
      {
        name: "Static Analysis",
        description: "Analyze application binary and configuration",
        tasks: [
          { name: "Binary Analysis", description: "Decompile and analyze app binary", toolName: "terminal", expectedOutput: "Binary analysis", validationCriteria: ["Binary analyzed"] },
        ]
      },
      {
        name: "Dynamic Analysis",
        description: "Runtime testing of application behavior",
        tasks: [
          { name: "Runtime Testing", description: "Test app runtime behavior", toolName: "terminal", expectedOutput: "Runtime results", validationCriteria: ["Runtime tested"] },
        ]
      },
      {
        name: "Network Analysis",
        description: "Analyze network communications",
        tasks: [
          { name: "Traffic Analysis", description: "Intercept and analyze traffic", toolName: "terminal", expectedOutput: "Traffic analysis", validationCriteria: ["Traffic analyzed"] },
        ]
      },
      {
        name: "Reporting",
        description: "Document mobile security findings",
        tasks: [
          { name: "Generate Report", description: "Document findings", toolName: "report_finding", expectedOutput: "Report", validationCriteria: ["Findings documented"] },
        ]
      }
    ]
  },
  "desktop-pentest": {
    name: "Desktop Application Pentest",
    methodology: "Desktop Application Security Testing",
    phases: [
      {
        name: "Static Analysis",
        description: "Analyze application binaries and configuration",
        tasks: [
          { name: "Binary Analysis", description: "Analyze desktop binary", toolName: "terminal", expectedOutput: "Analysis results", validationCriteria: ["Binary analyzed"] },
        ]
      },
      {
        name: "Runtime Analysis",
        description: "Dynamic testing of application",
        tasks: [
          { name: "Runtime Testing", description: "Test runtime behavior", toolName: "terminal", expectedOutput: "Runtime results", validationCriteria: ["Runtime tested"] },
        ]
      },
      {
        name: "Reporting",
        description: "Document findings",
        tasks: [
          { name: "Generate Report", description: "Document findings", toolName: "report_finding", expectedOutput: "Report", validationCriteria: ["Findings documented"] },
        ]
      }
    ]
  },
  "cloud-audit": {
    name: "Cloud Security Audit",
    methodology: "CIS Benchmarks + Cloud Provider Best Practices",
    phases: [
      {
        name: "Configuration Review",
        description: "Review cloud configuration against CIS benchmarks",
        tasks: [
          { name: "IAM Review", description: "Review IAM policies", toolName: "terminal", expectedOutput: "IAM findings", validationCriteria: ["IAM reviewed"] },
          { name: "Network Config", description: "Review network configuration", toolName: "terminal", expectedOutput: "Network findings", validationCriteria: ["Network reviewed"] },
        ]
      },
      {
        name: "Access Control Audit",
        description: "Audit access controls and permissions",
        tasks: [
          { name: "Permission Audit", description: "Audit permissions", toolName: "terminal", expectedOutput: "Permission findings", validationCriteria: ["Permissions audited"] },
        ]
      },
      {
        name: "Data Security",
        description: "Review data encryption and storage security",
        tasks: [
          { name: "Encryption Audit", description: "Audit encryption", toolName: "terminal", expectedOutput: "Encryption findings", validationCriteria: ["Encryption audited"] },
        ]
      },
      {
        name: "Reporting",
        description: "Document cloud security findings",
        tasks: [
          { name: "Generate Report", description: "Document findings", toolName: "report_finding", expectedOutput: "Report", validationCriteria: ["Findings documented"] },
        ]
      }
    ]
  },
  "code-review": {
    name: "Secure Code Review",
    methodology: "OWASP Code Review Guide",
    phases: [
      {
        name: "Static Analysis",
        description: "Automated static code analysis",
        tasks: [
          { name: "SAST Scan", description: "Run static analysis tools", toolName: "terminal", expectedOutput: "SAST results", validationCriteria: ["Scan completed"] },
        ]
      },
      {
        name: "Manual Review",
        description: "Manual code review of critical paths",
        tasks: [
          { name: "Auth Code Review", description: "Review authentication code", toolName: "terminal", expectedOutput: "Auth review", validationCriteria: ["Auth reviewed"] },
          { name: "Input Validation", description: "Review input handling", toolName: "terminal", expectedOutput: "Input review", validationCriteria: ["Inputs reviewed"] },
        ]
      },
      {
        name: "Reporting",
        description: "Document code security findings",
        tasks: [
          { name: "Generate Report", description: "Document findings", toolName: "report_finding", expectedOutput: "Report", validationCriteria: ["Findings documented"] },
        ]
      }
    ]
  },
  "red-team": {
    name: "Red Team Engagement",
    methodology: "MITRE ATT&CK Framework / Cyber Kill Chain",
    phases: [
      {
        name: "Reconnaissance",
        description: "Gather intelligence (ATT&CK: Reconnaissance TA0043)",
        tasks: [
          { name: "OSINT Collection", description: "Collect open-source intelligence", toolName: "terminal", expectedOutput: "OSINT data", validationCriteria: ["Intel gathered"] },
        ]
      },
      {
        name: "Weaponization",
        description: "Develop attack capabilities (ATT&CK: Resource Development)",
        tasks: [
          { name: "Payload Dev", description: "Develop attack payloads", toolName: "terminal", expectedOutput: "Payloads ready", validationCriteria: ["Payloads created"] },
        ]
      },
      {
        name: "Delivery & Exploitation",
        description: "Deliver payload and gain initial access (ATT&CK: Initial Access TA0001)",
        tasks: [
          { name: "Initial Access", description: "Gain initial foothold", toolName: "terminal", expectedOutput: "Access gained", validationCriteria: ["Access obtained"] },
        ]
      },
      {
        name: "Persistence & Lateral Movement",
        description: "Establish persistence and move laterally (ATT&CK: Persistence, Lateral Movement)",
        tasks: [
          { name: "Persistence", description: "Establish persistence mechanisms", toolName: "terminal", expectedOutput: "Persistence established", validationCriteria: ["Persistence active"] },
          { name: "Lateral Movement", description: "Move to additional systems", toolName: "terminal", expectedOutput: "Movement achieved", validationCriteria: ["New access"] },
        ]
      },
      {
        name: "Objective Achievement",
        description: "Complete campaign objectives (ATT&CK: Exfiltration, Impact)",
        tasks: [
          { name: "Objective Complete", description: "Achieve campaign goals", toolName: "terminal", expectedOutput: "Objectives met", validationCriteria: ["Goals achieved"] },
        ]
      },
      {
        name: "Reporting",
        description: "Document red team findings and attack chain",
        tasks: [
          { name: "Generate Report", description: "Document attack path", toolName: "report_finding", expectedOutput: "Report", validationCriteria: ["Attack documented"] },
        ]
      }
    ]
  },
  "compliance-audit": {
    name: "Compliance Audit",
    methodology: "NIST Cybersecurity Framework / ISO 27001",
    phases: [
      {
        name: "Identify",
        description: "Asset management and risk assessment (NIST: Identify)",
        tasks: [
          { name: "Asset Inventory", description: "Review asset inventory", toolName: "terminal", expectedOutput: "Asset list", validationCriteria: ["Assets identified"] },
        ]
      },
      {
        name: "Protect",
        description: "Review protective controls (NIST: Protect)",
        tasks: [
          { name: "Access Control Review", description: "Review access controls", toolName: "terminal", expectedOutput: "Control findings", validationCriteria: ["Controls reviewed"] },
        ]
      },
      {
        name: "Detect",
        description: "Review detection capabilities (NIST: Detect)",
        tasks: [
          { name: "Monitoring Review", description: "Review monitoring", toolName: "terminal", expectedOutput: "Detection findings", validationCriteria: ["Detection reviewed"] },
        ]
      },
      {
        name: "Respond & Recover",
        description: "Review response and recovery plans (NIST: Respond, Recover)",
        tasks: [
          { name: "IR Review", description: "Review incident response", toolName: "terminal", expectedOutput: "IR findings", validationCriteria: ["IR reviewed"] },
        ]
      },
      {
        name: "Reporting",
        description: "Document compliance status and gaps",
        tasks: [
          { name: "Generate Report", description: "Document compliance gaps", toolName: "report_finding", expectedOutput: "Report", validationCriteria: ["Gaps documented"] },
        ]
      }
    ]
  },
  "threat-model": {
    name: "Threat Modeling",
    methodology: "STRIDE / PASTA",
    phases: [
      {
        name: "Scope Definition",
        description: "Define system boundaries and components",
        tasks: [
          { name: "System Mapping", description: "Map system architecture", toolName: "terminal", expectedOutput: "System map", validationCriteria: ["System mapped"] },
        ]
      },
      {
        name: "Threat Identification",
        description: "Identify threats using STRIDE methodology",
        tasks: [
          { name: "STRIDE Analysis", description: "Apply STRIDE categories", toolName: "terminal", expectedOutput: "Threat list", validationCriteria: ["Threats identified"] },
        ]
      },
      {
        name: "Risk Assessment",
        description: "Assess and prioritize identified threats",
        tasks: [
          { name: "Risk Ranking", description: "Rank threats by risk", toolName: "terminal", expectedOutput: "Risk rankings", validationCriteria: ["Risks ranked"] },
        ]
      },
      {
        name: "Mitigation Planning",
        description: "Define mitigation strategies",
        tasks: [
          { name: "Mitigation Plan", description: "Create mitigation plan", toolName: "terminal", expectedOutput: "Mitigations", validationCriteria: ["Mitigations defined"] },
        ]
      },
      {
        name: "Reporting",
        description: "Document threat model",
        tasks: [
          { name: "Generate Report", description: "Document threat model", toolName: "report_finding", expectedOutput: "Report", validationCriteria: ["Model documented"] },
        ]
      }
    ]
  }
};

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
    objective: AssessmentObjective,
    organizationId?: string
  ): Promise<ExecutionPlan> {
    if (!anthropic) init();

    // Step 0: Validate input
    try {
      validateObjective(objective);
    } catch (err: any) {
      Bus.publish(Events.AGENT_THINKING, {
        sessionId,
        message: `❌ Validation error: ${err.message}`,
      });
      throw err;
    }

    // Step 1: Progress - Selecting skills
    Bus.publish(Events.AGENT_THINKING, {
      sessionId,
      message: "Step 1/4: Analyzing objective and selecting skills...",
      progress: 10,
    });

    const context: AssessmentContext = {
      type: objective.type,
      target: sanitizeInput(objective.target),
      scope: objective.scope.map(s => sanitizeInput(s)),
      methodology: objective.methodology ? sanitizeInput(objective.methodology) : undefined,
      compliance: objective.compliance?.map(c => sanitizeInput(c)),
      constraints: objective.constraints?.map(c => sanitizeInput(c)),
    };

    const selectedSkills = Skills.selectForAssessment(context, MAX_SKILLS_PER_REQUEST);
    logger.info({ target: context.target, skillCount: selectedSkills.length }, "Skills selected for assessment");

    // Step 2: Progress - Building prompt
    Bus.publish(Events.AGENT_THINKING, {
      sessionId,
      message: "Step 2/4: Building system prompt with methodology...",
      progress: 30,
    });

    const methodologyTemplate = METHODOLOGY_PHASES[objective.type];
    const basePrompt = buildBasePrompt(objective.type);
    const { prompt: systemPrompt } = Skills.buildCachedSystemPrompt(
      selectedSkills.map(s => s.skill),
      basePrompt
    );

    // Step 3: Progress - Calling AI
    Bus.publish(Events.AGENT_THINKING, {
      sessionId,
      message: "Step 3/4: Generating strategic plan with Claude...",
      progress: 50,
    });

    const userPrompt = buildPlannerUserPrompt(objective, selectedSkills, methodologyTemplate);

    try {
      const response = await callWithRetry(
        () => anthropic!.messages.create({
          model: PLANNER_MODEL,
          max_tokens: PLANNER_MAX_TOKENS,
          system: systemPrompt,
          messages: [{ role: "user", content: userPrompt }],
          temperature: PLANNER_TEMPERATURE,
        }),
        sessionId
      );

      const planContent = response.content[0];
      if (planContent.type !== "text") throw new Error("Unexpected response type");

      // Step 4: Progress - Parsing response
      Bus.publish(Events.AGENT_THINKING, {
        sessionId,
        message: "Step 4/4: Parsing and validating plan...",
        progress: 80,
      });

      const plan = parsePlanFromResponse(planContent.text, objective, selectedSkills, methodologyTemplate);
      if (organizationId) plan.organizationId = organizationId;

      Bus.publish(Events.AGENT_THINKING, {
        sessionId,
        message: `✅ Created ${plan.phases.length}-phase plan using ${methodologyTemplate?.methodology ?? "standard"} methodology`,
        progress: 100,
      });

      return plan;
    } catch (err: any) {
      logger.error({ err }, "Claude API error during planning");
      Bus.publish(Events.AGENT_THINKING, {
        sessionId,
        message: `❌ Planning failed: ${err.message}. Falling back to default phases.`,
      });

      // Fallback to default phases
      return {
        id: randomUUID(),
        organizationId,
        objective,
        phases: createDefaultPhases(objective),
        selectedSkills,
        methodology: methodologyTemplate?.methodology ?? "Standard",
        estimatedDuration: estimateDuration(objective.type),
        riskLevel: estimateRiskLevel(objective.type),
        status: "draft",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
    }
  }

  /**
   * Parse AI response into ExecutionPlan with validation
   */
  export function parsePlanFromResponse(
    text: string,
    objective: AssessmentObjective,
    selectedSkills: SkillSelection[],
    methodologyTemplate: MethodologyTemplate | undefined
  ): ExecutionPlan {
    const jsonMatch = text.match(/```json\s*([\s\S]*?)\s*```/);
    let phases: PlanPhase[] = [];

    if (jsonMatch) {
      try {
        const parsed = JSON.parse(jsonMatch[1]);

        if (!parsed.phases || !Array.isArray(parsed.phases) || parsed.phases.length === 0) {
          throw new Error("Invalid phases array");
        }

        // Validate and transform each phase
        phases = parsed.phases.map((p: any, idx: number) => {
          // Get default tasks from methodology if AI didn't provide them
          const defaultPhase = methodologyTemplate?.phases[idx];
          const defaultTasks = defaultPhase?.tasks ?? [];

          // Build tasks from AI response or use defaults
          const tasks: PlanTask[] = (p.tasks && Array.isArray(p.tasks) && p.tasks.length > 0)
            ? p.tasks.map((t: any, tIdx: number) => ({
              id: t.id ?? `task_${idx + 1}_${tIdx + 1}`,
              name: t.name ?? `Task ${tIdx + 1}`,
              description: t.description ?? "",
              toolName: t.toolName ?? "terminal",
              toolArgs: t.toolArgs ?? {},
              skillId: t.skillId,
              expectedOutput: t.expectedOutput ?? "Task output",
              validationCriteria: t.validationCriteria ?? ["Task completed"],
              status: "pending" as const,
            }))
            : defaultTasks.map((t, tIdx) => ({
              id: `task_${idx + 1}_${tIdx + 1}`,
              ...t,
              status: "pending" as const,
            }));

          return {
            id: p.id ?? `phase_${idx + 1}`,
            name: p.name ?? defaultPhase?.name ?? `Phase ${idx + 1}`,
            description: p.description ?? defaultPhase?.description ?? "",
            tasks,
            dependencies: p.dependencies ?? (idx > 0 ? [`phase_${idx}`] : []),
            status: "pending" as const,
          };
        });

      } catch (parseErr) {
        logger.warn({ parseErr }, "JSON parse failed, using methodology defaults");
        phases = createDefaultPhases(objective);
      }
    } else {
      logger.warn("No JSON block found in AI response, using methodology defaults");
      phases = createDefaultPhases(objective);
    }

    return {
      id: randomUUID(),
      objective,
      phases,
      selectedSkills,
      methodology: methodologyTemplate?.methodology ?? "Standard",
      estimatedDuration: estimateDuration(objective.type),
      riskLevel: estimateRiskLevel(objective.type),
      status: "draft",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  }

  /**
   * Create default phases based on assessment methodology
   */
  export function createDefaultPhases(objective: AssessmentObjective): PlanPhase[] {
    const template = METHODOLOGY_PHASES[objective.type];

    if (template) {
      return template.phases.map((phase, idx) => ({
        id: `phase_${idx + 1}`,
        name: phase.name,
        description: phase.description,
        tasks: phase.tasks.map((task, tIdx) => ({
          id: `task_${idx + 1}_${tIdx + 1}`,
          ...task,
          status: "pending" as const,
        })),
        dependencies: idx > 0 ? [`phase_${idx}`] : [],
        status: "pending" as const,
      }));
    }

    // Fallback for unknown types
    return [
      {
        id: "phase_1",
        name: "Reconnaissance",
        description: `Information gathering for ${objective.type}`,
        tasks: [
          { id: "task_1_1", name: "Initial Scan", description: "Perform initial reconnaissance", toolName: "nmap", expectedOutput: "Scan results", validationCriteria: ["Scan completed"], status: "pending" as const },
        ],
        dependencies: [],
        status: "pending" as const,
      },
      {
        id: "phase_2",
        name: "Assessment",
        description: `Core assessment activities for ${objective.type}`,
        tasks: [
          { id: "task_2_1", name: "Vulnerability Assessment", description: "Identify vulnerabilities", toolName: "nuclei", expectedOutput: "Vulnerability list", validationCriteria: ["Assessment completed"], status: "pending" as const },
        ],
        dependencies: ["phase_1"],
        status: "pending" as const,
      },
      {
        id: "phase_3",
        name: "Reporting",
        description: "Document and report findings",
        tasks: [
          { id: "task_3_1", name: "Generate Report", description: "Compile final report", toolName: "report_finding", expectedOutput: "Assessment report", validationCriteria: ["Report generated"], status: "pending" as const },
        ],
        dependencies: ["phase_2"],
        status: "pending" as const,
      },
    ];
  }

  /**
   * Build user prompt with methodology context
   */
  export function buildPlannerUserPrompt(
    objective: AssessmentObjective,
    skills: SkillSelection[],
    template: MethodologyTemplate | undefined
  ): string {
    const safeTarget = sanitizeInput(objective.target);
    const safeScope = objective.scope.map(s => sanitizeInput(s)).join(", ");
    const safeConstraints = objective.constraints?.map(c => sanitizeInput(c)).join(", ");

    return `Create a strategic execution plan for this security assessment:

## Assessment Objective
- **Type**: ${objective.type}
- **Target**: ${safeTarget}
- **Scope**: ${safeScope}
${safeConstraints ? `- **Constraints**: ${safeConstraints}` : ""}

## Methodology: ${template?.methodology ?? "Industry Standard"}
Reference phases:
${template?.phases.map((p, i) => `${i + 1}. ${p.name}: ${p.description}`).join("\n") ?? "Standard penetration testing methodology"}

## Selected Skills
${skills.map(s => `- ${s.skill.displayTitle}`).join("\n")}

## Output Requirements
Return a JSON plan with ${template?.phases.length ?? "3-5"} phases matching the methodology above.
Include specific tasks for each phase with toolName and expectedOutput.

\`\`\`json
{
  "phases": [
    {
      "id": "phase_1",
      "name": "Phase Name",
      "description": "Detailed objective for the agentic executor",
      "tasks": [
        {
          "id": "task_1_1",
          "name": "Task Name",
          "description": "What to do",
          "toolName": "nmap|nuclei|terminal|report_finding",
          "expectedOutput": "Expected result",
          "validationCriteria": ["Criterion 1", "Criterion 2"]
        }
      ]
    }
  ]
}
\`\`\``;
  }

  /**
   * Estimate duration based on assessment type
   */
  export function estimateDuration(type: AssessmentType): string {
    const estimates: Record<AssessmentType, string> = {
      "external-vapt": "3-5 days",
      "internal-vapt": "5-7 days",
      "web-app-pentest": "2-4 days",
      "api-pentest": "2-3 days",
      "mobile-pentest": "3-5 days",
      "desktop-pentest": "2-4 days",
      "cloud-audit": "3-5 days",
      "code-review": "2-5 days",
      "red-team": "2-4 weeks",
      "compliance-audit": "1-2 weeks",
      "threat-model": "1-2 days",
    };
    return estimates[type] ?? "TBD";
  }

  /**
   * Estimate risk level based on assessment type
   */
  export function estimateRiskLevel(type: AssessmentType): "low" | "medium" | "high" {
    const riskMap: Record<AssessmentType, "low" | "medium" | "high"> = {
      "external-vapt": "high",
      "internal-vapt": "high",
      "web-app-pentest": "medium",
      "api-pentest": "medium",
      "mobile-pentest": "medium",
      "desktop-pentest": "medium",
      "cloud-audit": "medium",
      "code-review": "low",
      "red-team": "high",
      "compliance-audit": "low",
      "threat-model": "low",
    };
    return riskMap[type] ?? "medium";
  }
}

/**
 * Build dynamic base prompt based on assessment type
 */
function buildBasePrompt(assessmentType: AssessmentType): string {
  const template = METHODOLOGY_PHASES[assessmentType];
  const phaseList = template?.phases.map((p, i) => `${i + 1}. **${p.name}**: ${p.description}`).join("\n") ?? "";

  return `You are a strategic security assessment planner for CISOai.

## Your Methodology: ${template?.methodology ?? "Industry Standard Security Testing"}

Follow this phase structure for ${template?.name ?? assessmentType}:
${phaseList}

### Planning Principles:
1. **Methodology First**: Strictly follow ${template?.methodology ?? "PTES/OWASP"} standards
2. **Phase Objectives**: Each phase must have clear, actionable objectives
3. **Task Specificity**: Define concrete tasks with expected outputs
4. **Agent Guidance**: Provide specific instructions for the agentic executor
5. **Adaptive Context**: Allow pivoting based on findings

### Available Tools:
- **nmap**: Network discovery and port scanning
- **nuclei**: Vulnerability scanning with templates
- **terminal**: Command execution (USE WITH CAUTION)
- **status_update**: UI progress feedback
- **report_finding**: Document security findings

### Task Definition Guidelines:
Each task should specify:
- toolName: Which tool to use
- expectedOutput: What result to expect
- validationCriteria: How to validate success`;
}

export default Planner;





