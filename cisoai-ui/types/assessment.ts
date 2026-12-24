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

export type AssessmentStatus = "draft" | "approved" | "in_progress" | "completed" | "failed";

export type RiskLevel = "low" | "medium" | "high";

export interface AssessmentObjective {
  type: AssessmentType;
  target: string;
  scope: string[];
  constraints?: string[];
  compliance?: string[];
  methodology?: string;
  priority?: "speed" | "thoroughness" | "stealth";
}

export interface Assessment {
  id: string;
  objective: AssessmentObjective;
  status: AssessmentStatus;
  riskLevel: RiskLevel;
  estimatedDuration: string;
  createdAt: string;
  updatedAt: string;
  phases: PlanPhase[];
  selectedSkills: SkillSelection[];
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
  severity: "critical" | "high" | "medium" | "low" | "info" | "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | "INFO";
  title: string;
  description: string;
  evidence?: string;
  remediation?: string;
  cwe?: string;
  cvss?: number;
  affectedAsset?: string;
  attachments?: Array<{ url: string; type: "IMAGE" | "PDF" | "TEXT" | "LINK" }>;
  assessmentId?: string;
  createdAt?: string;
  tool?: string;
  status?: string;
  triageStatus?: string;
  revalidationStatus?: string;
  closureReason?: string;
  closureJustification?: string;
  assignedTo?: { id: string; name: string; email: string };
}

export interface SkillSelection {
  skill: Skill;
  score: number;
  reason: string;
}

export interface Skill {
  id: string;
  displayTitle: string;
  description: string;
  category: SkillCategory;
  tags: string[];
  source: "anthropic" | "custom";
  tokenEstimate: number;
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