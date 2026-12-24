/**
 * Ingest MITRE ATT&CK into RAG
 * 
 * Chunks MITRE techniques and stores them in Pinecone for semantic search.
 * This enables:
 * - Natural language TTP queries ("How do I test for credential dumping?")
 * - Semantic TTP selection based on asset context
 * - User chatbot queries about MITRE techniques
 */

import { prisma } from "../src/core/db.js";
import { logger } from "../src/lib/logger.js";
import { getEmbeddingsService } from "../src/cisoai/intelligence/embeddings.js";
import { upsertVectors, type VectorRecord } from "../src/cisoai/intelligence/pinecone.js";

const GLOBAL_ORG_ID = "mitre-global"; // Global namespace for MITRE data

interface MitreTechniqueChunk {
    id: string;
    content: string;
    metadata: {
        type: "mitre_technique";
        techniqueId: string;
        name: string;
        tactics: string[];
        platforms: string[];
        organizationId: string;
        title: string;
        createdAt: string;
        isSubTechnique: boolean;
    };
}

/**
 * Chunk a single MITRE technique for RAG
 */
function chunkMitreTechnique(technique: {
    id: string;
    name: string;
    description: string;
    platforms: string[];
    tactics: string[];
    detectionMethods?: string | null;
    mitigations?: string | null;
    isSubTechnique: boolean;
}): MitreTechniqueChunk {
    // Create a rich, semantic content block
    const content = `
Technique: ${technique.id} - ${technique.name}
Tactics: ${technique.tactics.join(", ")}
Platforms: ${technique.platforms.join(", ")}

Description:
${technique.description}

${technique.detectionMethods ? `Detection Methods:\n${technique.detectionMethods}\n` : ""}
${technique.mitigations ? `Mitigations:\n${technique.mitigations}\n` : ""}

Keywords: ${[
            technique.name.toLowerCase(),
            ...technique.tactics.map(t => t.toLowerCase()),
            ...technique.platforms.map(p => p.toLowerCase()),
            technique.isSubTechnique ? "sub-technique" : "technique"
        ].join(", ")}
`.trim();

    return {
        id: `mitre-${technique.id}`,
        content,
        metadata: {
            type: "mitre_technique",
            techniqueId: technique.id,
            name: technique.name,
            tactics: technique.tactics,
            platforms: technique.platforms,
            organizationId: GLOBAL_ORG_ID,
            title: `${technique.id}: ${technique.name}`,
            createdAt: new Date().toISOString(),
            isSubTechnique: technique.isSubTechnique,
        },
    };
}

/**
 * Ingest all MITRE techniques into RAG
 */
async function ingestMitreToRAG() {
    logger.info("Starting MITRE ATT&CK RAG ingestion...");

    const embeddings = getEmbeddingsService();

    // 1. Fetch all techniques from database
    const techniques = await prisma.mitreTechnique.findMany({
        select: {
            id: true,
            name: true,
            description: true,
            platforms: true,
            tactics: true,
            detectionMethods: true,
            mitigations: true,
            isSubTechnique: true,
        },
    });

    logger.info({ count: techniques.length }, "Fetched techniques from database");

    // 2. Chunk all techniques
    const chunks = techniques.map(chunkMitreTechnique);

    // 3. Generate embeddings in batches
    const vectors: VectorRecord[] = [];
    const BATCH_SIZE = 50; // Embed in batches to avoid rate limits

    for (let i = 0; i < chunks.length; i += BATCH_SIZE) {
        const batch = chunks.slice(i, i + BATCH_SIZE);

        logger.info(`Processing batch ${Math.floor(i / BATCH_SIZE) + 1}/${Math.ceil(chunks.length / BATCH_SIZE)}`);

        for (const chunk of batch) {
            try {
                const embedding = await embeddings.embedSingle(chunk.content);
                vectors.push({
                    id: chunk.id,
                    values: embedding.vector,
                    metadata: chunk.metadata as any,
                });
            } catch (error: any) {
                logger.error({ error, techniqueId: chunk.metadata.techniqueId }, "Failed to embed technique");
            }
        }

        // Small delay between batches
        if (i + BATCH_SIZE < chunks.length) {
            await new Promise(resolve => setTimeout(resolve, 500));
        }
    }

    logger.info({ vectorCount: vectors.length }, "Generated embeddings");

    // 4. Upsert to Pinecone
    if (vectors.length > 0) {
        const result = await upsertVectors(GLOBAL_ORG_ID, vectors);
        logger.info({ upserted: result.upsertedCount }, "Upserted to Pinecone");
    }

    logger.info("MITRE ATT&CK RAG ingestion complete");
    return {
        techniquesProcessed: techniques.length,
        vectorsUpserted: vectors.length,
    };
}

async function main() {
    try {
        console.log("🚀 Ingesting MITRE ATT&CK into RAG...\n");

        const result = await ingestMitreToRAG();

        console.log(`\n✅ Successfully ingested MITRE into RAG:`);
        console.log(`   - ${result.techniquesProcessed} techniques processed`);
        console.log(`   - ${result.vectorsUpserted} vectors stored in Pinecone`);
        console.log(`\nYou can now query MITRE using natural language!`);
        console.log(`Example: "How do I test for privilege escalation in Windows?"`);
    } catch (error) {
        console.error("❌ Ingestion failed:", error);
        process.exit(1);
    } finally {
        await prisma.$disconnect();
    }
}

main();
