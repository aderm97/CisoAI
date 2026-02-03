/**
 * CisoAI Embeddings Service
 *
 * Generates and manages vector embeddings for semantic search using:
 * - Voyage AI for high-quality security-focused embeddings
 * - Fallback to simple TF-IDF for testing/offline mode
 */

import { randomUUID } from "crypto";

// Use simple console logging to avoid import path issues
const logger = {
    info: (msg: string) => console.log(`[Embeddings] ${msg}`),
    warn: (msg: string) => console.warn(`[Embeddings] ${msg}`),
    error: (data: any, msg: string) => console.error(`[Embeddings] ${msg}`, data),
};

// =============================================================================
// Types
// =============================================================================

export interface Embedding {
    vector: number[];
    model: string;
    dimensions: number;
}

export interface EmbeddingRequest {
    texts: string[];
    model?: string;
}

export interface EmbeddingResult {
    id: string;
    text: string;
    embedding: Embedding;
}

export type EmbeddingProvider = "voyage" | "openai" | "local";

// =============================================================================
// Configuration
// =============================================================================

const KIMI_API_URL = "https://api.moonshot.ai/v1/embeddings";
const KIMI_MODEL = "moonshot-embed-v1";
const KIMI_DIMENSIONS = 1024;

const VOYAGE_API_URL = "https://api.voyageai.com/v1/embeddings";
const VOYAGE_MODEL = "voyage-code-2";
const VOYAGE_DIMENSIONS = 1536;

const OPENAI_API_URL = "https://api.openai.com/v1/embeddings";
const OPENAI_MODEL = "text-embedding-3-small";
const OPENAI_DIMENSIONS = 1536;

// =============================================================================
// Embeddings Service
// =============================================================================

export class EmbeddingsService {
    private provider: EmbeddingProvider | "kimi";
    private apiKey: string | undefined;

    constructor(provider?: EmbeddingProvider | "kimi") {
        // Auto-detect provider based on available API keys
        if (process.env.KIMI_API_KEY) {
            this.provider = "kimi";
            this.apiKey = process.env.KIMI_API_KEY;
        } else if (process.env.VOYAGE_API_KEY) {
            this.provider = "voyage";
            this.apiKey = process.env.VOYAGE_API_KEY;
        } else if (process.env.OPENAI_API_KEY) {
            this.provider = "openai";
            this.apiKey = process.env.OPENAI_API_KEY;
        } else {
            this.provider = "local";
        }

        // Allow override
        if (provider) {
            this.provider = provider;
        }

        logger.info(`[Embeddings] Using provider: ${this.provider}`);
    }

    /**
     * Generate embeddings for a list of texts
     */
    async embed(texts: string[]): Promise<EmbeddingResult[]> {
        try {
            switch (this.provider) {
                case "kimi":
                    return await this.embedWithKimi(texts);
                case "voyage":
                    return await this.embedWithVoyage(texts);
                case "openai":
                    return await this.embedWithOpenAI(texts);
                case "local":
                default:
                    return await this.embedWithLocal(texts);
            }
        } catch (error: any) {
            logger.warn(`[Embeddings] Provider ${this.provider} failed: ${error.message}. Falling back to local.`);
            return await this.embedWithLocal(texts);
        }
    }

    /**
     * Generate embedding for a single text
     */
    async embedSingle(text: string): Promise<Embedding> {
        const results = await this.embed([text]);
        return results[0].embedding;
    }

    /**
     * Calculate cosine similarity between two embeddings
     */
    static cosineSimilarity(a: number[], b: number[]): number {
        if (a.length !== b.length) {
            throw new Error("Embeddings must have same dimensions");
        }

        let dotProduct = 0;
        let normA = 0;
        let normB = 0;

        for (let i = 0; i < a.length; i++) {
            dotProduct += a[i] * b[i];
            normA += a[i] * a[i];
            normB += b[i] * b[i];
        }

        if (normA === 0 || normB === 0) return 0;

        return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
    }

    /**
     * Find top-k most similar embeddings
     */
    static findTopK(
        query: number[],
        candidates: { id: string; embedding: number[] }[],
        k: number = 5,
        threshold: number = 0.7
    ): { id: string; similarity: number }[] {
        const scored = candidates.map((c) => ({
            id: c.id,
            similarity: this.cosineSimilarity(query, c.embedding),
        }));

        return scored
            .filter((s) => s.similarity >= threshold)
            .sort((a, b) => b.similarity - a.similarity)
            .slice(0, k);
    }

    // =========================================================================
    // Provider Implementations
    // =========================================================================

    private async embedWithKimi(texts: string[]): Promise<EmbeddingResult[]> {
        if (!this.apiKey) {
            throw new Error("KIMI_API_KEY not set");
        }

        const response = await fetch(KIMI_API_URL, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${this.apiKey}`,
            },
            body: JSON.stringify({
                input: texts,
                model: KIMI_MODEL,
            }),
        });

        if (!response.ok) {
            const error = await response.text();
            throw new Error(`Kimi API error: ${error}`);
        }

        const data = (await response.json()) as {
            data: Array<{ embedding: number[]; index: number }>;
        };

        return texts.map((text, i) => ({
            id: randomUUID(),
            text,
            embedding: {
                vector: data.data[i].embedding,
                model: KIMI_MODEL,
                dimensions: KIMI_DIMENSIONS,
            },
        }));
    }

    private async embedWithVoyage(texts: string[]): Promise<EmbeddingResult[]> {
        if (!this.apiKey) {
            throw new Error("VOYAGE_API_KEY not set");
        }

        const response = await fetch(VOYAGE_API_URL, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${this.apiKey}`,
            },
            body: JSON.stringify({
                input: texts,
                model: VOYAGE_MODEL,
            }),
        });

        if (!response.ok) {
            const error = await response.text();
            throw new Error(`Voyage API error: ${error}`);
        }

        const data = (await response.json()) as {
            data: Array<{ embedding: number[]; index: number }>;
        };

        return texts.map((text, i) => ({
            id: randomUUID(),
            text,
            embedding: {
                vector: data.data[i].embedding,
                model: VOYAGE_MODEL,
                dimensions: VOYAGE_DIMENSIONS,
            },
        }));
    }

    private async embedWithOpenAI(texts: string[]): Promise<EmbeddingResult[]> {
        if (!this.apiKey) {
            throw new Error("OPENAI_API_KEY not set");
        }

        const response = await fetch(OPENAI_API_URL, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${this.apiKey}`,
            },
            body: JSON.stringify({
                input: texts,
                model: OPENAI_MODEL,
            }),
        });

        if (!response.ok) {
            const error = await response.text();
            throw new Error(`OpenAI API error: ${error}`);
        }

        const data = (await response.json()) as {
            data: Array<{ embedding: number[]; index: number }>;
        };

        return texts.map((text, i) => ({
            id: randomUUID(),
            text,
            embedding: {
                vector: data.data[i].embedding,
                model: OPENAI_MODEL,
                dimensions: OPENAI_DIMENSIONS,
            },
        }));
    }

    /**
     * Simple local embedding using Feature Hashing (Hashing Trick)
     * This ensures deterministic dimensions for the same words across calls.
     */
    private async embedWithLocal(texts: string[]): Promise<EmbeddingResult[]> {
        const VOCAB_SIZE = 1024; // Matches Pinecone index dimension

        return texts.map((text) => {
            const vector = new Array(VOCAB_SIZE).fill(0);
            const words = text.toLowerCase().split(/\s+/)
                .filter(w => w.length > 2)
                .map(w => w.replace(/[^a-z0-9]/g, ''));

            if (words.length === 0) {
                return {
                    id: randomUUID(),
                    text,
                    embedding: {
                        vector: new Array(VOCAB_SIZE).fill(0),
                        model: "local-hashing-1024",
                        dimensions: VOCAB_SIZE,
                    },
                };
            }

            for (const word of words) {
                // Determine index via string hashing (deterministic)
                const hash = this.hashString(word);
                const idx = Math.abs(hash) % VOCAB_SIZE;

                // Deterministic weighting (simple TF)
                vector[idx] += 1 / words.length;
            }

            // Normalize
            const norm = Math.sqrt(vector.reduce((sum, v) => sum + v * v, 0)) || 1;
            const normalizedVector = vector.map((v) => v / norm);

            return {
                id: randomUUID(),
                text,
                embedding: {
                    vector: normalizedVector,
                    model: "local-hashing-1024",
                    dimensions: VOCAB_SIZE,
                },
            };
        });
    }

    /**
     * Simple deterministic hash function (djb2-like)
     */
    private hashString(str: string): number {
        let hash = 5381;
        for (let i = 0; i < str.length; i++) {
            hash = (hash * 33) ^ str.charCodeAt(i);
        }
        return hash;
    }
}

// =============================================================================
// Singleton Instance
// =============================================================================

let embeddingsInstance: EmbeddingsService | null = null;

export function getEmbeddingsService(): EmbeddingsService {
    if (!embeddingsInstance) {
        embeddingsInstance = new EmbeddingsService();
    }
    return embeddingsInstance;
}

// =============================================================================
// Utility Functions
// =============================================================================

/**
 * Convert a finding to embeddable text
 */
export function findingToEmbeddableText(finding: {
    title: string;
    description: string;
    category?: string;
    remediation?: string;
}): string {
    const parts = [
        `Title: ${finding.title}`,
        `Description: ${finding.description}`,
    ];

    if (finding.category) {
        parts.push(`Category: ${finding.category}`);
    }

    if (finding.remediation) {
        parts.push(`Remediation: ${finding.remediation}`);
    }

    return parts.join("\n");
}

/**
 * Convert an insight to embeddable text
 */
export function insightToEmbeddableText(insight: {
    type: string;
    content: string;
}): string {
    return `[${insight.type}] ${insight.content}`;
}



