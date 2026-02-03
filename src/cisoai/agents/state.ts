/**
 * CisoAI Agent State Management
 *
 * Assessment state machine and finding tracking.
 */

import { randomUUID } from "crypto";
import type {
    AssessmentPhase,
    AssessmentStatus,
    Finding,
    FindingStatus,
    Severity,
} from "../core/types.js";

// =============================================================================
// Assessment State
// =============================================================================

export interface AssessmentState {
    id: string;
    organizationId: string;
    sessionId: string;
    target: string;
    scope: string[];
    excludedTargets: string[];
    phase: AssessmentPhase;
    status: AssessmentStatus;
    findings: Finding[];
    discoveredHosts: string[];
    discoveredPorts: Map<string, number[]>;
    technologies: string[];
    phaseHistory: PhaseTransition[];
    startedAt: Date;
    completedAt?: Date;
    error?: string;
}

export interface PhaseTransition {
    from: AssessmentPhase;
    to: AssessmentPhase;
    timestamp: Date;
    reason: string;
}

// =============================================================================
// State Factory
// =============================================================================

export function createAssessmentState(
    organizationId: string,
    sessionId: string,
    target: string,
    scope: string[],
    excludedTargets: string[] = []
): AssessmentState {
    return {
        id: randomUUID(),
        organizationId,
        sessionId,
        target,
        scope: scope.length > 0 ? scope : [target],
        excludedTargets,
        phase: "SCOPE",
        status: "PENDING",
        findings: [],
        discoveredHosts: [],
        discoveredPorts: new Map(),
        technologies: [],
        phaseHistory: [],
        startedAt: new Date(),
    };
}

// =============================================================================
// State Transitions
// =============================================================================

const PHASE_ORDER: AssessmentPhase[] = [
    "SCOPE",
    "RECON",
    "SCAN",
    "VALIDATE",
    "EXPLOIT",
    "REPORT",
];

const VALID_TRANSITIONS: Record<AssessmentPhase, AssessmentPhase[]> = {
    SCOPE: ["RECON"],
    RECON: ["SCAN", "SCOPE"], // Can go back to SCOPE if issues
    SCAN: ["VALIDATE", "RECON"], // Can re-run recon
    VALIDATE: ["EXPLOIT", "REPORT", "SCAN"], // Skip exploit or re-scan
    EXPLOIT: ["REPORT", "VALIDATE"], // Can re-validate
    REPORT: [], // Terminal state
};

export function canTransition(from: AssessmentPhase, to: AssessmentPhase): boolean {
    return VALID_TRANSITIONS[from]?.includes(to) ?? false;
}

export function transitionPhase(
    state: AssessmentState,
    to: AssessmentPhase,
    reason: string
): AssessmentState {
    if (!canTransition(state.phase, to)) {
        throw new Error(
            `Invalid phase transition from ${state.phase} to ${to}`
        );
    }

    const transition: PhaseTransition = {
        from: state.phase,
        to,
        timestamp: new Date(),
        reason,
    };

    return {
        ...state,
        phase: to,
        phaseHistory: [...state.phaseHistory, transition],
    };
}

export function getPhaseIndex(phase: AssessmentPhase): number {
    return PHASE_ORDER.indexOf(phase);
}

export function getNextPhase(current: AssessmentPhase): AssessmentPhase | null {
    const idx = PHASE_ORDER.indexOf(current);
    if (idx === -1 || idx >= PHASE_ORDER.length - 1) {
        return null;
    }
    return PHASE_ORDER[idx + 1];
}

// =============================================================================
// Finding Management
// =============================================================================

export function createFinding(
    severity: Severity,
    title: string,
    description: string,
    affectedAsset: string,
    phase: AssessmentPhase,
    task?: string
): Finding {
    return {
        id: randomUUID(),
        severity,
        title,
        description,
        affectedAsset,
        phase,
        task,
        status: "DISCOVERED",
        validationAttempts: 0,
    };
}

export function addFinding(state: AssessmentState, finding: Finding): AssessmentState {
    return {
        ...state,
        findings: [...state.findings, finding],
    };
}

export function updateFindingStatus(
    state: AssessmentState,
    findingId: string,
    status: FindingStatus,
    reason?: string
): AssessmentState {
    const findings = state.findings.map((f) => {
        if (f.id === findingId) {
            return {
                ...f,
                status,
                validationAttempts: f.validationAttempts + 1,
                validationReason: reason,
            };
        }
        return f;
    });

    return { ...state, findings };
}

export function getFindingsByStatus(
    state: AssessmentState,
    status: FindingStatus
): Finding[] {
    return state.findings.filter((f) => f.status === status);
}

export function getFindingsBySeverity(
    state: AssessmentState,
    severity: Severity
): Finding[] {
    return state.findings.filter((f) => f.severity === severity);
}

export function getConfirmedFindings(state: AssessmentState): Finding[] {
    return getFindingsByStatus(state, "CONFIRMED");
}

export function getPendingValidationFindings(state: AssessmentState): Finding[] {
    return state.findings.filter(
        (f) => f.status === "DISCOVERED" || f.status === "NEEDS_RETEST"
    );
}

// =============================================================================
// Discovery Tracking
// =============================================================================

export function addDiscoveredHost(
    state: AssessmentState,
    host: string
): AssessmentState {
    if (state.discoveredHosts.includes(host)) {
        return state;
    }
    return {
        ...state,
        discoveredHosts: [...state.discoveredHosts, host],
    };
}

export function addDiscoveredPorts(
    state: AssessmentState,
    host: string,
    ports: number[]
): AssessmentState {
    const existingPorts = state.discoveredPorts.get(host) ?? [];
    const newPorts = [...new Set([...existingPorts, ...ports])];
    const newMap = new Map(state.discoveredPorts);
    newMap.set(host, newPorts);

    return {
        ...state,
        discoveredPorts: newMap,
    };
}

export function addTechnology(
    state: AssessmentState,
    tech: string
): AssessmentState {
    if (state.technologies.includes(tech)) {
        return state;
    }
    return {
        ...state,
        technologies: [...state.technologies, tech],
    };
}

// =============================================================================
// State Summary
// =============================================================================

export interface AssessmentSummary {
    id: string;
    target: string;
    phase: AssessmentPhase;
    status: AssessmentStatus;
    duration: number; // ms
    findingCounts: Record<Severity, number>;
    confirmedFindings: number;
    falsePositives: number;
    pendingValidation: number;
    hostsDiscovered: number;
    technologiesFound: number;
}

export function getAssessmentSummary(state: AssessmentState): AssessmentSummary {
    const now = state.completedAt ?? new Date();
    const duration = now.getTime() - state.startedAt.getTime();

    const findingCounts: Record<Severity, number> = {
        critical: 0,
        high: 0,
        medium: 0,
        low: 0,
        info: 0,
    };

    for (const f of state.findings) {
        findingCounts[f.severity]++;
    }

    return {
        id: state.id,
        target: state.target,
        phase: state.phase,
        status: state.status,
        duration,
        findingCounts,
        confirmedFindings: getConfirmedFindings(state).length,
        falsePositives: getFindingsByStatus(state, "FALSE_POSITIVE").length,
        pendingValidation: getPendingValidationFindings(state).length,
        hostsDiscovered: state.discoveredHosts.length,
        technologiesFound: state.technologies.length,
    };
}



