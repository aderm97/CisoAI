/**
 * CisoAI Intelligence Module Index
 *
 * Exports the intelligence layer components.
 */

// Embeddings
export {
    EmbeddingsService,
    getEmbeddingsService,
    findingToEmbeddableText,
    insightToEmbeddableText,
    type Embedding,
    type EmbeddingRequest,
    type EmbeddingResult,
    type EmbeddingProvider,
} from "./embeddings.js";

// Intelligence Layer
export {
    SecurityIntelligenceLayer,
    createIntelligenceLayer,
    type InsightType,
    type SecurityInsight,
    type InsightQuery,
    type InsightMatch,
    type ContextEnrichment,
} from "./layer.js";



