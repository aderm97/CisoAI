
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '../.env') });

async function testKimiEmbeddings() {
    const apiKey = process.env.KIMI_API_KEY;
    if (!apiKey) {
        console.error('KIMI_API_KEY NOT SET');
        return;
    }

    console.log('Testing Kimi Embeddings...');
    try {
        const response = await fetch('https://api.moonshot.ai/v1/embeddings', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`
            },
            body: JSON.stringify({
                input: 'Test string for embeddings',
                model: 'moonshot-embed-v1'
            })
        });

        if (!response.ok) {
            const error = await response.text();
            console.error(`Kimi API Error: ${response.status} - ${error}`);
            return;
        }

        const data = await response.json() as any;
        console.log('Kimi Embeddings Response Received');
        console.log(`Dimensions: ${data.data[0].embedding.length}`);
        console.log(`Model: ${data.model}`);
    } catch (err: any) {
        console.error(`Fetch Error: ${err.message}`);
    }
}

testKimiEmbeddings();
