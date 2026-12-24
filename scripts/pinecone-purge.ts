
import { getIndex } from "../src/cisoai/intelligence/pinecone.js";
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '../.env') });

async function purgeAndStats() {
    const index = await getIndex();

    console.log('--- Pinecone Purge & Stats ---');

    const statsBefore = await index.describeIndexStats();
    console.log('Stats Before:', JSON.stringify(statsBefore, null, 2));

    if (statsBefore.namespaces && statsBefore.namespaces['org-default-org']) {
        console.log('Purging org-default-org...');
        await index.namespace('org-default-org').deleteAll();
        console.log('Purge complete.');
    }

    const statsAfter = await index.describeIndexStats();
    console.log('Stats After:', JSON.stringify(statsAfter, null, 2));
}

purgeAndStats();
