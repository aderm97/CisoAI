/**
 * Production-Ready MITRE ATT&CK TTP Selector (Retrieval Augmented)
 * 
 * Uses Pinecone Vector Search to retrieve MITRE v18.1 techniques based on:
 * - Asset type (web-app, windows-ad, linux-server, cloud-aws, etc.)
 * - Asset target and environment
 * - Discovered technologies and services
 */

import { Pinecone } from "@pinecone-database/pinecone";
import { prisma } from "../../core/db.js";
import { logger } from "../../lib/logger.js";
import { EmbeddingsService } from "../intelligence/embeddings.js";

// =============================================================================
// Clients Configuration
// =============================================================================

let _pinecone: Pinecone | null = null;

const PINECONE_INDEX = process.env.PINECONE_INDEX_MITRE || "cisoai-mitre-v18";
const PINECONE_NAMESPACE = "mitre-attack-v18"; // Specific namespace for versioned data

function getPineconeClient(): Pinecone {
    if (!_pinecone) {
        if (!process.env.PINECONE_API_KEY) {
            throw new Error("PINECONE_API_KEY not set");
        }
        _pinecone = new Pinecone({ apiKey: process.env.PINECONE_API_KEY });
    }
    return _pinecone;
}

// =============================================================================
// Types
// =============================================================================

export interface TTPSelectionContext {
    assetType: string;
    target: string;
    discoveredTechnologies?: string[];
    openPorts?: number[];
    detectedServices?: string[];
    environment?: string;
}

export interface SelectedTTP {
    techniqueId: string;
    name: string;
    rationale: string;
    priority: number;
    estimatedCoverage: number;
}

// =============================================================================
// Asset Type to Attack Surface Mapping
// =============================================================================

const ASSET_TYPE_CONTEXT: Record<string, string> = {
    "web-app": "Web application with HTTP/HTTPS endpoints, potential for injection attacks, authentication bypass, session hijacking, and API abuse",
    "windows-ad": "Windows Active Directory domain controller or member server with potential for credential attacks, Kerberos abuse, lateral movement, and privilege escalation",
    "linux-server": "Linux server with potential for privilege escalation, container escape, SSH attacks, and service exploitation",
    "cloud-aws": "AWS cloud infrastructure with potential for IAM abuse, S3 bucket misconfigurations, EC2 metadata attacks, and cross-account access",
    "cloud-azure": "Azure cloud infrastructure with potential for Azure AD attacks, storage account abuse, and managed identity exploitation",
    "database": "Database server with potential for SQL injection, credential theft, data exfiltration, and backup abuse",
    "network-device": "Network device (router/switch/firewall) with potential for configuration abuse, traffic interception, and management interface attacks",
    "container": "Containerized application with potential for container escape, image vulnerabilities, and orchestrator attacks",
    "iot-device": "IoT device with potential for firmware attacks, default credentials, and protocol exploitation",
    "api-gateway": "API gateway with potential for authentication bypass, rate limit abuse, and injection attacks",
};

// =============================================================================
// TTP Selection using Vector Search
// =============================================================================

export async function selectTTPsForAsset(
    context: TTPSelectionContext
): Promise<SelectedTTP[]> {
    logger.info({ context }, "Selecting TTPs for asset using Vector Search (MITRE v18.1)");

    if (!process.env.PINECONE_API_KEY || !process.env.KIMI_API_KEY) {
        logger.warn("Missing API keys, using static fallback");
        return selectStaticTTPs(context);
    }

    try {
        // 1. Generate Query Vector from Asset Context
        // We create a rich textual representation of the asset to find semantically similar threat vectors
        const queryText = `Asset Type: ${context.assetType}
Target: ${context.target}
Description: ${ASSET_TYPE_CONTEXT[context.assetType] || ""}
Technologies: ${context.discoveredTechnologies?.join(", ") || ""}
Services: ${context.detectedServices?.join(", ") || ""}
Environment: ${context.environment || "Production"}`;

        // Use local embeddings (deterministic hashing) to match ingestion
        // We force "local" provider because Kimi API does not support embeddings
        const embeddingsService = new EmbeddingsService("local");
        const embedding = await embeddingsService.embedSingle(queryText);
        const vector = embedding.vector;

        // 2. Query Pinecone
        const pinecone = getPineconeClient();
        const index = pinecone.index(PINECONE_INDEX);

        const searchResults = await index.namespace(PINECONE_NAMESPACE).query({
            vector,
            topK: 15,
            includeMetadata: true,
        });

        if (searchResults.matches.length === 0) {
            logger.warn("No vector matches found, using fallback");
            return selectStaticTTPs(context);
        }

        // 3. Map Results to SelectedTTP
        const selectedTTPs: SelectedTTP[] = searchResults.matches.map(match => {
            const md = match.metadata as any;
            return {
                techniqueId: match.id, // MITRE ID is stored as the vector ID
                name: md.name || match.id,
                rationale: `Matched based on asset similarity (Score: ${match.score?.toFixed(2)}). ${md.description?.slice(0, 100) || ""}...`,
                priority: match.score && match.score > 0.85 ? 9 : 7,
                estimatedCoverage: 0.8 // Baseline coverage
            };
        });

        logger.info({ count: selectedTTPs.length }, "TTPs retrieved from Vector DB");
        return selectedTTPs;

    } catch (error: any) {
        logger.error({ error: error.message, stack: error.stack }, "Vector TTP selection failed, using fallback");
        return selectStaticTTPs(context);
    }
}

// =============================================================================
// Initialize Asset Threat Model
// =============================================================================

export async function initializeAssetThreatModel(
    assetId: string,
    context: TTPSelectionContext
): Promise<void> {
    logger.info({ assetId, assetType: context.assetType }, "Initializing asset threat model");

    try {
        const selectedTTPs = await selectTTPsForAsset(context);

        if (selectedTTPs.length === 0) {
            logger.warn({ assetId }, "No TTPs selected - using emergency fallback");
            const fallbackTTPs = selectStaticTTPs(context);
            for (const ttp of fallbackTTPs) {
                await upsertAssetTTP(assetId, ttp);
            }
        } else {
            for (const ttp of selectedTTPs) {
                await upsertAssetTTP(assetId, ttp);
            }
        }

        const finalCount = await prisma.assetTTP.count({ where: { assetId } });
        logger.info({ assetId, count: finalCount }, "Threat model initialized successfully");

    } catch (error: any) {
        logger.error({ error: error.message, assetId }, "Failed to initialize threat model");
        // Ensure we always have some TTPs even on complete failure
        const emergencyTTPs = selectStaticTTPs(context);
        for (const ttp of emergencyTTPs) {
            try {
                await upsertAssetTTP(assetId, ttp);
            } catch (e) {
                logger.error({ error: e, ttp: ttp.techniqueId }, "Emergency TTP upsert failed");
            }
        }
    }
}

// =============================================================================
// Helper Functions
// =============================================================================

async function upsertAssetTTP(assetId: string, ttp: SelectedTTP): Promise<void> {
    // First ensure the technique exists in our relational DB (Postgres)
    // We treat Postgres as the source of truth for "known techniques" in the system context
    let technique = await prisma.mitreTechnique.findUnique({
        where: { id: ttp.techniqueId }
    });

    if (!technique) {
        // Create minimal technique record if it doesn't exist
        await prisma.mitreTechnique.create({
            data: {
                id: ttp.techniqueId,
                stixId: `attack-pattern--${ttp.techniqueId.toLowerCase()}`,
                name: ttp.name,
                description: ttp.rationale,
                platforms: ["Windows", "Linux", "macOS"],
                tactics: ["initial-access"], // Default, refined by what we know
                isSubTechnique: ttp.techniqueId.includes("."),
            }
        });
    }

    await prisma.assetTTP.upsert({
        where: {
            assetId_techniqueId: {
                assetId,
                techniqueId: ttp.techniqueId,
            },
        },
        create: {
            assetId,
            techniqueId: ttp.techniqueId,
            status: "PENDING",
            coverage: ttp.estimatedCoverage,
            evidence: `Vector Analysis: ${ttp.rationale} | Priority: ${ttp.priority}/10`,
        },
        update: {
            coverage: ttp.estimatedCoverage,
            evidence: `Vector Analysis: ${ttp.rationale} | Priority: ${ttp.priority}/10`,
        },
    });
}

// =============================================================================
// Static Fallback Selection (Used when AI is unavailable)
// =============================================================================

function selectStaticTTPs(context: TTPSelectionContext): SelectedTTP[] {
    const assetType = context.assetType.toLowerCase();

    // Type-specific TTP mappings
    const ttpMappings: Record<string, SelectedTTP[]> = {
        "web-app": [
            { techniqueId: "T1190", name: "Exploit Public-Facing Application", rationale: "Web applications are primary targets for exploitation", priority: 9, estimatedCoverage: 0.9 },
            { techniqueId: "T1059.007", name: "JavaScript", rationale: "Web apps commonly vulnerable to XSS and script injection", priority: 8, estimatedCoverage: 0.85 },
            { techniqueId: "T1110", name: "Brute Force", rationale: "Authentication endpoints require credential attack testing", priority: 8, estimatedCoverage: 0.9 },
            { techniqueId: "T1078", name: "Valid Accounts", rationale: "Session hijacking and credential reuse risks", priority: 7, estimatedCoverage: 0.8 },
            { techniqueId: "T1071.001", name: "Web Protocols", rationale: "HTTP/HTTPS communication analysis required", priority: 7, estimatedCoverage: 0.85 },
            { techniqueId: "T1552.001", name: "Credentials In Files", rationale: "Configuration files may contain secrets", priority: 6, estimatedCoverage: 0.7 },
            { techniqueId: "T1087", name: "Account Discovery", rationale: "User enumeration through web endpoints", priority: 6, estimatedCoverage: 0.75 },
            { techniqueId: "T1499", name: "Endpoint Denial of Service", rationale: "Rate limiting and DoS resilience testing", priority: 5, estimatedCoverage: 0.8 },
        ],
        "windows-ad": [
            { techniqueId: "T1558", name: "Steal or Forge Kerberos Tickets", rationale: "Active Directory is vulnerable to Kerberoasting", priority: 10, estimatedCoverage: 0.95 },
            { techniqueId: "T1003", name: "OS Credential Dumping", rationale: "Domain controllers store critical credentials", priority: 10, estimatedCoverage: 0.9 },
            { techniqueId: "T1078.002", name: "Domain Accounts", rationale: "Domain account compromise is primary attack vector", priority: 9, estimatedCoverage: 0.85 },
            { techniqueId: "T1021.002", name: "SMB/Windows Admin Shares", rationale: "Lateral movement via SMB shares", priority: 9, estimatedCoverage: 0.9 },
            { techniqueId: "T1087.002", name: "Domain Account Discovery", rationale: "AD enumeration for privilege escalation paths", priority: 8, estimatedCoverage: 0.85 },
            { techniqueId: "T1484", name: "Domain Policy Modification", rationale: "GPO abuse for persistence", priority: 8, estimatedCoverage: 0.8 },
            { techniqueId: "T1134", name: "Access Token Manipulation", rationale: "Token impersonation for privilege escalation", priority: 7, estimatedCoverage: 0.75 },
            { techniqueId: "T1136.002", name: "Domain Account Creation", rationale: "Persistence via domain account creation", priority: 7, estimatedCoverage: 0.8 },
        ],
        "linux-server": [
            { techniqueId: "T1068", name: "Exploitation for Privilege Escalation", rationale: "Linux privilege escalation is critical attack path", priority: 9, estimatedCoverage: 0.85 },
            { techniqueId: "T1021.004", name: "SSH", rationale: "SSH is primary remote access vector", priority: 9, estimatedCoverage: 0.9 },
            { techniqueId: "T1059.004", name: "Unix Shell", rationale: "Shell command injection and abuse", priority: 8, estimatedCoverage: 0.85 },
            { techniqueId: "T1053.003", name: "Cron", rationale: "Cron job persistence and abuse", priority: 7, estimatedCoverage: 0.8 },
            { techniqueId: "T1552.004", name: "Private Keys", rationale: "SSH key theft for lateral movement", priority: 8, estimatedCoverage: 0.85 },
            { techniqueId: "T1548.001", name: "Setuid and Setgid", rationale: "SUID binary exploitation", priority: 7, estimatedCoverage: 0.75 },
            { techniqueId: "T1070.004", name: "File Deletion", rationale: "Log and evidence tampering", priority: 6, estimatedCoverage: 0.7 },
            { techniqueId: "T1098.004", name: "SSH Authorized Keys", rationale: "Persistence via authorized_keys", priority: 7, estimatedCoverage: 0.8 },
        ],
        "database": [
            { techniqueId: "T1190", name: "Exploit Public-Facing Application", rationale: "Database interfaces may be exposed", priority: 9, estimatedCoverage: 0.85 },
            { techniqueId: "T1110", name: "Brute Force", rationale: "Database authentication testing", priority: 8, estimatedCoverage: 0.9 },
            { techniqueId: "T1005", name: "Data from Local System", rationale: "Data exfiltration from database files", priority: 8, estimatedCoverage: 0.85 },
            { techniqueId: "T1078", name: "Valid Accounts", rationale: "Database credential abuse", priority: 8, estimatedCoverage: 0.8 },
            { techniqueId: "T1565", name: "Data Manipulation", rationale: "Data integrity attacks", priority: 7, estimatedCoverage: 0.75 },
            { techniqueId: "T1074", name: "Data Staged", rationale: "Staging data for exfiltration", priority: 6, estimatedCoverage: 0.7 },
        ],
        "cloud-aws": [
            { techniqueId: "T1078.004", name: "Cloud Accounts", rationale: "AWS IAM credential abuse", priority: 9, estimatedCoverage: 0.9 },
            { techniqueId: "T1530", name: "Data from Cloud Storage", rationale: "S3 bucket data exfiltration", priority: 9, estimatedCoverage: 0.85 },
            { techniqueId: "T1552.005", name: "Cloud Instance Metadata API", rationale: "EC2 metadata attacks for credential theft", priority: 8, estimatedCoverage: 0.85 },
            { techniqueId: "T1098", name: "Account Manipulation", rationale: "IAM policy and role abuse", priority: 8, estimatedCoverage: 0.8 },
            { techniqueId: "T1580", name: "Cloud Infrastructure Discovery", rationale: "AWS resource enumeration", priority: 7, estimatedCoverage: 0.85 },
            { techniqueId: "T1538", name: "Cloud Service Dashboard", rationale: "Console access and abuse", priority: 6, estimatedCoverage: 0.7 },
        ],
    };

    // Default TTPs for unknown asset types
    const defaultTTPs: SelectedTTP[] = [
        { techniqueId: "T1046", name: "Network Service Scanning", rationale: "Network reconnaissance required", priority: 8, estimatedCoverage: 0.9 },
        { techniqueId: "T1110", name: "Brute Force", rationale: "Authentication testing required", priority: 8, estimatedCoverage: 0.85 },
        { techniqueId: "T1078", name: "Valid Accounts", rationale: "Credential-based access testing", priority: 7, estimatedCoverage: 0.8 },
        { techniqueId: "T1071", name: "Application Layer Protocol", rationale: "Network communication analysis", priority: 6, estimatedCoverage: 0.75 },
        { techniqueId: "T1082", name: "System Information Discovery", rationale: "Target profiling required", priority: 5, estimatedCoverage: 0.8 },
        { techniqueId: "T1083", name: "File and Directory Discovery", rationale: "Information gathering", priority: 5, estimatedCoverage: 0.75 },
    ];

    // Try to match asset type
    for (const [key, ttps] of Object.entries(ttpMappings)) {
        if (assetType.includes(key) || key.includes(assetType)) {
            return ttps;
        }
    }

    return defaultTTPs;
}

export async function getSkillsForTechnique(techniqueId: string): Promise<string[]> {
    const mappings = await prisma.skillTTPMapping.findMany({
        where: { techniqueId },
        orderBy: { confidence: "desc" },
        select: { skillName: true },
    });
    return mappings.map((m) => m.skillName);
}
