
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function listAssessments() {
    const assessments = await prisma.assessment.findMany({
        take: 10,
        orderBy: { createdAt: 'desc' },
        include: {
            _count: {
                select: { findings: true }
            }
        }
    });

    console.log('Recent Assessments:');
    assessments.forEach(a => {
        console.log(`ID: ${a.id} | Name: ${a.name} | Findings: ${a._count.findings} | Source: ${a.sourceType}`);
    });

    await prisma.$disconnect();
}

listAssessments().catch(console.error);
