
import { queryVectors } from "../src/cisoai/intelligence/pinecone.js";
import { getEmbeddingsService } from "../src/cisoai/intelligence/embeddings.js";
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '../.env') });

async function testSearch() {
    console.log('--- RAG Search Debug ---');

    const organizationId = "1ed84718-8416-68fe-91d1-ed8471884163";
    const query = "high severity findings";

    console.log(`1. Generating embedding for: "${query}"`);
    const embeddings = getEmbeddingsService();
    const queryEmbedding = await embeddings.embedSingle(query);
    console.log(`✅ Embedding generated. Dimensions: ${queryEmbedding.vector.length}`);

    console.log(`2. Querying Pinecone namespace: org-${organizationId}`);
    try {
        const results = await queryVectors(
            organizationId,
            queryEmbedding.vector,
            10
        );

        console.log(`✅ Search complete. Results: ${results.length}`);
        results.forEach((r, i) => {
            console.log(`[${i + 1}] Score: ${r.score.toFixed(4)} | Title: ${r.metadata.title} | Type: ${r.metadata.type}`);
        });
    } catch (err: any) {
        console.error(`❌ Search Failed: ${err.message}`);
    }
}

testSearch();
