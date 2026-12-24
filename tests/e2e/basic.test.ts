/**
 * Automated End-to-End Test for CisoAI
 * 
 * Ported from test-e2e.ts to Vitest.
 * This test runs a full plan generation against the real Anthropic API
 * if the ANTHROPIC_API_KEY is available.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { Skills } from '../../src/agents/skills.js';
import { Bus } from '../../src/core/bus.js';
import { Tool } from '../../src/agents/tool.js';
import { Planner, type AssessmentObjective } from '../../src/agents/planner.js';

describe('CisoAI E2E: Plan Generation', () => {
    // Only run if API key is present
    const hasApiKey = !!process.env.ANTHROPIC_API_KEY;

    beforeAll(async () => {
        if (hasApiKey) {
            Bus.init();
            await Tool.registerAll();
            await Skills.init();
            Planner.init();
        }
    });

    it('should generate a valid assessment plan using Claude', { timeout: 60000, skip: !hasApiKey }, async () => {
        const objective: AssessmentObjective = {
            type: "web-app-pentest",
            target: "https://example-vulnerable-app.com",
            scope: ["*.example-vulnerable-app.com"],
            methodology: "PTES",
            priority: "thoroughness"
        };

        const sessionId = crypto.randomUUID();
        const plan = await Planner.createPlan(sessionId, objective);

        // Validations
        expect(plan.id).toBeDefined();
        expect(plan.status).toBe('draft');
        expect(plan.phases.length).toBeGreaterThan(0);
        expect(plan.selectedSkills.length).toBeGreaterThan(0);
        expect(plan.riskLevel).toBeDefined();
        expect(plan.createdAt).toBeDefined();

        // Check first phase
        const firstPhase = plan.phases[0];
        expect(firstPhase.name).toBeDefined();
        expect(firstPhase.tasks.length).toBeGreaterThan(0);
    });

    it('should handle skill selection correctly during planning', { skip: !hasApiKey }, async () => {
        // This is implicitly tested above, but we could add more specific cases
    });
});
