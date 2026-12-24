import { prisma } from "../../db.js";

async function check() {
    const count = await prisma.mitreTechnique.count();
    console.log("MITRE Techniques in DB:", count);

    if (count > 0) {
        const sample = await prisma.mitreTechnique.findFirst();
        console.log("Sample technique:", sample?.id, sample?.name);
    }

    const assetCount = await prisma.asset.count();
    console.log("Assets in DB:", assetCount);

    const ttpCount = await prisma.assetTTP.count();
    console.log("AssetTTP mappings:", ttpCount);

    await prisma.$disconnect();
}

check();
