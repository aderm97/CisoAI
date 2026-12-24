import { Pinecone } from "@pinecone-database/pinecone";
import * as dotenv from "dotenv";
import * as fs from "fs";

dotenv.config();

async function main() {
    const log = [];
    log.push("--- Pinecone Debug Start ---");
    log.push(`API Key Present: ${!!process.env.PINECONE_API_KEY}`);

    try {
        const pinecone = new Pinecone({ apiKey: process.env.PINECONE_API_KEY! });

        log.push("Checking indexes...");
        const indexes = await pinecone.listIndexes();
        log.push("Indexes Found:");
        log.push(JSON.stringify(indexes, null, 2));

        if (indexes.indexes && indexes.indexes.length > 0) {
            const firstIndex = indexes.indexes[0].name;
            log.push(`Describing stats for index: ${firstIndex}`);

            // Try to connect to the reported index
            const idx = pinecone.index(firstIndex);
            const stats = await idx.describeIndexStats();
            log.push("Index Stats:");
            log.push(JSON.stringify(stats, null, 2));
        } else {
            log.push("No indexes found associated with this API Key.");
        }

    } catch (e: any) {
        log.push("ERROR OCCURRED:");
        log.push(e.message);
        log.push(e.stack);
        if (e.cause) {
            log.push("Caused by:");
            log.push(JSON.stringify(e.cause, null, 2));
        }
    }

    log.push("--- Pinecone Debug End ---");
    fs.writeFileSync("pinecone-debug.txt", log.join("\n"));
    console.log("Debug log written to pinecone-debug.txt");
}

main();
