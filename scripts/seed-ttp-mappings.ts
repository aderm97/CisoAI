/**
 * Seed TTP → Skills Mappings
 * 
 * Creates initial mappings between MITRE techniques and our security tools/skills.
 * This is a foundational dataset that can be expanded over time.
 */

import { prisma } from "../src/core/db.js";
import { logger } from "../src/lib/logger.js";

interface SkillMapping {
    techniqueId: string;
    skillName: string;
    confidence: number;
    notes?: string;
}

// Foundational mappings for common techniques
const SKILL_MAPPINGS: SkillMapping[] = [
    // === RECONNAISSANCE ===
    { techniqueId: "T1046", skillName: "nmap", confidence: 0.95, notes: "Port scanning" },
    { techniqueId: "T1046", skillName: "masscan", confidence: 0.9, notes: "Fast port scanning" },
    { techniqueId: "T1046", skillName: "naabu", confidence: 0.85, notes: "Fast SYN scanner" },

    { techniqueId: "T1595", skillName: "nmap", confidence: 0.8, notes: "Active scanning" },
    { techniqueId: "T1595", skillName: "nuclei", confidence: 0.85, notes: "Vulnerability scanning" },

    { techniqueId: "T1592", skillName: "whois", confidence: 0.9, notes: "Domain enumeration" },
    { techniqueId: "T1592", skillName: "dig", confidence: 0.85, notes: "DNS queries" },

    { techniqueId: "T1590", skillName: "subfinder", confidence: 0.95, notes: "Subdomain discovery" },
    { techniqueId: "T1590", skillName: "amass", confidence: 0.9, notes: "Comprehensive enumeration" },

    // === INITIAL ACCESS ===
    { techniqueId: "T1190", skillName: "nuclei", confidence: 0.9, notes: "Exploit public-facing apps" },
    { techniqueId: "T1190", skillName: "nikto", confidence: 0.7, notes: "Web vuln scanning" },

    { techniqueId: "T1133", skillName: "evil-winrm", confidence: 0.85, notes: "External remote services" },
    { techniqueId: "T1133", skillName: "impacket-psexec", confidence: 0.8, notes: "RDP/SMB access" },

    { techniqueId: "T1078", skillName: "hydra", confidence: 0.8, notes: "Valid accounts brute-force" },
    { techniqueId: "T1078", skillName: "netexec", confidence: 0.85, notes: "Credential testing" },

    // === DISCOVERY ===
    { techniqueId: "T1018", skillName: "nmap", confidence: 0.85, notes: "Remote system discovery" },
    { techniqueId: "T1018", skillName: "netexec", confidence: 0.9, notes: "AD enumeration" },

    { techniqueId: "T1087", skillName: "enum4linux-ng", confidence: 0.9, notes: "Account discovery" },
    { techniqueId: "T1087", skillName: "netexec", confidence: 0.95, notes: "AD user enumeration" },

    // === CREDENTIAL ACCESS ===
    { techniqueId: "T1003", skillName: "impacket-secretsdump", confidence: 0.95, notes: "OS credential dumping" },
    { techniqueId: "T1003", skillName: "netexec", confidence: 0.9, notes: "SAM/LSA dumping" },

    { techniqueId: "T1110", skillName: "hydra", confidence: 0.95, notes: "Brute force" },
    { techniqueId: "T1110", skillName: "hashcat", confidence: 0.9, notes: "Hash cracking" },
    { techniqueId: "T1110", skillName: "john", confidence: 0.85, notes: "Password cracking" },

    // === EXECUTION ===
    { techniqueId: "T1059", skillName: "bash_execute", confidence: 0.8, notes: "Command/script interpreter" },
    { techniqueId: "T1059", skillName: "impacket-wmiexec", confidence: 0.85, notes: "WMI execution" },

    // === COLLECTION ===
    { techniqueId: "T1119", skillName: "tshark", confidence: 0.85, notes: "Automated collection" },
    { techniqueId: "T1119", skillName: "tcpdump", confidence: 0.8, notes: "Network capture" },

    // === LATERAL MOVEMENT ===
    { techniqueId: "T1021", skillName: "impacket-psexec", confidence: 0.95, notes: "Remote services" },
    { techniqueId: "T1021", skillName: "evil-winrm", confidence: 0.9, notes: "WinRM access" },
    { techniqueId: "T1021", skillName: "impacket-wmiexec", confidence: 0.9, notes: "WMI lateral movement" },
];

async function seedMappings() {
    logger.info("Seeding TTP → Skills mappings...");

    let count = 0;
    let skipped = 0;

    for (const mapping of SKILL_MAPPINGS) {
        try {
            // Check if technique exists
            const technique = await prisma.mitreTechnique.findUnique({
                where: { id: mapping.techniqueId },
            });

            if (!technique) {
                logger.warn({ techniqueId: mapping.techniqueId }, "Technique not found, skipping");
                skipped++;
                continue;
            }

            await prisma.skillTTPMapping.upsert({
                where: {
                    techniqueId_skillName: {
                        techniqueId: mapping.techniqueId,
                        skillName: mapping.skillName,
                    },
                },
                create: mapping,
                update: {
                    confidence: mapping.confidence,
                    notes: mapping.notes,
                },
            });

            count++;
        } catch (error) {
            logger.error({ mapping, error }, "Failed to seed mapping");
        }
    }

    logger.info({ count, skipped }, "Skill mappings seeded");
    return { count, skipped };
}

async function main() {
    try {
        logger.info("Starting TTP → Skills seeding...");

        const result = await seedMappings();

        console.log(`\n✅ Successfully seeded ${result.count} TTP → Skills mappings`);
        if (result.skipped > 0) {
            console.log(`⚠️  Skipped ${result.skipped} mappings (techniques not found)`);
        }
    } catch (error) {
        logger.error({ error }, "Seeding failed");
        console.error("❌ Seeding failed:", error);
        process.exit(1);
    } finally {
        await prisma.$disconnect();
    }
}

main();
