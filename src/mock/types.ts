/**
 * Mock Telemetry Types
 * 
 * Type definitions for demo mode mock data.
 */

import type { AssessmentType } from "../agents/skills.js";

export interface MockLogEntry {
    timestamp: string;
    level: "info" | "warn" | "error" | "debug";
    phase: string;
    tool?: string;
    message: string;
    metadata?: Record<string, unknown>;
}

export interface MockFinding {
    id: string;
    title: string;
    severity: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | "INFO";
    category: string;
    asset: string;
    description: string;
    evidence?: string;
    remediation?: string;
    cvss?: number;
    cwe?: string;
}

export interface MockTelemetryData {
    assessmentType: AssessmentType;
    target: string;
    logs: MockLogEntry[];
    findings: MockFinding[];
    streamDelayMs: number;
    totalDurationMs: number;
}

export interface MockTelemetryConfig {
    fastMode?: boolean;
    includeErrors?: boolean;
    findingCount?: number;
}
