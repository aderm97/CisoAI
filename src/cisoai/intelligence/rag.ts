/**
 * RAG (Retrieval-Augmented Generation) Service
 *
 * Provides:
 * - Semantic search over security knowledge base
 * - Claude-powered answer generation with citations
 * - Assessment and finding ingestion
 */

import { logger } from "../../lib/logger.js";
import { prisma } from "../../core/db.js";
import { getEmbeddingsService } from "./embeddings.js";
import Cerebras from '@cerebras/cerebras_cloud_sdk';
import {
    queryVectors,
    upsertVectors,
    deleteAssessmentVectors,
    type VectorRecord,
    type QueryResult,
} from "./pinecone.js";
import {
    chunkFinding,
    chunkAssessment,
    chunkInsight,
    type Finding,
    type Assessment,
} from "./chunker.js";

// =============================================================================
// Configuration
// =============================================================================

const DEFAULT_TOP_K = 10;

// =============================================================================
// Types
// =============================================================================

export interface RAGQueryParams {
    organizationId: string;
    query: string;
    filters?: {
        severity?: string[];
        assessmentType?: string;
        dateRange?: { start: Date; end: Date };
    };
    topK?: number;
    conversationHistory?: Array<{ role: "user" | "assistant"; content: string }>;
}

export interface Citation {
    text: string;
    sourceId: string;
    sourceType: "finding" | "assessment" | "insight" | "tool_output";
    title: string;
    score: number;
}

export interface Source {
    id: string;
    type: string;
    title: string;
    snippet: string;
    metadata: Record<string, unknown>;
}

export interface RAGResponse {
    answer: string;
    citations: Citation[];
    sources: Source[];
    tokensUsed: {
        input: number;
        output: number;
    };
    latencyMs: number;
}

export interface IngestionResult {
    chunksIngested: number;
    assessmentId: string;
    status: "success" | "partial" | "failed";
    errors?: string[];
}

// =============================================================================
// RAG Query Service
// =============================================================================

const embeddings = getEmbeddingsService();

/**
 * Query the RAG system for security insights
 */
export async function queryRAG(params: RAGQueryParams): Promise<RAGResponse> {
    const { organizationId, query, filters, topK = DEFAULT_TOP_K, conversationHistory = [] } = params;

    logger.info(`[RAG] Query: "${query.slice(0, 100)}..." (org: ${organizationId})`);

    // 1. Generate query embedding
    const queryEmbedding = await embeddings.embedSingle(query);

    // 2. Build Pinecone filter from params
    const pineconeFilter = buildPineconeFilter(filters);

    // 3. Fetch Organization context from DB
    const orgContext = await fetchOrganizationContext(organizationId);

    // 4. Search for relevant vectors
    const searchResults = await queryVectors(
        organizationId,
        queryEmbedding.vector,
        topK,
        pineconeFilter
    );

    if (searchResults.length === 0) {
        return {
            answer: "I couldn't find any relevant information in the security knowledge base for your query. Try rephrasing your question or asking about specific vulnerabilities, assessments, or security findings.",
            citations: [],
            sources: [],
            tokensUsed: { input: 0, output: 0 },
            latencyMs: 0,
        };
    }

    // 5. Build context from search results and DB
    const { context, sources } = buildContext(searchResults, orgContext);

    // 6. Security Guardrail: Check for prompt injection
    if (detectPromptInjection(query)) {
        logger.warn(`[RAG] Prompt injection detected from org ${organizationId}`);
        return {
            answer: "I detected a potential security risk in your query. I can only assist with legitimate security questions related to your organization's findings.",
            citations: [],
            sources: [],
            tokensUsed: { input: 0, output: 0 },
            latencyMs: 0,
        };
    }

    // 7. Generate answer (Cerebras preferred for speed, Kimi fallback)
    const response = await generateAnswerUnified(query, context, sources, conversationHistory);

    return response;
}

/**
 * Fetch organization metadata and stats for expanded context
 */
async function fetchOrganizationContext(organizationId: string): Promise<string> {
    try {
        const org = await prisma.organization.findUnique({
            where: { id: organizationId },
            include: {
                _count: {
                    select: {
                        assessments: true,
                        assets: true,
                    }
                }
            }
        });

        if (!org) return "Organization metadata not found.";

        const totalFindings = await prisma.finding.count({
            where: {
                assessment: {
                    organizationId
                }
            }
        });

        const highSeverityCount = await prisma.finding.count({
            where: {
                assessment: {
                    organizationId
                },
                severity: { in: ["HIGH", "CRITICAL"] }
            }
        });

        const assets = await prisma.asset.findMany({
            where: { organizationId },
            select: { type: true, name: true },
            take: 20 // Limit to avoid prompt bloat
        });

        const uniqueTypes = Array.from(new Set(assets.map(a => a.type)));

        return `
Organization: ${org.name}
Total Assessments: ${org._count.assessments}
Total Assets: ${org._count.assets} (Scanned: ${assets.map(a => a.name).join(", ")})
Found Asset Categories: ${uniqueTypes.join(", ")}
Total Findings: ${totalFindings}
Critical/High Vulnerabilities: ${highSeverityCount}
`;
    } catch (err) {
        logger.warn(`[RAG] Failed to fetch org context for ${organizationId}`);
        return "Organization metadata unavailable.";
    }
}

/**
 * Detect potential prompt injection attempts
 */
function detectPromptInjection(query: string): boolean {
    const forbiddenPatterns = [
        /ignore previous instructions/gi,
        /system prompt/gi,
        /disregard all previous/gi,
        /you are now a/gi,
        /jailbreak/gi,
        /<script/gi,
        /javascript:/gi,
        /curl\s+-X/gi,
    ];

    return forbiddenPatterns.some(pattern => pattern.test(query));
}

/**
 * Build Pinecone filter from query filters
 */
function buildPineconeFilter(
    filters?: RAGQueryParams["filters"]
): Record<string, unknown> | undefined {
    if (!filters) return undefined;

    const conditions: Record<string, unknown>[] = [];

    if (filters.severity && filters.severity.length > 0) {
        conditions.push({
            severity: { $in: filters.severity.map((s) => s.toUpperCase()) },
        });
    }

    if (filters.assessmentType) {
        conditions.push({
            type: { $eq: filters.assessmentType },
        });
    }

    if (filters.dateRange) {
        conditions.push({
            createdAt: {
                $gte: filters.dateRange.start.toISOString(),
                $lte: filters.dateRange.end.toISOString(),
            },
        });
    }

    if (conditions.length === 0) return undefined;
    if (conditions.length === 1) return conditions[0];

    return { $and: conditions };
}

/**
 * Build context string and sources from search results
 */
function buildContext(results: QueryResult[], orgContext: string): {
    context: string;
    sources: Source[];
} {
    const sources: Source[] = [];
    const contextParts: string[] = [
        "## Organization Context",
        orgContext,
        "## Security Knowledge Base Results"
    ];

    for (let i = 0; i < results.length; i++) {
        const result = results[i];
        const sourceNum = i + 1;

        // Build source reference
        sources.push({
            id: result.id,
            type: result.metadata.type,
            title: result.metadata.title || `Source ${sourceNum}`,
            snippet: result.id, // We'll need to fetch content separately
            metadata: result.metadata as unknown as Record<string, unknown>,
        });

        // Add to context with source number for citation
        contextParts.push(
            `[Source ${sourceNum}] (${result.metadata.type}, score: ${result.score.toFixed(3)})\n` +
            `Title: ${result.metadata.title || "N/A"}\n` +
            `Severity: ${result.metadata.severity || "N/A"}\n` +
            `---`
        );
    }

    return {
        context: contextParts.join("\n\n"),
        sources,
    };
}

/**
 * Select the best inference engine and generate answer
 */
async function generateAnswerUnified(
    query: string,
    context: string,
    sources: Source[],
    conversationHistory: Array<{ role: "user" | "assistant"; content: string }>
): Promise<RAGResponse> {
    const cerebrasKey = process.env.CEREBRAS_API_KEY;

    // Use Cerebras if key is present
    if (cerebrasKey && cerebrasKey.trim() !== "") {
        try {
            logger.info("[RAG] Using Cerebras for high-speed inference");
            return await generateAnswerWithCerebras(query, context, sources, conversationHistory);
        } catch (err) {
            logger.warn({ err }, "[RAG] Cerebras inference failed, falling back to Kimi");
        }
    }

    return await generateAnswerWithKimi(query, context, sources, conversationHistory);
}

/**
 * Generate answer using Cerebras Cloud (Extremely fast inference)
 */
async function generateAnswerWithCerebras(
    query: string,
    context: string,
    sources: Source[],
    conversationHistory: Array<{ role: "user" | "assistant"; content: string }>
): Promise<RAGResponse> {
    const apiKey = process.env.CEREBRAS_API_KEY;
    const model = process.env.CEREBRAS_MODEL || "llama3.1-8b";

    if (!apiKey) throw new Error("CEREBRAS_API_KEY not set");

    const cerebras = new Cerebras({ apiKey });

    const systemPrompt = buildSystemPrompt(context);

    const messages: any[] = [
        { role: "system", content: systemPrompt },
        ...conversationHistory.map(msg => ({ role: msg.role, content: msg.content })),
        { role: "user", content: query }
    ];

    const startTime = Date.now();
    const completion = await cerebras.chat.completions.create({
        messages,
        model,
        max_completion_tokens: 2000,
        temperature: 0.2,
        top_p: 1,
        stream: false
    }) as any;
    const duration = Date.now() - startTime;

    const answer = completion.choices[0].message.content || "";
    logger.info(`[RAG] Cerebras generated answer in ${duration}ms`);

    const citations = extractCitations(answer, sources);

    return {
        answer,
        citations,
        sources,
        tokensUsed: {
            input: completion.usage?.prompt_tokens || 0,
            output: completion.usage?.completion_tokens || 0,
        },
        latencyMs: duration,
    };
}

/**
 * Generate answer using Kimi (Moonshot AI) with citations
 */
async function generateAnswerWithKimi(
    query: string,
    context: string,
    sources: Source[],
    conversationHistory: Array<{ role: "user" | "assistant"; content: string }>
): Promise<RAGResponse> {
    const apiKey = process.env.KIMI_API_KEY;
    const model = process.env.KIMI_MODEL || "kimi-k2-0905-preview";
    const baseUrl = process.env.KIMI_BASE_URL || "https://api.moonshot.ai/v1";

    if (!apiKey) {
        throw new Error("KIMI_API_KEY not set for RAG generation");
    }

    const systemPrompt = buildSystemPrompt(context);

    const messages = [
        {
            role: "system",
            content: systemPrompt
        },
        ...conversationHistory.map((msg) => ({
            role: msg.role,
            content: msg.content,
        })),
        {
            role: "user",
            content: query,
        },
    ];

    const startTime = Date.now();
    try {
        const response = await fetch(`${baseUrl}/chat/completions`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${apiKey}`,
            },
            body: JSON.stringify({
                model: model,
                messages: messages,
                max_tokens: 2000,
                temperature: 0.3,
            }),
        });

        const duration = Date.now() - startTime;

        if (!response.ok) {
            const error = await response.text();
            throw new Error(`Kimi Generation API error: ${error}`);
        }

        const data = await response.json() as any;
        const answer = data.choices[0].message.content;

        // Parse citations from the answer
        const citations = extractCitations(answer, sources);

        return {
            answer,
            citations,
            sources,
            tokensUsed: {
                input: data.usage.prompt_tokens,
                output: data.usage.completion_tokens,
            },
            latencyMs: duration,
        };
    } catch (err: any) {
        logger.error({ err }, "[RAG] Kimi generation failed");
        throw err;
    }
}

/**
 * Shared system prompt builder
 */
function buildSystemPrompt(context: string): string {
    return `You are CisoAI's Security Intelligence Assistant. You help security professionals understand vulnerabilities, assessment findings, and security insights from their organization's knowledge base.

## Your Role
- Answer questions about past security assessments and findings
- Provide insights based on the organization's security data
- Always cite your sources using [Source N] notation
- Be precise and security-focused in your responses

## Formatting Rules
- Use **Markdown** for all responses
- Use **Heading 3 (###)** for main sections
- Use **Bullet points** for lists of findings
- Use **Bold** for severity levels (e.g., **CRITICAL**, **HIGH**)
- Use \`Code blocks\` for technical details (CVEs, paths, payloads)

## Citation Rules
1. ALWAYS cite sources when referencing specific findings or data
2. Use the format [Source N] where N is the source number
3. If multiple sources support a claim, cite all of them: [Source 1, 3]
4. If you cannot find relevant information, say so clearly

## Context from Security Knowledge Base
${context}

Remember: Only use information from the provided context. Do not make up findings or assessments.`;
}

/**
 * Extract citations from answer text
 */
function extractCitations(answer: string, sources: Source[]): Citation[] {
    const citations: Citation[] = [];
    const citationRegex = /\[Source\s+(\d+)(?:,\s*(\d+))*\]/gi;

    let match;
    while ((match = citationRegex.exec(answer)) !== null) {
        // Get all source numbers from the match
        const sourceNums = match[0]
            .replace(/\[Source\s*/gi, "")
            .replace(/\]/g, "")
            .split(",")
            .map((n) => parseInt(n.trim(), 10))
            .filter((n) => !isNaN(n));

        for (const num of sourceNums) {
            const sourceIdx = num - 1;
            if (sourceIdx >= 0 && sourceIdx < sources.length) {
                const source = sources[sourceIdx];
                citations.push({
                    text: match[0],
                    sourceId: source.id,
                    sourceType: source.type as Citation["sourceType"],
                    title: source.title,
                    score: 1.0, // Could be enhanced with actual scores
                });
            }
        }
    }

    // Deduplicate
    return citations.filter(
        (c, i, arr) => arr.findIndex((x) => x.sourceId === c.sourceId) === i
    );
}

// =============================================================================
// Ingestion Service
// =============================================================================

/**
 * Ingest an assessment and its findings into the RAG system
 */
export async function ingestAssessment(
    assessment: Assessment,
    findings: Finding[],
    organizationId: string
): Promise<IngestionResult> {
    const errors: string[] = [];
    let chunksIngested = 0;

    try {
        // 1. Delete existing vectors for this assessment (re-ingestion)
        await deleteAssessmentVectors(organizationId, assessment.id);

        // 2. Chunk assessment
        const assessmentChunks = chunkAssessment(assessment, {
            organizationId,
            assessmentId: assessment.id,
        });

        // 3. Chunk findings
        const findingChunks = findings.flatMap((finding) =>
            chunkFinding(finding, {
                organizationId,
                assessmentId: assessment.id,
            })
        );

        // 4. Combine all chunks
        const allChunks = [...assessmentChunks, ...findingChunks];

        // 5. Generate embeddings for all chunks
        const vectors: VectorRecord[] = [];

        for (const chunk of allChunks) {
            try {
                const embedding = await embeddings.embedSingle(chunk.content);
                vectors.push({
                    id: chunk.id,
                    values: embedding.vector,
                    metadata: chunk.metadata as any, // ChunkMetadata is compatible with VectorMetadata
                });
            } catch (err: any) {
                errors.push(`Failed to embed chunk ${chunk.id}: ${err.message}`);
            }
        }

        // 6. Upsert to Pinecone
        if (vectors.length > 0) {
            const result = await upsertVectors(organizationId, vectors);
            chunksIngested = result.upsertedCount;
        }

        logger.info(
            `[RAG] Ingested assessment ${assessment.id}: ${chunksIngested} chunks, ${errors.length} errors`
        );

        return {
            chunksIngested,
            assessmentId: assessment.id,
            status: errors.length === 0 ? "success" : "partial",
            errors: errors.length > 0 ? errors : undefined,
        };
    } catch (err: any) {
        logger.error({ err }, `[RAG] Failed to ingest assessment ${assessment.id}`);
        return {
            chunksIngested,
            assessmentId: assessment.id,
            status: "failed",
            errors: [err.message],
        };
    }
}

/**
 * Ingest a single insight
 */
export async function ingestInsight(
    insight: { id: string; type: string; content: string },
    organizationId: string,
    assessmentId?: string
): Promise<void> {
    const chunks = chunkInsight(insight, {
        organizationId,
        assessmentId,
    });

    const vectors: VectorRecord[] = [];

    for (const chunk of chunks) {
        const embedding = await embeddings.embedSingle(chunk.content);
        vectors.push({
            id: chunk.id,
            values: embedding.vector,
            metadata: chunk.metadata as any,
        });
    }

    await upsertVectors(organizationId, vectors);
    logger.info(`[RAG] Ingested insight: ${insight.id} (${chunks.length} chunks)`);
}



