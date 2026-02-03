/**
 * MITRE ATT&CK TTP Selector
 * 
 * Intelligently selects relevant TTPs based on asset context using Claude.
 * This is the "Brain" that decides which techniques to test.
 */

import { prisma } from "../../core/db.js";
import { logger } from "../../lib/logger.js";
import Anthropic from "@anthropic-ai/sdk";

const anthropic = new Anthropic({
    apiKey: process.env.ANTHROPIC_API_KEY,
});

export interface TTPSelectionContext {
    assetType: string; // "web-app", "windows-ad", "linux-server", "cloud-aws"
    target: string;
    discoveredTechnologies?: string[]; // From reconnaissance
    openPorts?: number[];
    detectedServices?: string[];
    environment?: string; // "production", "staging", etc.
}

export interface SelectedTTP {
    techniqueId: string;
    name: string;
    rationale: string; // WHY Claude chose this TTP
    priority: number; // 1-10
    estimatedCoverage: number; // 0-1
}

/**
 * AI-Driven TTP Selection
 * Uses Claude to select relevant techniques based on reconnaissance
 */
export async function selectTTPsForAsset(
    context: TTPSelectionContext
): Promise<SelectedTTP[]> {
    logger.info({ context }, "Selecting TTPs for asset");

    // Get all available techniques
    const allTechniques = await prisma.mitreTechnique.findMany({
        select: {
            id: true,
            name: true,
            description: true,
            tactics: true,
            platforms: true,
        },
    });

    // Build context for Claude
    const assetContext = `
Asset Type: ${context.assetType}
Target: ${context.target}
Environment: ${context.environment || "Unknown"}
${context.discoveredTechnologies ? `\nTechnologies: ${context.discoveredTechnologies.join(", ")}` : ""}
${context.openPorts ? `\nOpen Ports: ${context.openPorts.join(", ")}` : ""}
${context.detectedServices ? `\nServices: ${context.detectedServices.join(", ")}` : ""}
`.trim();

    // Simplified technique list for prompt
    const techniqueSummary = allTechniques
        .map((t) => `- ${t.id}: ${t.name} (Tactics: ${t.tactics.join(", ")})`)
        .join("\n");

    const prompt = `You are a security assessment planner. Based on the asset reconnaissance below, select the MOST RELEVANT MITRE ATT&CK techniques to test.

${assetContext}

Available MITRE ATT&CK Techniques:
${techniqueSummary.slice(0, 10000)} # Truncate if too long

For each selected technique, provide:
1. Technique ID (e.g., T1046)
2. Rationale (WHY this technique is relevant for THIS specific asset)
3. Priority (1-10, how critical to test)
4. Estimated Coverage (0.0-1.0, how well we can test it)

Respond in JSON array format:
[
  {
    "techniqueId": "T1046",
    "rationale": "Asset has open ports 80,443,3389 indicating web and RDP services",
    "priority": 8,
    "estimatedCoverage": 0.9
  }
]

Select 10-20 techniques maximum. Focus on quality over quantity.`;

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

        // Parse JSON from response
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

        logger.info({ count: enriched.length }, "TTPs selected");
        return enriched;

    } catch (error) {
        logger.error({ error }, "TTP selection failed");
        throw error;
    }
}

/**
 * Initialize AssetTTP records for an asset
 */
export async function initializeAssetThreatModel(
    assetId: string,
    context: TTPSelectionContext
): Promise<void> {
    logger.info({ assetId }, "Initializing asset threat model");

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
                evidence: `AI Rationale: ${ttp.rationale} | Priority: ${ttp.priority}`,
            },
            update: {
                coverage: ttp.estimatedCoverage,
                evidence: `AI Rationale: ${ttp.rationale} | Priority: ${ttp.priority}`,
            },
        });
    }

    logger.info({ assetId, count: selectedTTPs.length }, "Threat model initialized");
}

/**
 * Get skills mapped to a technique
 */
export async function getSkillsForTechnique(techniqueId: string): Promise<string[]> {
    const mappings = await prisma.skillTTPMapping.findMany({
        where: { techniqueId },
        orderBy: { confidence: "desc" },
        select: { skillName: true },
    });

    return mappings.map((m) => m.skillName);
}



