import { type ExecutionPlan } from "./planner.js";

export type AssessmentStatus = "RUNNING" | "PAUSED" | "STOPPED" | "COMPLETED";

export interface ExecutorConfig {
    sessionId?: string;
    plan?: ExecutionPlan;
    target: string;
    interactive: boolean;
    autoApproveRisk: "none" | "low" | "medium";
    maxFindingsPerPhase?: number;
    timeout?: number;
    scanIntensity?: "stealth" | "balanced" | "aggressive" | "extreme";
    thinkingMode?: "standard" | "deep" | "ultrathink";
    scheduleId?: string;
    name?: string;
    type?: string;
    scope?: string[];
    organizationId?: string;
    createdById?: string;
    immediate?: boolean;
    /** Assessment ID for database operations */
    assessmentId?: string;
    /** Enable demo mode - bypasses real scanners, uses mock telemetry */
    isDemoMode?: boolean;
}

export interface ExecutorResult {
    success: boolean;
    planId: string;
    findings: Finding[];
    phasesCompleted: number;
    tasksCompleted: number;
    tasksSkipped: number;
    duration: number;
    errors: string[];
    thinkingMode: string;
    reportPath?: string;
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
    phase?: string;
    task?: string;
    attachments?: Array<{ url: string; type: "IMAGE" | "PDF" | "TEXT" | "LINK" }>;
}

export interface ThinkingConfig {
    model: string;
    temperature: number;
    thinking: { type: "enabled"; budget_tokens: number } | null;
}
