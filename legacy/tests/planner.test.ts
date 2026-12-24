/**
 * Unit Tests for CISOai Planning System
 */

import { describe, it, expect, vi } from 'vitest';
import { Planner, sanitizeInput, validateObjective } from '../../planner.js';

// Mock Anthropic SDK
vi.mock('@anthropic-ai/sdk', () => {
    return {
        default: vi.fn().mockImplementation(() => ({
            messages: {
                create: vi.fn(),
            },
        })),
    };
});

describe('CISOai Planner', () => {
    describe('Security Helpers', () => {
        it('should sanitize input by removing potentially dangerous characters', () => {
            const dirty = 'Hello <script>alert(1)</script> { "key": "val" }';
            const clean = sanitizeInput(dirty);

            expect(clean).not.toContain('<script>');
            expect(clean).not.toContain('{');
            expect(clean).not.toContain('}');
        });

        it('should enforce maximum length on sanitized input', () => {
            const longInput = 'A'.repeat(1000);
            const sanitized = sanitizeInput(longInput, 100);
            expect(sanitized.length).toBeLessThanOrEqual(100);
        });

        it('should validate valid objectives', () => {
            const valid = {
                type: 'web-app-pentest' as any,
                target: 'https://example.com',
                scope: ['example.com']
            };
            expect(() => validateObjective(valid)).not.toThrow();
        });

        it('should throw on invalid objectives', () => {
            // Missing target
            const invalid = {
                type: 'web-app-pentest' as any,
                scope: []
            } as any;
            expect(() => validateObjective(invalid)).toThrow();
        });
    });

    describe('Plan Generation Logic', () => {
        const mockObjective = {
            type: 'web-app-pentest' as any,
            target: 'https://test.com',
            scope: ['*.test.com'],
            methodology: 'PTES'
        };

        it('should create default phases based on methodology', () => {
            const phases = Planner.createDefaultPhases(mockObjective);
            expect(phases.length).toBeGreaterThan(0);
            expect(phases[0].name.toLowerCase()).toContain('information');
        });

        it('should parse valid AI response into ExecutionPlan', () => {
            const aiResponse = `Here is the plan:
\`\`\`json
{
    "phases": [
        {
            "name": "Discovery",
            "description": "Scan targets",
            "tasks": [{ "name": "Nmap Scan", "description": "Run nmap", "expectedOutput": "Ports" }]
        }
    ],
    "estimatedDuration": "4 hours",
    "riskLevel": "medium"
}
\`\`\``;

            const plan = Planner.parsePlanFromResponse(
                aiResponse,
                mockObjective,
                [],
                undefined
            );

            expect(plan.phases).toHaveLength(1);
            expect(plan.phases[0].name).toBe('Discovery');
            expect(plan.riskLevel).toBe('medium');
            expect(plan.status).toBe('draft');
        });

        it('should handle malformed AI response with reasonable default', () => {
            const malformed = 'Not a JSON response';
            // Should fallback to default phases if parsing fails
            const plan = Planner.parsePlanFromResponse(
                malformed,
                mockObjective,
                [],
                undefined
            );

            expect(plan.phases.length).toBeGreaterThan(0);
            expect(plan.status).toBe('draft');
        });
    });

    describe('Prompt Building', () => {
        it('should build prompt containing objective', () => {
            const objective = {
                type: 'vulnerability-assessment' as any,
                target: '10.0.0.1',
                scope: ['10.0.0.1/24'],
                methodology: 'OWASP'
            };

            const prompt = (Planner as any).buildPlannerUserPrompt(objective, [], undefined);

            expect(prompt).toContain('10.0.0.1');
            expect(prompt).toContain('vulnerability-assessment');
        });
    });
});
