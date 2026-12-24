import { prisma } from "../src/core/db.js";
import { ingestAssessment } from "../src/cisoai/intelligence/rag.js";


async function backfillRAG() {
    console.log('--- RAG Manual Ingestion (Backfill) ---');

    // Fetch all completed or relevant assessments
    const assessmentId = process.argv[2];
    const assessments = await prisma.assessment.findMany({
        where: assessmentId ? { id: assessmentId } : {},
        include: {
            findings: true,
        },
    });

    console.log(`Found ${assessments.length} assessments to ingest.`);

    for (const assessment of assessments) {
        if (assessment.findings.length === 0) {
            console.log(`Skipping assessment ${assessment.id} (no findings)`);
            continue;
        }

        console.log(`Ingesting assessment ${assessment.id}: ${assessment.name} (Org: ${assessment.organizationId})...`);
        try {
            const result = await ingestAssessment(
                {
                    id: assessment.id,
                    title: assessment.name || `Assessment ${assessment.id}`,
                    type: assessment.type,
                    target: assessment.target,
                    summary: (assessment.plan as any)?.objective?.description || "No summary available",
                    completedAt: assessment.completedAt || assessment.createdAt,
                },
                assessment.findings.map((f: any) => ({
                    id: f.id,
                    title: f.title,
                    description: f.description,
                    severity: f.severity.toLowerCase(),
                    evidence: typeof f.evidence === "string" ? f.evidence : JSON.stringify(f.evidence),
                    remediation: f.remediation || undefined,
                    asset: f.asset,
                })),
                assessment.organizationId
            );

            console.log(`✅ Success: ${result.chunksIngested} chunks ingested.`);
        } catch (err: any) {
            console.error(`❌ Failed to ingest assessment ${assessment.id}: ${err.message}`);
        }
    }

    await prisma.$disconnect();
    console.log('--- Backfill Complete ---');
}

backfillRAG();
