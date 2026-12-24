import { Pinecone } from "@pinecone-database/pinecone";
import * as dotenv from "dotenv";

dotenv.config();

const PINECONE_INDEX = process.env.PINECONE_INDEX_MITRE || "cisoai-mitre-v18";
const PINECONE_NAMESPACE = "mitre-attack-v18";

async function verify() {
    console.log("🔍 Verifying Threat Model EL Pipeline...");

    if (!process.env.PINECONE_API_KEY) throw new Error("Missing PINECONE_API_KEY");

    const pinecone = new Pinecone({ apiKey: process.env.PINECONE_API_KEY });

    try {
        // 1. Check Index Stats
        const index = pinecone.index(PINECONE_INDEX);
        const stats = await index.describeIndexStats();
        console.log("📊 Index Stats:", JSON.stringify(stats, null, 2));

        const nsStats = stats.namespaces?.[PINECONE_NAMESPACE];
        if (!nsStats || nsStats.recordCount === 0) {
            console.error("❌ FAILURE: Namespace 'mitre-attack-v18' is empty or missing!");
            console.log("   -> Run 'npx tsx scripts/ingest-mitre.ts' to load data.");
            return;
        }
        console.log(`✅ Index contains ${nsStats.recordCount} records in namespace '${PINECONE_NAMESPACE}'.`);

        // Deterministic Hash Function
        function hashString(str: string): number {
            let hash = 5381;
            for (let i = 0; i < str.length; i++) {
                hash = (hash * 33) ^ str.charCodeAt(i);
            }
            return hash;
        }

        function getEmbedding(text: string): number[] {
            const VOCAB_SIZE = 1024;
            const vector = new Array(VOCAB_SIZE).fill(0);
            const words = text.toLowerCase().split(/\s+/)
                .filter(w => w.length > 2)
                .map(w => w.replace(/[^a-z0-9]/g, ''));

            if (words.length === 0) return vector;

            for (const word of words) {
                const hash = hashString(word);
                const idx = Math.abs(hash) % VOCAB_SIZE;
                vector[idx] += 1 / words.length;
            }

            const norm = Math.sqrt(vector.reduce((sum, v) => sum + v * v, 0)) || 1;
            return vector.map((v) => v / norm);
        }

        // 2. Test Retrieval
        console.log("\n🧪 Testing Retrieval for 'Windows Active Directory Domain Controller'...");
        const queryText = `Asset Type: windows-ad
Target: 10.0.0.5
Description: Windows Active Directory domain controller or member server with potential for credential attacks, Kerberos abuse, lateral movement, and privilege escalation
Technologies: 
Services: 
Environment: Production`;

        const vector = getEmbedding(queryText);

        const results = await index.namespace(PINECONE_NAMESPACE).query({
            vector: vector,
            topK: 5, // Just check top 5
            includeMetadata: true,
        });

        if (results.matches.length === 0) {
            console.error("❌ FAILURE: Query returned 0 matches.");
        } else {
            console.log("✅ SUCCESS: Retrieved matches:");
            results.matches.forEach(m => {
                console.log(`   - [${m.score?.toFixed(3)}] ${m.id}: ${(m.metadata as any).name}`);
            });
        }

    } catch (e) {
        console.error("❌ ERROR:", e);
    }
}

verify();
