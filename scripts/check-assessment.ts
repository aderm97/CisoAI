
import { prisma } from "../src/core/db.js";

async function main() {
    const id = process.argv[2];
    if (!id) {
        console.error("Please provide an assessment ID");
        process.exit(1);
    }

    try {
        const assessment = await prisma.assessment.findUnique({
            where: { id },
            select: {
                id: true,
                isDemoMode: true,
                status: true,
                type: true,
                target: true,
                organizationId: true
            }
        });

        console.log("ASSESSMENT STATUS:");
        console.log(JSON.stringify(assessment, null, 2));

    } catch (e) {
        console.error("Database error:", e);
    } finally {
        await prisma.$disconnect();
    }
}

main();
