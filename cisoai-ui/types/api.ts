import type { Assessment, AssessmentObjective, AssessmentType, Finding, Skill } from "./assessment";

export interface CreateAssessmentRequest {
  type: AssessmentType;
  target: string;
  scope: string[];
  constraints?: string[];
  compliance?: string[];
  methodology?: string;
  priority?: "speed" | "thoroughness" | "stealth";
}

export interface CreateAssessmentResponse {
  planId: string;
  phases: number;
  taskCount: number;
  skills: Array<{
    id: string;
    name: string;
    score: number;
    reason: string;
  }>;
  estimatedDuration: string;
  riskLevel: string;
  status: string;
  plan: Assessment;
}

export interface ExecuteAssessmentRequest extends CreateAssessmentRequest {
  autoApprove?: boolean;
}

export interface SSEEvent {
  type: string;
  data: unknown;
}

export interface SkillsResponse {
  count: number;
  skills: Array<{
    id: string;
    name: string;
    description: string;
    category: string;
    tags: string[];
    source: string;
    tokenEstimate: number;
  }>;
}

export interface AssessmentTypesResponse {
  types: Array<{
    id: AssessmentType;
    name: string;
    description: string;
    defaultSkillCount: number;
  }>;
}

export interface DashboardStats {
  activeAssessments: number;
  totalFindings: number;
  criticalIssues: number;
  completionRate: number;
}

export interface ActivityEvent {
  id: string;
  type: "assessment_started" | "assessment_completed" | "finding_discovered" | "approval_required";
  message: string;
  timestamp: string;
  metadata?: Record<string, unknown>;
}