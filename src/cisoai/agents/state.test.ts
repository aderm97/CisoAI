/**
 * Unit Tests for CisoAI Assessment State Machine
 * 
 * Tests state transitions, finding management, and discovery tracking
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
    createAssessmentState,
    transitionPhase,
    canTransition,
    getNextPhase,
    getPhaseIndex,
    createFinding,
    addFinding,
    updateFindingStatus,
    getFindingsByStatus,
    getFindingsBySeverity,
    getConfirmedFindings,
    getPendingValidationFindings,
    addDiscoveredHost,
    addDiscoveredPorts,
    addTechnology,
    getAssessmentSummary,
    type AssessmentState,
} from './state.js';
import type { Severity, FindingStatus } from '../core/types.js';

describe('Assessment State Machine', () => {
    let state: AssessmentState;

    beforeEach(() => {
        state = createAssessmentState(
            'org-123',
            'session-456',
            'example.com',
            ['*.example.com', '192.168.1.0/24'],
            ['internal.example.com']
        );
    });

    describe('createAssessmentState', () => {
        it('should create state with correct initial values', () => {
            expect(state.organizationId).toBe('org-123');
            expect(state.sessionId).toBe('session-456');
            expect(state.target).toBe('example.com');
            expect(state.scope).toEqual(['*.example.com', '192.168.1.0/24']);
            expect(state.excludedTargets).toEqual(['internal.example.com']);
            expect(state.phase).toBe('SCOPE');
            expect(state.status).toBe('PENDING');
            expect(state.findings).toEqual([]);
            expect(state.discoveredHosts).toEqual([]);
            expect(state.technologies).toEqual([]);
        });

        it('should generate unique IDs', () => {
            const state2 = createAssessmentState('org', 'sess', 'target', []);
            expect(state.id).not.toBe(state2.id);
        });
    });

    describe('Phase Transitions', () => {
        it('should allow valid forward transitions', () => {
            expect(canTransition('SCOPE', 'RECON')).toBe(true);
            expect(canTransition('RECON', 'SCAN')).toBe(true);
            expect(canTransition('SCAN', 'VALIDATE')).toBe(true);
            expect(canTransition('VALIDATE', 'EXPLOIT')).toBe(true);
            expect(canTransition('EXPLOIT', 'REPORT')).toBe(true);
        });

        it('should allow skipping phases', () => {
            expect(canTransition('VALIDATE', 'REPORT')).toBe(true); // Skip exploit
        });

        it('should allow backward transitions where defined', () => {
            expect(canTransition('SCAN', 'RECON')).toBe(true); // Re-run recon
            expect(canTransition('VALIDATE', 'SCAN')).toBe(true); // Re-scan
        });

        it('should reject invalid transitions', () => {
            expect(canTransition('REPORT', 'SCOPE')).toBe(false); // Terminal
            expect(canTransition('SCOPE', 'REPORT')).toBe(false); // Skip too much
        });

        it('should transition phase and record history', () => {
            const newState = transitionPhase(state, 'RECON', 'Starting reconnaissance');

            expect(newState.phase).toBe('RECON');
            // Note: transitionPhase does not change status - that's handled elsewhere
            expect(newState.phaseHistory).toHaveLength(1);
            expect(newState.phaseHistory[0].from).toBe('SCOPE');
            expect(newState.phaseHistory[0].to).toBe('RECON');
            expect(newState.phaseHistory[0].reason).toBe('Starting reconnaissance');
        });

        it('should throw on invalid transition', () => {
            expect(() => transitionPhase(state, 'REPORT', 'Invalid'))
                .toThrow('Invalid phase transition');
        });

        it('should get correct phase index', () => {
            expect(getPhaseIndex('SCOPE')).toBe(0);
            expect(getPhaseIndex('RECON')).toBe(1);
            expect(getPhaseIndex('REPORT')).toBe(5);
        });

        it('should get next phase correctly', () => {
            expect(getNextPhase('SCOPE')).toBe('RECON');
            expect(getNextPhase('EXPLOIT')).toBe('REPORT');
            expect(getNextPhase('REPORT')).toBeNull();
        });
    });

    describe('Finding Management', () => {
        it('should create finding with all required fields', () => {
            const finding = createFinding(
                'high' as Severity,
                'SQL Injection',
                'Found SQL injection in login form',
                'example.com/login',
                'SCAN',
                'sqlmap-scan'
            );

            expect(finding.severity).toBe('high');
            expect(finding.title).toBe('SQL Injection');
            expect(finding.description).toBe('Found SQL injection in login form');
            expect(finding.affectedAsset).toBe('example.com/login');
            expect(finding.phase).toBe('SCAN');
            expect(finding.task).toBe('sqlmap-scan');
            expect(finding.status).toBe('DISCOVERED');
            expect(finding.id).toBeDefined();
        });

        it('should add finding to state immutably', () => {
            const finding = createFinding('critical' as Severity, 'RCE', 'Remote code execution', 'target.com', 'SCAN');
            const newState = addFinding(state, finding);

            expect(newState.findings).toHaveLength(1);
            expect(newState.findings[0].id).toBe(finding.id);
            expect(state.findings).toHaveLength(0); // Original unchanged
        });

        it('should update finding status', () => {
            const finding = createFinding('medium' as Severity, 'XSS', 'Cross-site scripting', 'app.com', 'SCAN');
            let newState = addFinding(state, finding);
            newState = updateFindingStatus(newState, finding.id, 'CONFIRMED' as FindingStatus, 'Manually verified');

            const updated = newState.findings.find(f => f.id === finding.id);
            expect(updated?.status).toBe('CONFIRMED');
        });

        it('should filter findings by status', () => {
            const f1 = createFinding('high' as Severity, 'F1', 'Desc', 'asset1', 'SCAN');
            const f2 = createFinding('medium' as Severity, 'F2', 'Desc', 'asset2', 'SCAN');
            let newState = addFinding(state, f1);
            newState = addFinding(newState, f2);
            newState = updateFindingStatus(newState, f1.id, 'CONFIRMED' as FindingStatus);

            expect(getFindingsByStatus(newState, 'CONFIRMED' as FindingStatus)).toHaveLength(1);
            expect(getFindingsByStatus(newState, 'DISCOVERED' as FindingStatus)).toHaveLength(1);
        });

        it('should filter findings by severity', () => {
            const f1 = createFinding('critical' as Severity, 'F1', 'Desc', 'asset1', 'SCAN');
            const f2 = createFinding('high' as Severity, 'F2', 'Desc', 'asset2', 'SCAN');
            const f3 = createFinding('critical' as Severity, 'F3', 'Desc', 'asset3', 'SCAN');
            let newState = addFinding(state, f1);
            newState = addFinding(newState, f2);
            newState = addFinding(newState, f3);

            expect(getFindingsBySeverity(newState, 'critical' as Severity)).toHaveLength(2);
            expect(getFindingsBySeverity(newState, 'high' as Severity)).toHaveLength(1);
            expect(getFindingsBySeverity(newState, 'low' as Severity)).toHaveLength(0);
        });

        it('should get confirmed findings', () => {
            const f1 = createFinding('high' as Severity, 'F1', 'Desc', 'asset1', 'SCAN');
            const f2 = createFinding('medium' as Severity, 'F2', 'Desc', 'asset2', 'SCAN');
            let newState = addFinding(state, f1);
            newState = addFinding(newState, f2);
            newState = updateFindingStatus(newState, f1.id, 'CONFIRMED' as FindingStatus);
            newState = updateFindingStatus(newState, f2.id, 'FALSE_POSITIVE' as FindingStatus);

            expect(getConfirmedFindings(newState)).toHaveLength(1);
        });

        it('should get pending validation findings', () => {
            const f1 = createFinding('high' as Severity, 'F1', 'Desc', 'asset1', 'SCAN');
            const f2 = createFinding('medium' as Severity, 'F2', 'Desc', 'asset2', 'SCAN');
            let newState = addFinding(state, f1);
            newState = addFinding(newState, f2);
            newState = updateFindingStatus(newState, f1.id, 'CONFIRMED' as FindingStatus);

            // One should still be in DISCOVERED/pending state
            expect(getPendingValidationFindings(newState)).toHaveLength(1);
        });
    });

    describe('Discovery Tracking', () => {
        it('should add discovered host', () => {
            const newState = addDiscoveredHost(state, '192.168.1.10');
            expect(newState.discoveredHosts).toContain('192.168.1.10');
        });

        it('should not duplicate hosts', () => {
            let newState = addDiscoveredHost(state, '192.168.1.10');
            newState = addDiscoveredHost(newState, '192.168.1.10');
            expect(newState.discoveredHosts).toHaveLength(1);
        });

        it('should add discovered ports for host', () => {
            const newState = addDiscoveredPorts(state, '192.168.1.10', [22, 80, 443]);
            expect(newState.discoveredPorts.get('192.168.1.10')).toEqual([22, 80, 443]);
        });

        it('should merge ports for same host', () => {
            let newState = addDiscoveredPorts(state, '192.168.1.10', [22, 80]);
            newState = addDiscoveredPorts(newState, '192.168.1.10', [443, 8080]);
            expect(newState.discoveredPorts.get('192.168.1.10')).toEqual([22, 80, 443, 8080]);
        });

        it('should add technology', () => {
            const newState = addTechnology(state, 'Apache/2.4');
            expect(newState.technologies).toContain('Apache/2.4');
        });

        it('should not duplicate technologies', () => {
            let newState = addTechnology(state, 'nginx');
            newState = addTechnology(newState, 'nginx');
            expect(newState.technologies).toHaveLength(1);
        });
    });

    describe('Assessment Summary', () => {
        it('should generate correct summary', () => {
            // Add some findings
            const f1 = createFinding('critical' as Severity, 'F1', 'Desc', 'asset1', 'SCAN');
            const f2 = createFinding('high' as Severity, 'F2', 'Desc', 'asset2', 'SCAN');
            const f3 = createFinding('medium' as Severity, 'F3', 'Desc', 'asset3', 'SCAN');
            let testState = addFinding(state, f1);
            testState = addFinding(testState, f2);
            testState = addFinding(testState, f3);
            testState = updateFindingStatus(testState, f1.id, 'CONFIRMED' as FindingStatus);
            testState = updateFindingStatus(testState, f3.id, 'FALSE_POSITIVE' as FindingStatus);

            // Add discoveries
            testState = addDiscoveredHost(testState, '10.0.0.1');
            testState = addDiscoveredHost(testState, '10.0.0.2');
            testState = addTechnology(testState, 'nginx');

            const summary = getAssessmentSummary(testState);

            expect(summary.id).toBe(testState.id);
            expect(summary.target).toBe('example.com');
            expect(summary.findingCounts.critical).toBe(1);
            expect(summary.findingCounts.high).toBe(1);
            expect(summary.findingCounts.medium).toBe(1);
            expect(summary.confirmedFindings).toBe(1);
            expect(summary.falsePositives).toBe(1);
            expect(summary.pendingValidation).toBe(1);
            expect(summary.hostsDiscovered).toBe(2);
            expect(summary.technologiesFound).toBe(1);
        });
    });
});



