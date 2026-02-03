/**
 * CisoAI Assessment Coordinator
 *
 * Orchestrates multi-agent security assessments with:
 * - State machine for assessment phases
 * - Sequential agent execution
 * - Parallel scanning support
 * - Validation loop integration
 */

import { EventEmitter } from "events";
import type {
    AgentEvent,
    AssessmentPhase,
    Finding,
} from "../core/types.js";
import {
    type AssessmentState,
    createAssessmentState,
    transitionPhase,
    addFinding,
    updateFindingStatus,
    getPendingValidationFindings,
    getAssessmentSummary,
} from "./state.js";
import {
    type AgentContext,
    createAgentContext,
    type AssessmentConfig,
    type SkillInfo,
} from "./context.js";
import { BaseSecurityAgent, getAgent } from "./base.js";

// =============================================================================
// Coordinator Configuration
// =============================================================================

export interface CoordinatorConfig {
    /** Organization ID */
    organizationId: string;

    /** Session ID for streaming */
    sessionId: string;

    /** Target to assess */
    target: string;

    /** Scope (if different from target) */
    scope?: string[];

    /** Excluded targets */
    excludedTargets?: string[];

    /** Assessment configuration */
    assessmentConfig?: Partial<AssessmentConfig>;

    /** Available skills */
    skills: SkillInfo[];

    /** Maximum parallel scans */
    maxParallelScans?: number;

    /** Validation loop iterations */
    maxValidationIterations?: number;
}

// =============================================================================
// Assessment Coordinator
// =============================================================================

export class AssessmentCoordinator extends EventEmitter {
    private state: AssessmentState;
    private config: CoordinatorConfig;
    private agents: Map<AssessmentPhase, BaseSecurityAgent> = new Map();
    private aborted = false;
    private paused = false;
    constructor(config: CoordinatorConfig) {
        super();
        this.config = config;

        // Initialize state
        this.state = createAssessmentState(
            config.organizationId,
            config.sessionId,
            config.target,
            config.scope ?? [config.target],
            config.excludedTargets ?? []
        );

        // Register default agents
        this.registerDefaultAgents();
    }

    /**
     * Register default agents for each phase
     */
    private registerDefaultAgents(): void {
        // Agents will be registered externally or lazily loaded
        // This is a placeholder for the mapping
        const phaseAgentMap: Record<AssessmentPhase, string> = {
            SCOPE: "ScopeAgent",
            RECON: "ReconAgent",
            SCAN: "ScannerAgent",
            VALIDATE: "ValidatorAgent",
            EXPLOIT: "ExploitAgent",
            REPORT: "ReporterAgent",
        };

        for (const [phase, agentName] of Object.entries(phaseAgentMap)) {
            const agent = getAgent(agentName);
            if (agent) {
                this.agents.set(phase as AssessmentPhase, agent);
            }
        }
    }

    /**
     * Run the full assessment
     */
    async * run(): AsyncGenerator<AgentEvent> {
        this.state = { ...this.state, status: "IN_PROGRESS" };
        this.emit("status_change", this.state.status);

        try {
            // Phase 1: Scope validation (quick)
            yield* this.runPhase("SCOPE");

            // Phase 2: Reconnaissance
            yield* this.runPhase("RECON");

            // Phase 3: Scanning
            yield* this.runPhase("SCAN");

            // Phase 4: Validation loop
            yield* this.runValidationLoop();

            // Phase 5: Exploitation (if authorized)
            if (this.config.assessmentConfig?.exploitationAuthorized) {
                yield* this.runPhase("EXPLOIT");
            }

            // Phase 6: Report generation
            yield* this.runPhase("REPORT");

            // Complete
            this.state = {
                ...this.state,
                status: "COMPLETED",
                completedAt: new Date(),
            };

            yield this.createEvent("progress", {
                message: "Assessment completed",
                summary: getAssessmentSummary(this.state),
            });
        } catch (error) {
            this.state = {
                ...this.state,
                status: "FAILED",
                error: String(error),
                completedAt: new Date(),
            };

            yield this.createEvent("error", {
                message: "Assessment failed",
                error: String(error),
            });
        }

        this.emit("complete", this.state);
    }

    /**
     * Run a single phase
     */
    private async * runPhase(phase: AssessmentPhase): AsyncGenerator<AgentEvent> {
        if (this.aborted) return;

        // Wait if paused
        while (this.paused) {
            await new Promise((resolve) => setTimeout(resolve, 100));
        }

        // Transition to phase
        try {
            this.state = transitionPhase(this.state, phase, `Starting ${phase} phase`);
        } catch (error) {
            // If transition not valid, skip
            return;
        }

        yield this.createEvent("phase_change", {
            phase,
            previousPhase: this.state.phaseHistory.slice(-1)[0]?.from,
        });

        // Get agent for this phase
        const agent = this.agents.get(phase);
        if (!agent) {
            yield this.createEvent("progress", {
                message: `No agent registered for phase ${phase}, skipping`,
                phase,
            });
            return;
        }

        // Create context for agent
        const ctx = this.createContextForAgent(agent);

        // Run agent and collect events
        for await (const event of agent.run(ctx)) {
            // Inject session ID
            event.sessionId = this.config.sessionId;

            // Handle findings
            if (event.type === "finding") {
                const finding = event.data as Finding;
                this.state = addFinding(this.state, finding);
            }

            yield event;

            // Check for abort
            if (this.aborted) break;
        }
    }

    /**
     * Run the validation loop
     */
    private async * runValidationLoop(): AsyncGenerator<AgentEvent> {
        if (this.aborted) return;

        const maxIterations = this.config.maxValidationIterations ?? 50;
        let iteration = 0;

        yield this.createEvent("phase_change", {
            phase: "VALIDATE",
            previousPhase: this.state.phase,
        });

        this.state = transitionPhase(
            this.state,
            "VALIDATE",
            "Starting validation loop"
        );

        // Get validator agent
        const validator = this.agents.get("VALIDATE");
        if (!validator) {
            yield this.createEvent("progress", {
                message: "No validator agent, skipping validation",
            });
            return;
        }

        while (iteration < maxIterations) {
            iteration++;

            const pendingFindings = getPendingValidationFindings(this.state);

            if (pendingFindings.length === 0) {
                yield this.createEvent("validation_progress", {
                    iteration,
                    maxIterations,
                    pendingCount: 0,
                    confirmedCount: this.state.findings.filter(
                        (f) => f.status === "CONFIRMED"
                    ).length,
                    falsePositiveCount: this.state.findings.filter(
                        (f) => f.status === "FALSE_POSITIVE"
                    ).length,
                    complete: true,
                });
                break;
            }

            yield this.createEvent("validation_progress", {
                iteration,
                maxIterations,
                pendingCount: pendingFindings.length,
                confirmedCount: this.state.findings.filter(
                    (f) => f.status === "CONFIRMED"
                ).length,
                falsePositiveCount: this.state.findings.filter(
                    (f) => f.status === "FALSE_POSITIVE"
                ).length,
                complete: false,
            });

            // Validate each pending finding
            for (const _finding of pendingFindings) {
                if (this.aborted) break;

                // Create context with just this finding
                const ctx = this.createContextForAgent(validator);

                for await (const event of validator.run(ctx)) {
                    event.sessionId = this.config.sessionId;
                    yield event;

                    // Check for validation result in output
                    if (event.type === "output" && typeof event.data === "object") {
                        const data = event.data as Record<string, unknown>;
                        if (data.validationResult) {
                            const result = data.validationResult as {
                                findingId: string;
                                status: "CONFIRMED" | "FALSE_POSITIVE" | "NEEDS_RETEST";
                                reason: string;
                            };

                            this.state = updateFindingStatus(
                                this.state,
                                result.findingId,
                                result.status,
                                result.reason
                            );
                        }
                    }
                }
            }

            // Check if we should continue
            const stillPending = getPendingValidationFindings(this.state);
            if (stillPending.length === 0) {
                break;
            }
        }

        yield this.createEvent("progress", {
            message: `Validation complete after ${iteration} iterations`,
            confirmed: this.state.findings.filter((f) => f.status === "CONFIRMED")
                .length,
            falsePositives: this.state.findings.filter(
                (f) => f.status === "FALSE_POSITIVE"
            ).length,
        });
    }

    /**
     * Create context for a specific agent
     */
    private createContextForAgent(agent: BaseSecurityAgent): AgentContext {
        // Filter skills for this agent
        const allowedCategories = agent.getAllowedCategories();
        const filteredSkills = this.config.skills.filter((s) =>
            allowedCategories.includes(s.category)
        );

        const tools = filteredSkills.map((s) => ({
            name: s.id,
            description: s.description,
            input_schema: {
                type: "object",
                properties: {
                    target: { type: "string" },
                    args: { type: "object" },
                },
            },
        }));

        return createAgentContext(this.state, filteredSkills, tools, {
            ...this.config.assessmentConfig,
        });
    }

    /**
     * Create an agent event
     */
    private createEvent(
        type: AgentEvent["type"],
        data: unknown
    ): AgentEvent {
        return {
            type,
            agentName: "Coordinator",
            sessionId: this.config.sessionId,
            data,
            timestamp: Date.now(),
        };
    }

    /**
     * Abort the assessment
     */
    abort(): void {
        this.aborted = true;
        this.state = { ...this.state, status: "STOPPED" };
        this.emit("abort", this.state);
    }

    /**
     * Pause the assessment
     */
    pause(): void {
        this.paused = true;
        this.state = { ...this.state, status: "PAUSED" };
        this.emit("pause", this.state);
    }

    /**
     * Resume the assessment
     */
    resume(): void {
        this.paused = false;
        this.state = { ...this.state, status: "IN_PROGRESS" };
        this.emit("resume", this.state);
    }

    /**
     * Get current state
     */
    getState(): Readonly<AssessmentState> {
        return this.state;
    }

    /**
     * Get assessment summary
     */
    getSummary() {
        return getAssessmentSummary(this.state);
    }

    /**
     * Register an agent for a phase
     */
    registerAgent(phase: AssessmentPhase, agent: BaseSecurityAgent): void {
        this.agents.set(phase, agent);
    }

    /**
     * Seed existing findings into the state for revalidation
     */
    addExistingFinding(finding: Finding): void {
        this.state = addFinding(this.state, finding);
    }
}

// =============================================================================
// Factory Function
// =============================================================================

export function createCoordinator(config: CoordinatorConfig): AssessmentCoordinator {
    return new AssessmentCoordinator(config);
}



