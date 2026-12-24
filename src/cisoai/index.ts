/**
 * CisoAI Main Index
 *
 * Main entry point exporting all modules.
 */

// Core
export * from "./core/index.js";

// Agents
export * from "./agents/index.js";

// Intelligence Layer - use namespace to avoid conflicts
export {
    EmbeddingsService,
    getEmbeddingsService,
    findingToEmbeddableText,
    insightToEmbeddableText,
    SecurityIntelligenceLayer,
    createIntelligenceLayer,
} from "./intelligence/index.js";

// Re-export intelligence types with prefix to avoid conflicts
export type {
    InsightType as IntelligenceInsightType,
    SecurityInsight as IntelligenceSecurityInsight,
    InsightQuery,
    InsightMatch,
    ContextEnrichment,
} from "./intelligence/index.js";

// Reports
export * from "./reports/index.js";




