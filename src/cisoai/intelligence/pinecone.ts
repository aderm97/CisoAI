/**
 * Pinecone Vector Store Client
 *
 * Provides:
 * - Vector upsert/query/delete operations
 * - Namespace isolation per organization
 * - Metadata filtering for security scopes
 */

import { Pinecone, type Index } from "@pinecone-database/pinecone";
import { logger } from "../../lib/logger.js";

// =============================================================================
// Configuration
// =============================================================================

const PINECONE_INDEX_NAME = process.env.PINECONE_INDEX || "cisoai-security-knowledge";
const VECTOR_DIMENSIONS = 1024; // Kimi / Local-1024 compatible

// =============================================================================
// Types
// =============================================================================

// Note: We don't extend RecordMetadata to avoid strict type constraints
// Pinecone accepts any JSON-serializable metadata
export interface VectorMetadata {
    type: "finding" | "assessment" | "insight" | "tool_output";
    organizationId: string;
    assessmentId?: string;
    findingId?: string;
    severity?: string;
    title?: string;
    createdAt: string;
    chunkIndex?: number;
    totalChunks?: number;
    [key: string]: string | number | boolean | undefined;
}

export interface VectorRecord {
    id: string;
    values: number[];
    metadata: VectorMetadata;
}

export interface QueryResult {
    id: string;
    score: number;
    metadata: VectorMetadata;
}

// =============================================================================
// Pinecone Client Singleton
// =============================================================================

let pineconeClient: Pinecone | null = null;
let indexInstance: Index | null = null;

/**
 * Initialize Pinecone client
 */
export async function initPinecone(): Promise<Pinecone> {
    if (pineconeClient) {
        return pineconeClient;
    }

    const apiKey = process.env.PINECONE_API_KEY;
    if (!apiKey) {
        throw new Error("PINECONE_API_KEY environment variable is required");
    }

    pineconeClient = new Pinecone({ apiKey });
    logger.info("[Pinecone] Client initialized");

    return pineconeClient;
}

/**
 * Get the Pinecone index instance
 */
export async function getIndex(): Promise<Index> {
    if (indexInstance) {
        return indexInstance;
    }

    const client = await initPinecone();
    indexInstance = client.index(PINECONE_INDEX_NAME);

    logger.info(`[Pinecone] Connected to index: ${PINECONE_INDEX_NAME}`);
    return indexInstance;
}

/**
 * Get namespace string for an organization (tenant isolation)
 */
export function getNamespace(organizationId: string): string {
    return `org-${organizationId}`;
}

// =============================================================================
// Vector Operations
// =============================================================================

/**
 * Upsert vectors to Pinecone
 */
export async function upsertVectors(
    organizationId: string,
    vectors: VectorRecord[]
): Promise<{ upsertedCount: number }> {
    const index = await getIndex();
    const namespace = getNamespace(organizationId);

    // Pinecone accepts batches of 100 vectors
    const BATCH_SIZE = 100;
    let upsertedCount = 0;

    for (let i = 0; i < vectors.length; i += BATCH_SIZE) {
        const batch = vectors.slice(i, i + BATCH_SIZE);

        // Use type assertion to work around Pinecone's strict metadata types
        await index.namespace(namespace).upsert(
            batch.map((v) => ({
                id: v.id,
                values: v.values,
                metadata: v.metadata as Record<string, string | number | boolean | string[]>,
            }))
        );

        upsertedCount += batch.length;
        logger.info(`[Pinecone] Upserted batch ${Math.floor(i / BATCH_SIZE) + 1} to namespace ${namespace}, total: ${upsertedCount}`);
    }

    return { upsertedCount };
}

/**
 * Query vectors by similarity
 */
export async function queryVectors(
    organizationId: string,
    embedding: number[],
    topK: number = 10,
    filter?: Record<string, unknown>
): Promise<QueryResult[]> {
    const index = await getIndex();
    const namespace = getNamespace(organizationId);

    const results = await index.namespace(namespace).query({
        vector: embedding,
        topK,
        includeMetadata: true,
        filter,
    });

    return (results.matches || []).map((match) => ({
        id: match.id,
        score: match.score || 0,
        metadata: match.metadata as VectorMetadata,
    }));
}

/**
 * Delete vectors by IDs
 */
export async function deleteVectors(
    organizationId: string,
    ids: string[]
): Promise<void> {
    const index = await getIndex();
    const namespace = getNamespace(organizationId);

    await index.namespace(namespace).deleteMany(ids);
    logger.info(`[Pinecone] Deleted ${ids.length} vectors from ${namespace}`);
}

/**
 * Delete all vectors for an assessment
 */
export async function deleteAssessmentVectors(
    organizationId: string,
    assessmentId: string
): Promise<void> {
    const index = await getIndex();
    const namespace = getNamespace(organizationId);

    // Query vectors with assessmentId filter, then delete
    // Note: Pinecone serverless/starter doesn't support deleteAll with filter
    // So we query first, then delete by IDs
    const results = await index.namespace(namespace).query({
        vector: new Array(VECTOR_DIMENSIONS).fill(0), // Dummy vector for filter-only query
        topK: 10000,
        includeMetadata: false,
        filter: { assessmentId: { $eq: assessmentId } },
    });

    try {
        const ids = (results.matches || []).map((m) => m.id);
        if (ids.length > 0) {
            await deleteVectors(organizationId, ids);
        }
        logger.info(`[Pinecone] Deleted ${ids.length} vectors for assessment: ${assessmentId}`);
    } catch (error: any) {
        // If vectors don't exist, it's fine
        logger.warn(`[Pinecone] Selective delete failed (likely no vectors): ${error.message}`);
    }
}

/**
 * Get index statistics
 */
export async function getIndexStats(): Promise<{
    totalVectorCount: number;
    namespaces: Record<string, { recordCount?: number }>;
}> {
    const index = await getIndex();
    const stats = await index.describeIndexStats();

    return {
        totalVectorCount: stats.totalRecordCount || 0,
        namespaces: (stats.namespaces || {}) as Record<string, { recordCount?: number }>,
    };
}

// =============================================================================
// Health Check
// =============================================================================

/**
 * Check Pinecone connectivity
 */
export async function checkPineconeHealth(): Promise<{
    healthy: boolean;
    message: string;
}> {
    try {
        const stats = await getIndexStats();
        return {
            healthy: true,
            message: `Connected. Total vectors: ${stats.totalVectorCount}`,
        };
    } catch (error: any) {
        return {
            healthy: false,
            message: error.message || "Failed to connect to Pinecone",
        };
    }
}



