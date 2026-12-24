
import { getIndex } from "../src/cisoai/intelligence/pinecone.js";
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '../.env') });

async function inspectVectors() {
    const index = await getIndex();
    const namespace = "org-default-org";

    console.log(`Inspecting namespace: ${namespace}`);
    const results = await index.namespace(namespace).query({
        vector: new Array(1024).fill(0),
        topK: 1,
        includeMetadata: true
    });

    if (results.matches && results.matches.length > 0) {
        console.log('Sample Vector Metadata:', JSON.stringify(results.matches[0].metadata, null, 2));
    } else {
        console.log('No vectors found in this namespace.');
    }
}

inspectVectors();
