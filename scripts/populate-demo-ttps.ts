/**
 * Populate Demo TTPs for existing assets
 * 
 * This creates sample TTPs for assets that don't have any,
 * ensuring the Mind Map feature works immediately.
 */

import { prisma } from "../src/core/db.js";

// Common TTPs relevant for most asset types
const DEMO_TTPS = [
    { id: "T1046", name: "Network Service Scanning", rationale: "Asset is network-accessible", priority: 8 },
    { id: "T1110", name: "Brute Force", rationale: "Asset has authentication endpoints", priority: 9 },
    { id: "T1190", name: "Exploit Public-Facing Application", rationale: "Web-based attack surface", priority: 9 },
    { id: "T1059", name: "Command and Scripting Interpreter", rationale: "Potential for command injection", priority: 7 },
    { id: "T1078", name: "Valid Accounts", rationale: "Credential-based access risk", priority: 8 },
    { id: "T1021", name: "Remote Services", rationale: "Remote access capabilities", priority: 7 },
    { id: "T1071", name: "Application Layer Protocol", rationale: "Network communication monitoring", priority: 6 },
    { id: "T1083", name: "File and Directory Discovery", rationale: "Information gathering post-access", priority: 5 },
    { id: "T1018", name: "Remote System Discovery", rationale: "Lateral movement reconnaissance", priority: 6 },
    { id: "T1082", name: "System Information Discovery", rationale: "Target profiling", priority: 5 },
];

async function populateDemoTTPs() {
    console.log("🔧 Populating demo TTPs for assets...\n");

    // First, check if we have MITRE techniques
    const techniqueCount = await prisma.mitreTechnique.count();
    console.log(`MITRE Techniques in DB: ${techniqueCount}`);

    // Get all assets without TTPs
    const assets = await prisma.asset.findMany({
        include: {
            _count: { select: { assetTTPs: true } }
        }
    });

    console.log(`Found ${assets.length} assets\n`);

    for (const asset of assets) {
        if (asset._count.assetTTPs > 0) {
            console.log(`✓ ${asset.name} already has ${asset._count.assetTTPs} TTPs`);
            continue;
        }

        console.log(`Adding TTPs to: ${asset.name}`);

        // If we have real techniques, use them; otherwise create demo entries
        for (const ttp of DEMO_TTPS) {
            // Check if technique exists
            const technique = await prisma.mitreTechnique.findUnique({
                where: { id: ttp.id }
            });

            if (technique) {
                await prisma.assetTTP.create({
                    data: {
                        assetId: asset.id,
                        techniqueId: ttp.id,
                        status: "PENDING",
                        coverage: 0.8,
                        evidence: `Demo: ${ttp.rationale} | Priority: ${ttp.priority}`,
                    }
                });
                console.log(`  + Added ${ttp.id}: ${ttp.name}`);
            } else {
                // Create the technique if it doesn't exist
                await prisma.mitreTechnique.create({
                    data: {
                        id: ttp.id,
                        stixId: `attack-pattern--demo-${ttp.id}`,
                        name: ttp.name,
                        description: `${ttp.name} - Demo technique for asset threat modeling`,
                        platforms: ["Windows", "Linux", "macOS"],
                        tactics: ["initial-access", "execution"],
                        isSubTechnique: false,
                    }
                });
                await prisma.assetTTP.create({
                    data: {
                        assetId: asset.id,
                        techniqueId: ttp.id,
                        status: "PENDING",
                        coverage: 0.8,
                        evidence: `Demo: ${ttp.rationale} | Priority: ${ttp.priority}`,
                    }
                });
                console.log(`  + Created & Added ${ttp.id}: ${ttp.name}`);
            }
        }
    }

    console.log("\n✅ Demo TTPs populated!");
}

populateDemoTTPs()
    .catch(console.error)
    .finally(() => prisma.$disconnect());
