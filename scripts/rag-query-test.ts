
import { queryRAG } from "../src/cisoai/intelligence/rag.js";
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '../.env') });

const ORG_ID = "default-org";

async function runTests() {
    console.log('=== RAG INTELLIGENCE & LATENCY TEST ===\n');

    const query = "how many devides were scanned and what are the categories of the assets in scope?";
    console.log(`Query: "${query}"`);

    try {
        const startTime = Date.now();
        const result = await queryRAG({
            organizationId: ORG_ID,
            query: query,
            topK: 10
        });
        const totalTime = Date.now() - startTime;

        console.log('\n--- Answer ---');
        console.log(result.answer);
        console.log('\n--- Latency ---');
        console.log(`Internal Latency: ${result.latencyMs}ms`);
        console.log(`Total Roundtrip: ${totalTime}ms`);
        console.log('\n--- Sources ---');
        console.log(`Count: ${result.sources.length}`);
        result.sources.forEach((s, i) => {
            console.log(`[Source ${i + 1}] ${s.title} (${s.type})`);
        });
    } catch (err: any) {
        console.error('Query Failed:', err.message);
    }
}

runTests();
