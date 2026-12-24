
import { getIndexStats } from "../src/cisoai/intelligence/pinecone.js";
import path from "path";
import dotenv from "dotenv";
import { prisma } from "../src/core/db.js";
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '../.env') });

async function findOrgIdAndStats() {
    const assessment = await prisma.assessment.findUnique({
        where: { id: "0ffa9f5e-d8d9-48fc-be2e-19afe23dc397" }
    });
    console.log('Assessment Name:', assessment?.name);
    console.log('Organization ID:', assessment?.organizationId);

    try {
        const stats = await getIndexStats();
        console.log('Pinecone Stats:', JSON.stringify(stats, null, 2));
    } catch (err: any) {
        console.error('Pinecone Stats Error:', err.message);
    }

    await prisma.$disconnect();
}

findOrgIdAndStats();
