/**
 * CisoAI Security Intelligence Layer
 *
 * Provides:
 * - Vulnerability pattern learning
 * - Target-specific insights
 * - Client context memory
 * - "Gotcha" learning from past assessments
 * - Tool effectiveness tracking
 */

import { randomUUID } from "crypto";
import { logger } from "../../lib/logger.js";
import type { Finding } from "../core/types.js";

// Use dynamic import for prisma to handle pathing
let prisma: any;
try {
    prisma = (await import("../../core/db.js")).prisma;
} catch {
    // Mock prisma for development
    prisma = {
        securityInsight: { create: async () => ({}), findMany: async () => [], updateMany: async () => { } },
        toolMetric: { create: async () => ({}), groupBy: async () => [] },
        assessment: { findUnique: async () => null },
        finding: { findMany: async () => [] },
    };
}

// AI Intelligence Phase

import {
    EmbeddingsService,
    getEmbeddingsService,
    findingToEmbeddableText,
    insightToEmbeddableText,
} from "./embeddings.js";

// =============================================================================
// Types
// =============================================================================

export type InsightType =
    | "vulnerability_pattern"
    | "target_intel"
    | "client_context"
    | "gotcha"
    | "tool_effectiveness";

export interface SecurityInsight {
    id: string;
    type: InsightType;
    content: string;
    embedding?: number[];
    organizationId: string;
    assessmentId?: string;
    usageCount: number;
    lastUsedAt?: Date;
    createdAt: Date;
}

export interface InsightQuery {
    query: string;
    type?: InsightType;
    limit?: number;
    threshold?: number;
}

export interface InsightMatch {
    insight: SecurityInsight;
    similarity: number;
}

export interface ContextEnrichment {
    vulnerabilityPatterns: InsightMatch[];
    targetIntel: InsightMatch[];
    clientContext: InsightMatch[];
    gotchas: InsightMatch[];
    relevantFindings: Array<{
        title: string;
        severity: string;
        similarity: number;
    }>;
}

// =============================================================================
// Security Intelligence Layer
// =============================================================================

export class SecurityIntelligenceLayer {
    private embeddings: EmbeddingsService;
    private organizationId: string;
    private insightCache: Map<string, SecurityInsight[]> = new Map();
    private embeddingCache: Map<string, number[]> = new Map();

    constructor(organizationId: string) {
        this.organizationId = organizationId;
        this.embeddings = getEmbeddingsService();
    }

    // =========================================================================
    // Insight Management
    // =========================================================================

    /**
     * Store a new insight with embedding
     */
    async storeInsight(
        type: InsightType,
        content: string,
        assessmentId?: string
    ): Promise<SecurityInsight> {
        // Generate embedding
        const embeddingResult = await this.embeddings.embedSingle(
            insightToEmbeddableText({ type, content })
        );

        // Store in database
        const insight = await prisma.securityInsight.create({
            data: {
                id: randomUUID(),
                type,
                content,
                embedding: embeddingResult.vector,
                organizationId: this.organizationId,
                assessmentId,
                usageCount: 0,
            },
        });

        // Invalidate cache
        this.insightCache.delete(type);

        logger.info(`[Intelligence] Stored ${type} insight: ${insight.id}`);

        return {
            id: insight.id,
            type: insight.type as InsightType,
            content: insight.content,
            embedding: insight.embedding as number[] | undefined,
            organizationId: insight.organizationId,
            assessmentId: insight.assessmentId || undefined,
            usageCount: insight.usageCount,
            lastUsedAt: insight.lastUsedAt || undefined,
            createdAt: insight.createdAt,
        };
    }

    /**
     * Query insights by semantic similarity
     */
    async queryInsights(query: InsightQuery): Promise<InsightMatch[]> {
        const { query: queryText, type, limit = 5, threshold = 0.7 } = query;

        // Generate query embedding
        const queryEmbedding = await this.getOrCreateEmbedding(queryText);

        // Fetch all insights of the given type
        const insights = await this.getInsightsByType(type);

        // Filter and rank by similarity
        const matches: InsightMatch[] = [];

        for (const insight of insights) {
            if (!insight.embedding) continue;

            const similarity = EmbeddingsService.cosineSimilarity(
                queryEmbedding,
                insight.embedding
            );

            if (similarity >= threshold) {
                matches.push({ insight, similarity });
            }
        }

        // Sort by similarity descending
        matches.sort((a, b) => b.similarity - a.similarity);

        // Limit results
        const topMatches = matches.slice(0, limit);

        // Increment usage count for returned insights
        await this.incrementUsage(topMatches.map((m) => m.insight.id));

        return topMatches;
    }

    /**
     * Get all insights for enrichment
     */
    async enrichContext(
        target: string,
        assessmentType: string,
        technologies: string[] = []
    ): Promise<ContextEnrichment> {
        // Build query context
        const queryContext = [
            `Target: ${target}`,
            `Assessment Type: ${assessmentType}`,
            technologies.length > 0 ? `Technologies: ${technologies.join(", ")}` : "",
        ]
            .filter(Boolean)
            .join("\n");

        // Query each insight type in parallel
        const [vulnerabilityPatterns, targetIntel, clientContext, gotchas] =
            await Promise.all([
                this.queryInsights({
                    query: queryContext,
                    type: "vulnerability_pattern",
                    limit: 10,
                    threshold: 0.6,
                }),
                this.queryInsights({
                    query: target,
                    type: "target_intel",
                    limit: 5,
                    threshold: 0.8,
                }),
                this.queryInsights({
                    query: queryContext,
                    type: "client_context",
                    limit: 3,
                    threshold: 0.7,
                }),
                this.queryInsights({
                    query: `${assessmentType} ${technologies.join(" ")}`,
                    type: "gotcha",
                    limit: 5,
                    threshold: 0.6,
                }),
            ]);

        // Get relevant past findings
        const relevantFindings = await this.getRelevantFindings(
            queryContext,
            5
        );

        return {
            vulnerabilityPatterns,
            targetIntel,
            clientContext,
            gotchas,
            relevantFindings,
        };
    }

    // =========================================================================
    // Learning from Assessments
    // =========================================================================

    /**
     * Learn from a completed assessment
     */
    async learnFromAssessment(assessmentId: string): Promise<void> {
        logger.info(`[Intelligence] Learning from assessment: ${assessmentId}`);

        // Get assessment with findings
        const assessment = await prisma.assessment.findUnique({
            where: { id: assessmentId },
            include: { findings: true },
        });

        if (!assessment) {
            logger.warn(`[Intelligence] Assessment not found: ${assessmentId}`);
            return;
        }

        // Extract vulnerability patterns from confirmed findings
        const confirmedFindings = assessment.findings.filter(
            (f: Finding) => f.status === "CONFIRMED"
        );

        for (const finding of confirmedFindings) {
            // Store as vulnerability pattern
            const patternContent = [
                `Finding: ${finding.title}`,
                `Severity: ${finding.severity}`,
                `Category: ${finding.category || "Unknown"}`,
                `Asset: ${finding.asset}`,
                finding.remediation ? `Remediation: ${finding.remediation}` : "",
            ]
                .filter(Boolean)
                .join("\n");

            await this.storeInsight(
                "vulnerability_pattern",
                patternContent,
                assessmentId
            );
        }

        // Store target intelligence
        const targetIntel = [
            `Target: ${assessment.target}`,
            `Assessment Type: ${assessment.type}`,
            `Findings Count: ${confirmedFindings.length}`,
            `Severity Distribution: ${this.getSeverityDistribution(confirmedFindings)}`,
        ].join("\n");

        await this.storeInsight("target_intel", targetIntel, assessmentId);

        // Store gotchas from false positives
        const falsePositives = assessment.findings.filter(
            (f: Finding) => f.status === "FALSE_POSITIVE"
        );

        for (const fp of falsePositives) {
            const gotchaContent = [
                `False Positive: ${fp.title}`,
                `Reason: This was initially flagged but determined to be a false positive`,
                `Asset Type: ${fp.asset}`,
            ].join("\n");

            await this.storeInsight("gotcha", gotchaContent, assessmentId);
        }

    }

    /**
     * Record tool effectiveness
     */
    async recordToolEffectiveness(
        skillId: string,
        executionTime: number,
        findingsCount: number,
        falsePositives: number,
        assessmentId?: string
    ): Promise<void> {
        await prisma.toolMetric.create({
            data: {
                id: randomUUID(),
                skillId,
                executionTime,
                findingsCount,
                falsePositives,
                assessmentId,
                organizationId: this.organizationId,
            },
        });

        // If tool is notably effective, store as insight
        if (findingsCount > 0 && falsePositives === 0) {
            await this.storeInsight(
                "tool_effectiveness",
                `Tool ${skillId} found ${findingsCount} findings with 0 false positives in ${executionTime}ms`,
                assessmentId
            );
        }
    }

    /**
     * Get tool recommendations based on past effectiveness
     */
    async getToolRecommendations(
        _assessmentType: string
    ): Promise<Array<{ skillId: string; score: number; reason: string }>> {
        // Get all tool metrics for this org
        const metrics = await prisma.toolMetric.groupBy({
            by: ["skillId"],
            where: { organizationId: this.organizationId },
            _sum: {
                findingsCount: true,
                falsePositives: true,
            },
            _avg: {
                executionTime: true,
            },
            _count: true,
        });

        // Score tools based on effectiveness
        const recommendations = metrics
            .map((m: any) => {
                const findings = m._sum.findingsCount || 0;
                const fps = m._sum.falsePositives || 0;
                const executions = m._count;

                // Effectiveness score: findings - false positives, normalized
                const accuracy = executions > 0 ? (findings - fps * 2) / executions : 0;
                const score = Math.max(0, Math.min(100, accuracy * 10));

                let reason = "";
                if (findings > 0 && fps === 0) {
                    reason = `Found ${findings} vulnerabilities with perfect accuracy`;
                } else if (findings > fps) {
                    reason = `Found ${findings} vulnerabilities (${fps} false positives)`;
                } else {
                    reason = `${executions} executions, needs improvement`;
                }

                return {
                    skillId: m.skillId,
                    score,
                    reason,
                };
            })
            .filter((r: any) => r.score > 0)
            .sort((a: any, b: any) => b.score - a.score);

        return recommendations.slice(0, 10);
    }

    // =========================================================================
    // Helper Methods
    // =========================================================================

    private async getInsightsByType(type?: InsightType): Promise<SecurityInsight[]> {
        const cacheKey = type || "all";

        if (this.insightCache.has(cacheKey)) {
            return this.insightCache.get(cacheKey)!;
        }

        const whereClause: any = { organizationId: this.organizationId };
        if (type) {
            whereClause.type = type;
        }

        const dbInsights = await prisma.securityInsight.findMany({
            where: whereClause,
            orderBy: { usageCount: "desc" },
            take: 100,
        });

        const insights = dbInsights.map((i: any) => ({
            id: i.id,
            type: i.type as InsightType,
            content: i.content,
            embedding: i.embedding as number[] | undefined,
            organizationId: i.organizationId,
            assessmentId: i.assessmentId || undefined,
            usageCount: i.usageCount,
            lastUsedAt: i.lastUsedAt || undefined,
            createdAt: i.createdAt,
        }));

        this.insightCache.set(cacheKey, insights);
        return insights;
    }

    private async getOrCreateEmbedding(text: string): Promise<number[]> {
        const cacheKey = text.slice(0, 100);

        if (this.embeddingCache.has(cacheKey)) {
            return this.embeddingCache.get(cacheKey)!;
        }

        const embedding = await this.embeddings.embedSingle(text);
        this.embeddingCache.set(cacheKey, embedding.vector);
        return embedding.vector;
    }

    private async incrementUsage(insightIds: string[]): Promise<void> {
        if (insightIds.length === 0) return;

        await prisma.securityInsight.updateMany({
            where: { id: { in: insightIds } },
            data: {
                usageCount: { increment: 1 },
                lastUsedAt: new Date(),
            },
        });
    }

    private async getRelevantFindings(
        queryContext: string,
        limit: number
    ): Promise<Array<{ title: string; severity: string; similarity: number }>> {
        // Get recent findings from this org's assessments
        const findings = await prisma.finding.findMany({
            where: {
                assessment: { organizationId: this.organizationId },
                status: "CONFIRMED",
            },
            orderBy: { createdAt: "desc" },
            take: 50,
            select: {
                id: true,
                title: true,
                severity: true,
                description: true,
                category: true,
            },
        });

        if (findings.length === 0) {
            return [];
        }

        // Generate embedding for query
        const queryEmbedding = await this.getOrCreateEmbedding(queryContext);

        // Score findings by similarity
        const scoredFindings = await Promise.all(
            findings.map(async (f: any) => {
                const findingText = findingToEmbeddableText(f);
                const findingEmbedding = await this.getOrCreateEmbedding(findingText);
                const similarity = EmbeddingsService.cosineSimilarity(
                    queryEmbedding,
                    findingEmbedding
                );

                return {
                    title: f.title,
                    severity: f.severity,
                    similarity,
                };
            })
        );

        return scoredFindings
            .filter((f) => f.similarity > 0.5)
            .sort((a, b) => b.similarity - a.similarity)
            .slice(0, limit);
    }

    private getSeverityDistribution(
        findings: Array<{ severity: string }>
    ): string {
        const counts: Record<string, number> = {};
        for (const f of findings) {
            counts[f.severity] = (counts[f.severity] || 0) + 1;
        }
        return Object.entries(counts)
            .map(([sev, count]) => `${sev}: ${count}`)
            .join(", ");
    }
}

// =============================================================================
// Factory Function
// =============================================================================

/**
 * Create a SecurityIntelligenceLayer for an organization
 */
export function createIntelligenceLayer(
    organizationId: string
): SecurityIntelligenceLayer {
    return new SecurityIntelligenceLayer(organizationId);
}



