
import dotenv from "dotenv";
dotenv.config();

import { checkPineconeHealth } from "../../cisoai/intelligence/pinecone.js";
import { getEmbeddingsService } from "../../cisoai/intelligence/embeddings.js";

async function testConnectivity() {
    console.log("--- Testing RAG Connectivity ---");

    // 1. Test Pinecone
    try {
        console.log("Testing Pinecone...");
        const pineconeHealth = await checkPineconeHealth();
        console.log("Pinecone Health:", JSON.stringify(pineconeHealth, null, 2));
    } catch (err: any) {
        console.error("Pinecone Test Failed:", err.message);
    }

    // 2. Test Kimi Embeddings
    try {
        console.log("\nTesting Kimi Embeddings...");
        const embeddings = getEmbeddingsService();
        const result = await embeddings.embedSingle("Security vulnerability test query");
        console.log("Embeddings generated successfully. Vector length:", result.vector.length);
    } catch (err: any) {
        console.error("Embeddings Test Failed:", err.message);
    }

    console.log("\n--- Connectivity Test Finished ---");
}

testConnectivity();
