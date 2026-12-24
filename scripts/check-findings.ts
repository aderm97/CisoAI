
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function checkFindings() {
    const assessmentId = process.argv[2];
    if (!assessmentId) {
        console.error('Please provide an assessment ID');
        process.exit(1);
    }

    console.log(`Checking assessment: ${assessmentId}`);
    const assessment = await prisma.assessment.findUnique({
        where: { id: assessmentId },
        include: {
            findings: true,
            _count: {
                select: { findings: true }
            }
        }
    });

    if (!assessment) {
        console.error('Assessment not found');
        process.exit(1);
    }

    console.log(`Total findings (count): ${assessment._count.findings}`);
    console.log(`Total findings (array length): ${assessment.findings.length}`);

    console.log('\nFindings list:');
    assessment.findings.forEach((f, i) => {
        console.log(`${i + 1}. [${f.severity}] ${f.title} (Asset: ${f.asset})`);
    });

    await prisma.$disconnect();
}

checkFindings().catch(err => {
    console.error(err);
    process.exit(1);
});
