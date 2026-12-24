
import { EmbeddingsService } from "../src/cisoai/intelligence/embeddings.js";
import { upsertVectors } from "../src/cisoai/intelligence/pinecone.js";
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '../.env') });

async function diagnose() {
    console.log('--- RAG Diagnostic ---');

    const embeddings = new EmbeddingsService('kimi');
    const text = "This is a test security finding for RAG ingestion verification.";

    console.log(`1. Embedding text: "${text}"`);
    try {
        const embedding = await embeddings.embedSingle(text);
        console.log(`✅ Embedding Success! Dimensions: ${embedding.vector.length}`);
        console.log(`Vector Preview (first 5): ${embedding.vector.slice(0, 5)}`);

        console.log('2. Upserting to Pinecone...');
        const vectorRecord = {
            id: "test-diag-1",
            values: embedding.vector,
            metadata: {
                type: "insight" as const,
                organizationId: "default-org",
                title: "Diagnostic Test",
                createdAt: new Date().toISOString()
            }
        };

        const result = await upsertVectors("default-org", [vectorRecord]);
        console.log(`✅ Upsert Success! Count: ${result.upsertedCount}`);
    } catch (err: any) {
        console.error(`❌ FAILURE: ${err.message}`);
        if (err.stack) console.error(err.stack);
    }
}

diagnose();
