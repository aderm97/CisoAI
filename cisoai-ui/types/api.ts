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

// =============================================================================
// Asset Types
// =============================================================================

export interface Asset {
  id: string;
  name: string;
  target: string;
  type: string;
  environment?: string;
  organizationId: string;
  createdAt: string;
  updatedAt: string;
  _count?: {
    assetTTPs: number;
  };
}

export interface AssetTTP {
  id: string;
  assetId: string;
  techniqueId: string;
  techniqueName: string;
  tacticId: string;
  tacticName: string;
  status: "NOT_STARTED" | "IN_PROGRESS" | "MITIGATED" | "ACCEPTED";
  coverage: number;
  priority: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ThreatModel {
  asset: Asset;
  ttps: AssetTTP[];
  stats: {
    total: number;
    mitigated: number;
    inProgress: number;
    notStarted: number;
    coverage: number;
  };
}

// =============================================================================
// Finding Types (Extended)
// =============================================================================

export interface FindingDetail {
  id: string;
  title: string;
  description: string;
  severity: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | "INFO";
  status: "OPEN" | "CONFIRMED" | "FALSE_POSITIVE" | "FIXED" | "ACCEPTED";
  cwe?: string;
  cvss?: number;
  affectedAsset?: string;
  evidence?: string;
  remediation?: string;
  triageNote?: string;
  assessmentId: string;
  createdAt: string;
  updatedAt: string;
  attachments?: Attachment[];
}

export interface Attachment {
  id: string;
  type: "SCREENSHOT" | "VIDEO" | "LOG" | "OTHER";
  url: string;
  findingId: string;
}

// =============================================================================
// MITRE Coverage Types
// =============================================================================

export interface CoverageMatrix {
  tactics: TacticCoverage[];
  overallCoverage: number;
}

export interface TacticCoverage {
  id: string;
  name: string;
  techniques: TechniqueCoverage[];
  coverage: number;
}

export interface TechniqueCoverage {
  id: string;
  name: string;
  status: "NOT_STARTED" | "IN_PROGRESS" | "MITIGATED" | "ACCEPTED";
  coverage: number;
}

// =============================================================================
// Report Types
// =============================================================================

export interface ReportConfig {
  title: string;
  companyLogoUrl?: string;
  executiveSummary?: string;
  includeFullLogs?: boolean;
}

export interface ReportStats {
  total: number;
  critical: number;
  high: number;
  medium: number;
  low: number;
  riskScore: number;
}

// =============================================================================
// Feed Types
// =============================================================================

export interface FeedItem {
  id: string;
  type: "ASSESSMENT" | "FINDING" | "REMEDIATION" | "ALERT" | "SYSTEM";
  title: string;
  description: string;
  department?: string;
  impact?: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  metadata?: Record<string, unknown>;
  createdAt: string;
}