/**
 * Enhanced MITRE ATT&CK TTP Selector with RAG
 * 
 * Uses hybrid approach:
 * 1. RAG for semantic search (finds techniques via natural language)
 * 2. DB for structured refinement (platform/tactic filtering)
 */

import { prisma } from "../../core/db.js";
import { logger } from "../../lib/logger.js";
import { getEmbeddingsService } from "../intelligence/embeddings.js";
import { queryVectors } from "../intelligence/pinecone.js";
import Anthropic from "@anthropic-ai/sdk";
import { selectTTPsForAsset as selectTTPsBase } from "./selector.js";

const anthropic = new Anthropic({
    apiKey: process.env.ANTHROPIC_API_KEY,
});

const GLOBAL_ORG_ID = "mitre-global";

export interface TTPSelectionContext {
    assetType: string;
    target: string;
    discoveredTechnologies?: string[];
    openPorts?: number[];
    detectedServices?: string[];
    environment?: string;
}

export interface SelectedTTP {
    techniqueId: string;
    name: string;
    rationale: string;
    priority: number;
    estimatedCoverage: number;
}

/**
 * Query MITRE techniques via RAG (semantic search)
 */
async function queryMitreRAG(queryText: string, topK: number = 20): Promise<Array<{
    techniqueId: string;
    name: string;
    score: number;
}>> {
    const embeddings = getEmbeddingsService();
    const queryEmbedding = await embeddings.embedSingle(queryText);

    const results = await queryVectors(
        GLOBAL_ORG_ID,
        queryEmbedding.vector,
        topK,
        { type: { $eq: "mitre_technique" } }
    );

    return results.map(r => ({
        techniqueId: r.metadata.techniqueId as string,
        name: r.metadata.name as string,
        score: r.score,
    }));
}

/**
 * AI-Driven TTP Selection (Enhanced with RAG)
 */
export async function selectTTPsForAsset(
    context: TTPSelectionContext
): Promise<SelectedTTP[]> {
    logger.info({ context }, "Selecting TTPs for asset (RAG-enhanced)");

    // 1. Build semantic query from asset context
    const semanticQuery = buildSemanticQuery(context);

    // 2. Query RAG for relevant techniques
    const ragResults = await queryMitreRAG(semanticQuery, 30);

    logger.info({ ragResults: ragResults.length }, "RAG returned techniques");

    // 3. Fetch full details from DB
    const techniqueIds = ragResults.map(r => r.techniqueId);
    const techniques = await prisma.mitreTechnique.findMany({
        where: { id: { in: techniqueIds } },
        select: {
            id: true,
            name: true,
            description: true,
            tactics: true,
            platforms: true,
        },
    });

    // 4. Build context for Claude with RAG-enriched techniques
    if (techniques.length === 0) {
        logger.warn("RAG returned no techniques, falling back to basic selection");
        return selectTTPsBase(context);
    }
    const assetContext = `
Asset Type: ${context.assetType}
Target: ${context.target}
Environment: ${context.environment || "Unknown"}
${context.discoveredTechnologies ? `Technologies: ${context.discoveredTechnologies.join(", ")}` : ""}
${context.openPorts ? `Open Ports: ${context.openPorts.join(", ")}` : ""}
${context.detectedServices ? `Services: ${context.detectedServices.join(", ")}` : ""}
`.trim();

    const techniqueSummary = techniques
        .map((t) => {
            const ragScore = ragResults.find(r => r.techniqueId === t.id)?.score || 0;
            return `- ${t.id}: ${t.name} (Tactics: ${t.tactics.join(", ")}) [RAG Score: ${ragScore.toFixed(3)}]`;
        })
        .join("\n");

    const prompt = `You are a security assessment planner with access to MITRE ATT&CK framework via semantic search.

Based on the asset below, select 10-15 MOST RELEVANT techniques to test. The RAG system has already pre-filtered based on semantic similarity.

${assetContext}

RAG-Suggested MITRE Techniques (already semantically relevant):
${techniqueSummary}

For each selected technique, provide:
1. Technique ID (e.g., T1046)
2. Rationale (WHY this technique is critical for THIS specific asset)
3. Priority (1-10, how urgent to test)
4. Estimated Coverage (0.0-1.0, how well we can test it)

Respond in JSON array format:
[
  {
    "techniqueId": "T1046",
    "rationale": "Asset has open ports 80,443,3389 - must enumerate all services",
    "priority": 9,
    "estimatedCoverage": 0.95
  }
]

Focus on HIGH-RISK techniques that match the asset's attack surface.`;

    try {
        const response = await anthropic.messages.create({
            model: "claude-3-5-sonnet-20241022",
            max_tokens: 4000,
            messages: [{
                role: "user",
                content: prompt,
            }],
        });

        const content = response.content[0];
        if (content.type !== "text") {
            throw new Error("Unexpected response type");
        }

        const jsonMatch = content.text.match(/```json\n?([\s\S]*?)\n?```/) ||
            content.text.match(/\[[\s\S]*\]/);

        if (!jsonMatch) {
            logger.error({ response: content.text }, "Failed to parse TTP selection");
            throw new Error("Could not parse TTP selection from Claude");
        }

        const rawJson = jsonMatch[1] || jsonMatch[0];
        const selections: SelectedTTP[] = JSON.parse(rawJson);

        // Enrich with technique names
        const enriched = await Promise.all(
            selections.map(async (sel) => {
                const tech = await prisma.mitreTechnique.findUnique({
                    where: { id: sel.techniqueId },
                    select: { name: true },
                });
                return {
                    ...sel,
                    name: tech?.name || sel.techniqueId,
                };
            })
        );

        logger.info({ count: enriched.length }, "TTPs selected (RAG-enhanced)");
        return enriched;

    } catch (error) {
        logger.error({ error }, "TTP selection failed");
        throw error;
    }
}

/**
 * Build semantic query from asset context
 */
function buildSemanticQuery(context: TTPSelectionContext): string {
    const parts: string[] = [
        `Security testing for ${context.assetType}`,
    ];

    if (context.discoveredTechnologies && context.discoveredTechnologies.length > 0) {
        parts.push(`Technologies: ${context.discoveredTechnologies.join(", ")}`);
    }

    if (context.detectedServices && context.detectedServices.length > 0) {
        parts.push(`Services: ${context.detectedServices.join(", ")}`);
    }

    if (context.openPorts && context.openPorts.length > 0) {
        const keyPorts = context.openPorts.slice(0, 5);
        parts.push(`Ports: ${keyPorts.join(", ")}`);
    }

    return parts.join(". ");
}

/**
 * Initialize AssetTTP records for an asset (RAG-enhanced)
 */
export async function initializeAssetThreatModel(
    assetId: string,
    context: TTPSelectionContext
): Promise<void> {
    logger.info({ assetId }, "Initializing asset threat model (RAG-enhanced)");

    const selectedTTPs = await selectTTPsForAsset(context);

    for (const ttp of selectedTTPs) {
        await prisma.assetTTP.upsert({
            where: {
                assetId_techniqueId: {
                    assetId,
                    techniqueId: ttp.techniqueId,
                },
            },
            create: {
                assetId,
                techniqueId: ttp.techniqueId,
                status: "PENDING",
                coverage: ttp.estimatedCoverage,
                evidence: `AI Rationale (RAG): ${ttp.rationale} | Priority: ${ttp.priority}`,
            },
            update: {
                coverage: ttp.estimatedCoverage,
                evidence: `AI Rationale (RAG): ${ttp.rationale} | Priority: ${ttp.priority}`,
            },
        });
    }

    logger.info({ assetId, count: selectedTTPs.length }, "Threat model initialized (RAG-enhanced)");
}

/**
 * Get skills mapped to a technique
 */
export { getSkillsForTechnique } from "./selector.js";



