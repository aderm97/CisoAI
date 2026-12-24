
import { initPinecone } from "../src/cisoai/intelligence/pinecone.js";
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '../.env') });

async function checkIndex() {
    const PINECONE_INDEX_NAME = process.env.PINECONE_INDEX || "cisoai-security-knowledge";
    try {
        const pc = await initPinecone();
        const index = await pc.describeIndex(PINECONE_INDEX_NAME);
        console.log(`Index Name: ${index.name}`);
        console.log(`Dimension: ${index.dimension}`);
        console.log(`Metric: ${index.metric}`);
        console.log(`Spec:`, index.spec);
    } catch (err: any) {
        console.error(`Error describing index: ${err.message}`);
    }
}

checkIndex();
