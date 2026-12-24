import { prisma } from "../../db.js";

async function diagnose() {
    console.log("=== TTP Mind Map Diagnostic ===\n");

    // 1. Check MitreTechnique count
    const techniqueCount = await prisma.mitreTechnique.count();
    console.log(`1. MITRE Techniques in DB: ${techniqueCount}`);
    if (techniqueCount === 0) {
        console.log("   ⚠️  NO MITRE TECHNIQUES! Run: npx tsx scripts/ingest-mitre.ts");
    }

    // 2. Check Asset count
    const assetCount = await prisma.asset.count();
    console.log(`2. Assets in DB: ${assetCount}`);

    // 3. Check AssetTTP count
    const assetTTPCount = await prisma.assetTTP.count();
    console.log(`3. AssetTTP mappings in DB: ${assetTTPCount}`);
    if (assetTTPCount === 0 && assetCount > 0) {
        console.log("   ⚠️  Assets exist but no TTPs are mapped!");
    }

    // 4. Show a sample asset with TTPs
    if (assetCount > 0) {
        const sampleAsset = await prisma.asset.findFirst({
            include: {
                assetTTPs: {
                    take: 5,
                    include: { technique: true }
                }
            }
        });
        console.log(`\n4. Sample Asset: ${sampleAsset?.name} (${sampleAsset?.id})`);
        console.log(`   TTPs attached: ${sampleAsset?.assetTTPs?.length || 0}`);
        if (sampleAsset?.assetTTPs && sampleAsset.assetTTPs.length > 0) {
            console.log("   Sample TTPs:");
            sampleAsset.assetTTPs.forEach(ttp => {
                console.log(`     - ${ttp.technique?.id}: ${ttp.technique?.name}`);
            });
        }
    }

    // 5. Check if Anthropic API key is set
    const hasApiKey = !!process.env.ANTHROPIC_API_KEY;
    console.log(`\n5. ANTHROPIC_API_KEY set: ${hasApiKey ? "Yes" : "NO!"}`);
    if (!hasApiKey) {
        console.log("   ⚠️  Without an API key, the AI cannot generate threat models!");
    }

    console.log("\n=== End Diagnostic ===");
}

diagnose()
    .catch(console.error)
    .finally(() => prisma.$disconnect());
