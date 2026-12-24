
import { initPinecone, getIndexStats } from "../src/cisoai/intelligence/pinecone.js";
import { getEmbeddingsService } from "../src/cisoai/intelligence/embeddings.js";
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.join(__dirname, '../.env') });

async function checkHealth() {
    console.log('--- RAG Health Check ---');

    // 1. Check Embeddings
    try {
        const embeddings = getEmbeddingsService();
        // @ts-ignore - accessing private to debug
        console.log(`Embeddings Provider: ${embeddings.provider}`);
        const testEmbed = await embeddings.embedSingle('test');
        console.log(`Embeddings Dimensions: ${testEmbed.vector.length}`);
        console.log(`Embeddings Model: ${testEmbed.model}`);
    } catch (err: any) {
        console.error(`Embeddings Error: ${err.message}`);
    }

    // 2. Check Pinecone
    try {
        await initPinecone();
        const stats = await getIndexStats();
        console.log(`Pinecone Connected: Yes`);
        console.log(`Pinecone Total Vectors: ${stats.totalVectorCount}`);
        console.log(`Pinecone Namespaces:`, stats.namespaces);
    } catch (err: any) {
        console.error(`Pinecone Error: ${err.message}`);
    }

    // 3. Check Anthropic
    console.log(`Anthropic Key Set: ${!!process.env.ANTHROPIC_API_KEY}`);
}

checkHealth().catch(console.error);
