/**
 * CisoAI Agents Module Index
 *
 * Exports all agent classes and utilities.
 */

// State
export {
    type AssessmentState,
    type PhaseTransition,
    createAssessmentState,
    canTransition,
    transitionPhase,
    getPhaseIndex,
    getNextPhase,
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
    type AssessmentSummary,
} from "./state.js";

// Context
export {
    type AgentContext,
    type SkillInfo,
    type ClientContext,
    type AssessmentConfig,
    createAgentContext,
    withIntelligence,
    withClientContext,
    filterSkillsByCategory,
    isWithinTestingWindow,
    getEffectiveRateLimit,
} from "./context.js";

// Base Agent
export {
    BaseSecurityAgent,
    type BaseAgentConfig,
    registerAgent,
    getAgent,
    getAllAgents,
} from "./base.js";

// Coordinator
export {
    AssessmentCoordinator,
    type CoordinatorConfig,
    createCoordinator,
} from "./coordinator.js";

// Specialized Agents
export { ReconAgent, createReconAgent } from "./recon.js";
export { ScannerAgent, createScannerAgent } from "./scanner.js";
export {
    ValidatorAgent,
    createValidatorAgent,
    runValidationLoop,
    type ValidationResult,
    type ValidationLoopConfig,
    type ValidationProgress,
} from "./validator.js";



