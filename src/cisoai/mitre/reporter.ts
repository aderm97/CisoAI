/**
 * MITRE ATT&CK Reporter
 * 
 * Generates ATT&CK coverage matrices and compliance reports.
 */

import { prisma } from "../../core/db.js";
import { logger } from "../../lib/logger.js";

export interface CoverageMatrix {
    assetId: string;
    assetName: string;
    totalTechniques: number;
    testedTechniques: number;
    vulnerableTechniques: number;
    coveragePercentage: number;
    tacticBreakdown: Record<string, TacticCoverage>;
    techniques: TechniqueStatus[];
}

export interface TacticCoverage {
    tactic: string;
    total: number;
    tested: number;
    vulnerable: number;
    percentage: number;
}

export interface TechniqueStatus {
    techniqueId: string;
    name: string;
    tactics: string[];
    status: string;
    coverage: number;
    evidence?: string;
    finding?: {
        id: string;
        severity: string;
        title: string;
    };
}

/**
 * Generate ATT&CK coverage matrix for an asset
 */
export async function generateCoverageMatrix(assetId: string): Promise<CoverageMatrix> {
    logger.info({ assetId }, "Generating ATT&CK coverage matrix");

    const asset = await prisma.asset.findUnique({
        where: { id: assetId },
        include: {
            assetTTPs: {
                include: {
                    technique: true,
                },
            },
        },
    });

    if (!asset) {
        throw new Error(`Asset ${assetId} not found`);
    }

    const techniques: TechniqueStatus[] = asset.assetTTPs.map((att) => ({
        techniqueId: att.technique.id,
        name: att.technique.name,
        tactics: att.technique.tactics,
        status: att.status,
        coverage: att.coverage,
        evidence: att.evidence || undefined,
    }));

    const totalTechniques = techniques.length;
    const testedTechniques = techniques.filter((t) =>
        ["TESTED", "VULNERABLE"].includes(t.status)
    ).length;
    const vulnerableTechniques = techniques.filter((t) => t.status === "VULNERABLE").length;
    const coveragePercentage = totalTechniques > 0 ? (testedTechniques / totalTechniques) * 100 : 0;

    // Tactic breakdown
    const tacticBreakdown: Record<string, TacticCoverage> = {};
    for (const tech of techniques) {
        for (const tactic of tech.tactics) {
            if (!tacticBreakdown[tactic]) {
                tacticBreakdown[tactic] = {
                    tactic,
                    total: 0,
                    tested: 0,
                    vulnerable: 0,
                    percentage: 0,
                };
            }
            tacticBreakdown[tactic].total++;
            if (["TESTED", "VULNERABLE"].includes(tech.status)) {
                tacticBreakdown[tactic].tested++;
            }
            if (tech.status === "VULNERABLE") {
                tacticBreakdown[tactic].vulnerable++;
            }
        }
    }

    // Calculate percentages
    for (const tactic in tacticBreakdown) {
        const coverage = tacticBreakdown[tactic];
        coverage.percentage = coverage.total > 0 ? (coverage.tested / coverage.total) * 100 : 0;
    }

    return {
        assetId,
        assetName: asset.name,
        totalTechniques,
        testedTechniques,
        vulnerableTechniques,
        coveragePercentage,
        tacticBreakdown,
        techniques,
    };
}

/**
 * Generate executive summary for board reporting
 */
export async function generateExecutiveSummary(assetId: string): Promise<string> {
    const matrix = await generateCoverageMatrix(assetId);

    const topVulnerableTactics = Object.values(matrix.tacticBreakdown)
        .filter((t) => t.vulnerable > 0)
        .sort((a, b) => b.vulnerable - a.vulnerable)
        .slice(0, 3)
        .map((t) => `${t.tactic} (${t.vulnerable} vulnerabilities)`)
        .join(", ");

    return `
# ATT&CK Coverage Report: ${matrix.assetName}

## Executive Summary
This assessment achieved **${matrix.coveragePercentage.toFixed(1)}%** coverage of relevant MITRE ATT&CK techniques, testing **${matrix.testedTechniques} out of ${matrix.totalTechniques}** identified attack techniques.

### Key Findings
- **${matrix.vulnerableTechniques}** techniques were found to be vulnerable
- **${matrix.testedTechniques - matrix.vulnerableTechniques}** techniques were tested and found secure
- **${matrix.totalTechniques - matrix.testedTechniques}** techniques remain untested

${topVulnerableTactics ? `### Top Vulnerable Tactics\n${topVulnerableTactics}` : ""}

## Compliance Mapping
This assessment aligns with:
- NIST Cybersecurity Framework (CSF) 2.0
- ISO/IEC 27001:2022
- CIS Controls v8

## Recommendations
Based on the ATT&CK coverage, immediate attention should be given to techniques marked as VULNERABLE.
`.trim();
}



