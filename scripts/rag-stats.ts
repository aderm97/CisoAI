
import { getIndexStats } from "../src/cisoai/intelligence/pinecone.js";
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '../.env') });

async function checkStats() {
    console.log('--- Pinecone RAG Stats ---');
    try {
        const stats = await getIndexStats();
        console.log(JSON.stringify(stats, null, 2));
    } catch (err: any) {
        console.error(`Error: ${err.message}`);
    }
}

checkStats();
