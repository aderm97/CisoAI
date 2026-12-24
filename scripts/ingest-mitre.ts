import XLSX from "xlsx";
import { Pinecone } from "@pinecone-database/pinecone";
import * as path from "path";
import * as fs from "fs";
import * as dotenv from "dotenv";

// Load environment variables
dotenv.config();

function logToFile(msg: string) {
    fs.appendFileSync("ingest-debug.log", msg + "\n");
    console.log(msg);
}

// Configuration
const EXCEL_PATH = path.join(process.cwd(), "legacy/config_and_data/enterprise-attack-v18.1.xlsx");
const PINECONE_INDEX = process.env.PINECONE_INDEX_MITRE || "cisoai-mitre-v18"; // Dedicated index for MITRE
const PINECONE_NAMESPACE = "mitre-attack-v18";
const BATCH_SIZE = 50;
const EMBEDDING_DIM = 1024; // Local Hashing Dimension

// Initialize Clients
if (!process.env.PINECONE_API_KEY) throw new Error("PINECONE_API_KEY is missing");

const pinecone = new Pinecone({ apiKey: process.env.PINECONE_API_KEY });

interface MitreTechnique {
    id: string; // "ID" column
    name: string; // "name" column
    description: string; // "description" column
    platforms: string[]; // "x_mitre_platforms" column
    tactics: string[]; // "tactics" derived column
    url: string; // "url" column
    type: string; // "type" column (usually "attack-pattern")
}

async function ensureIndex() {
    console.log(`🔍 Checking for index: ${PINECONE_INDEX}...`);
    const existing = await pinecone.listIndexes();
    const exists = existing.indexes?.find(i => i.name === PINECONE_INDEX);

    if (!exists) {
        console.log(`⚠️ Index '${PINECONE_INDEX}' not found. Creating it (Dim: ${EMBEDDING_DIM})...`);
        await pinecone.createIndex({
            name: PINECONE_INDEX,
            dimension: EMBEDDING_DIM,
            metric: 'cosine',
            spec: {
                serverless: {
                    cloud: 'aws',
                    region: 'us-east-1'
                }
            }
        });
        console.log("⏳ Waiting for index initialization...");
        await new Promise(resolve => setTimeout(resolve, 20000)); // Wait 20s
    } else {
        console.log("✅ Index exists.");
        if (exists.dimension !== EMBEDDING_DIM) {
            console.log(`⚠️ Index dimension mismatch (Exists: ${exists.dimension}, Needed: ${EMBEDDING_DIM}). Recreating...`);
            await pinecone.deleteIndex(PINECONE_INDEX);
            await new Promise(resolve => setTimeout(resolve, 5000)); // Wait for deletion

            await pinecone.createIndex({
                name: PINECONE_INDEX,
                dimension: EMBEDDING_DIM,
                metric: 'cosine',
                spec: {
                    serverless: {
                        cloud: 'aws',
                        region: 'us-east-1'
                    }
                }
            });
            console.log("⏳ Waiting for index initialization...");
            await new Promise(resolve => setTimeout(resolve, 20000));
        }
    }
}

// Deterministic Hash Function (matches src/cisoai/intelligence/embeddings.ts)
function hashString(str: string): number {
    let hash = 5381;
    for (let i = 0; i < str.length; i++) {
        hash = (hash * 33) ^ str.charCodeAt(i);
    }
    return hash;
}

async function getEmbedding(text: string): Promise<number[]> {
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

    // Normalize
    const norm = Math.sqrt(vector.reduce((sum, v) => sum + v * v, 0)) || 1;
    return vector.map((v) => v / norm);
}

async function ingestMitreData() {
    await ensureIndex();
    console.log(`🚀 Starting MITRE ATT&CK Ingestion from: ${EXCEL_PATH}`);

    // 1. Read Excel File
    if (!fs.existsSync(EXCEL_PATH)) {
        throw new Error(`File not found: ${EXCEL_PATH}`);
    }
    const workbook = XLSX.readFile(EXCEL_PATH);
    const sheetName = workbook.SheetNames.find(s => s.toLowerCase().includes("attack-pattern"));

    // Note: The MITRE Excel structure usually has a main sheet. 
    // If "attack-pattern" isn't found, we'll try the first sheet or look for specific column headers.
    const targetSheet = sheetName ? workbook.Sheets[sheetName] : workbook.Sheets[workbook.SheetNames[0]];

    const rawData: any[] = XLSX.utils.sheet_to_json(targetSheet);
    logToFile(`📊 Found ${rawData.length} rows in spreadsheet`);
    if (rawData.length > 0) {
        logToFile(`First row keys: ${Object.keys(rawData[0]).join(", ")}`);
        logToFile(`First row sample: ${JSON.stringify(rawData[0])}`);
    }

    // 2. Filter and Transform Data
    // Excel export from MITRE website is already filtered to techniques/software/groups usually.
    // We filter by ID starting with 'T' to ensure we only get Techniques (not Groups 'G' or Software 'S').
    const techniques: MitreTechnique[] = rawData
        .filter((row: any) => row["ID"] && row["ID"].startsWith("T")) // Filter for Techniques only
        .map((row: any) => ({
            id: row["ID"],
            name: row["name"],
            description: row["description"] || "",
            platforms: row["platforms"] ? row["platforms"].split(",").map((p: string) => p.trim()) : [],
            tactics: row["tactics"] ? row["tactics"].split(",").map((t: string) => t.trim()) : [],
            url: row["url"] || "",
            type: "attack-pattern" // Hardcoded since we filtered by ID
        }));

    logToFile(`✅ Filtered to ${techniques.length} active techniques`);

    // 3. Process in Batches
    const index = pinecone.index(PINECONE_INDEX);
    let processedCount = 0;

    for (let i = 0; i < techniques.length; i += BATCH_SIZE) {
        const batch = techniques.slice(i, i + BATCH_SIZE);
        logToFile(`📦 Processing batch ${i / BATCH_SIZE + 1} (${batch.length} items)...`);

        const vectors = [];

        for (const tech of batch) {
            // Construct embedding text: Rich semantic representation
            const embeddingText = `Technique: ${tech.name} (${tech.id})
Platforms: ${tech.platforms.join(", ")}
Description: ${tech.description}`;

            try {
                const embedding = await getEmbedding(embeddingText);

                vectors.push({
                    id: tech.id,
                    values: embedding,
                    metadata: {
                        name: tech.name,
                        description: tech.description.slice(0, 1000), // Truncate for metadata limits
                        platforms: tech.platforms,
                        url: tech.url,
                        source: "mitre-v18.1"
                    }
                });
            } catch (err: any) {
                logToFile(`⚠️ Failed to embed ${tech.id}: ${err.message}`);
            }
        }

        if (vectors.length > 0) {
            await index.namespace(PINECONE_NAMESPACE).upsert(vectors);
            processedCount += vectors.length;
            logToFile(`   Saved ${vectors.length} vectors to Pinecone.`);
        }
    }

    logToFile(`\n🎉 Ingestion Complete! Total techniques indexed: ${processedCount}`);
}

ingestMitreData().catch((e) => {
    logToFile(`CRASH: ${e.message}`);
    logToFile(e.stack);
    process.exit(1);
});
