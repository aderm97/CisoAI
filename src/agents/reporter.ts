/**
 * CisoAI Executive Reporting Engine
 * 
 * Generates high-fidelity HTML reports from Assessment data.
 * Designed for CISO-level executive summaries.
 */

import { prisma } from "../core/db.js";
import { logger } from "../lib/logger.js";

export namespace Reporter {

    /**
     * Generate HTML report for a specific assessment
     */
    export async function generateHtmlReport(assessmentId: string): Promise<string> {
        const assessment = await prisma.assessment.findUnique({
            where: { id: assessmentId },
            include: {
                organization: true,
                findings: {
                    include: { attachments: true }
                }
            }
        });

        if (!assessment) {
            throw new Error("Assessment not found");
        }

        const stats = {
            total: assessment.findings.length,
            critical: assessment.findings.filter((f: any) => f.severity === "CRITICAL").length,
            high: assessment.findings.filter((f: any) => f.severity === "HIGH").length,
            medium: assessment.findings.filter((f: any) => f.severity === "MEDIUM").length,
            low: assessment.findings.filter((f: any) => f.severity === "LOW").length,
        };

        const riskScore = calculateRiskScore(stats);

        return `
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta http-equiv="Content-Security-Policy" content="default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: https:;">
    <title>Executive Security Report - ${assessment.name}</title>
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&family=JetBrains+Mono&display=swap" rel="stylesheet">
    <style>
        :root {
            --bg: #0a0a0c;
            --card-bg: rgba(22, 22, 26, 0.8);
            --accent: #00f2ff;
            --critical: #ff3e3e;
            --high: #ff9d00;
            --medium: #ffea00;
            --low: #00ff9d;
            --text: #e1e1e6;
            --text-dim: #a1a1aa;
            --border: rgba(255, 255, 255, 0.1);
        }

        body {
            background: var(--bg);
            color: var(--text);
            font-family: 'Inter', sans-serif;
            margin: 0;
            padding: 0;
            line-height: 1.6;
        }

        .container {
            max-width: 1000px;
            margin: 0 auto;
            padding: 40px 20px;
        }

        header {
            border-bottom: 1px solid var(--border);
            padding-bottom: 40px;
            margin-bottom: 40px;
            display: flex;
            justify-content: space-between;
            align-items: flex-end;
        }

        .header-left h1 {
            color: var(--accent);
            font-size: 2.5rem;
            margin: 0;
            text-transform: uppercase;
            letter-spacing: 2px;
        }

        .header-right {
            text-align: right;
            color: var(--text-dim);
            font-size: 0.9rem;
        }

        .summary-grid {
            display: grid;
            grid-template-columns: repeat(4, 1fr);
            gap: 20px;
            margin-bottom: 40px;
        }

        .stat-card {
            background: var(--card-bg);
            border: 1px solid var(--border);
            padding: 24px;
            border-radius: 12px;
            text-align: center;
        }

        .stat-value {
            font-size: 2rem;
            font-weight: 700;
            margin-bottom: 4px;
        }

        .stat-label {
            font-size: 0.75rem;
            text-transform: uppercase;
            letter-spacing: 1px;
            color: var(--text-dim);
        }

        .risk-section {
            background: linear-gradient(135deg, rgba(0, 242, 255, 0.1), rgba(0, 0, 0, 0));
            border: 1px solid var(--accent);
            padding: 32px;
            border-radius: 16px;
            margin-bottom: 60px;
            display: flex;
            justify-content: space-between;
            align-items: center;
        }

        .risk-info h2 {
            margin: 0 0 8px 0;
            font-size: 1.5rem;
        }

        .risk-score {
            font-size: 4rem;
            font-weight: 800;
            color: var(--accent);
            text-shadow: 0 0 20px rgba(0, 242, 255, 0.4);
        }

        .finding-card {
            background: var(--card-bg);
            border: 1px solid var(--border);
            border-left: 4px solid var(--border);
            padding: 32px;
            border-radius: 8px;
            margin-bottom: 24px;
        }

        .finding-card.CRITICAL { border-left-color: var(--critical); }
        .finding-card.HIGH { border-left-color: var(--high); }
        .finding-card.MEDIUM { border-left-color: var(--medium); }
        .finding-card.LOW { border-left-color: var(--low); }

        .finding-header {
            display: flex;
            justify-content: space-between;
            align-items: flex-start;
            margin-bottom: 16px;
        }

        .finding-title {
            font-size: 1.25rem;
            font-weight: 700;
            margin: 0;
        }

        .severity-badge {
            padding: 4px 12px;
            border-radius: 4px;
            font-size: 0.7rem;
            font-weight: 700;
            text-transform: uppercase;
        }

        .remediation-box {
            background: rgba(0, 242, 255, 0.05);
            border: 1px solid rgba(0, 242, 255, 0.2);
            padding: 20px;
            border-radius: 8px;
            margin-top: 20px;
        }

        .remediation-title {
            color: var(--accent);
            font-size: 0.8rem;
            font-weight: 700;
            text-transform: uppercase;
            margin-bottom: 8px;
        }

        pre {
            font-family: 'JetBrains Mono', monospace;
            background: #000;
            padding: 16px;
            border-radius: 4px;
            overflow-x: auto;
            font-size: 0.85rem;
        }

        .attachments {
            display: flex;
            gap: 12px;
            margin-top: 16px;
        }

        .attachment-link {
            font-size: 0.8rem;
            color: var(--accent);
            text-decoration: none;
            border: 1px solid var(--accent);
            padding: 4px 10px;
            border-radius: 4px;
        }

        footer {
            text-align: center;
            padding: 40px;
            color: var(--text-dim);
            font-size: 0.8rem;
            border-top: 1px solid var(--border);
        }
    </style>
</head>
<body>
    <div class="container">
        <header>
            <div class="header-left">
                <h1>CisoAI</h1>
                <div>Security Assessment Report</div>
            </div>
            <div class="header-right">
                <div>Assessment ID: ${assessment.id}</div>
                <div>Generated: ${new Date().toLocaleDateString()}</div>
                <div>Organization: ${assessment.organization.name}</div>
            </div>
        </header>

        <section class="risk-section">
            <div class="risk-info">
                <h2>Global Security Posture</h2>
                <p>Calculated risk index based on infrastructure depth and finding criticalities.</p>
            </div>
            <div class="risk-score">${riskScore}%</div>
        </section>

        <div class="summary-grid">
            <div class="stat-card">
                <div class="stat-value" style="color: var(--critical)">${stats.critical}</div>
                <div class="stat-label">Critical</div>
            </div>
            <div class="stat-card">
                <div class="stat-value" style="color: var(--high)">${stats.high}</div>
                <div class="stat-label">High</div>
            </div>
            <div class="stat-card">
                <div class="stat-value" style="color: var(--medium)">${stats.medium}</div>
                <div class="stat-label">Medium</div>
            </div>
            <div class="stat-card">
                <div class="stat-value" style="color: var(--accent)">${stats.total}</div>
                <div class="stat-label">Total Findings</div>
            </div>
        </div>

        <section>
            <h2 style="margin-bottom: 30px;">Detailed Findings</h2>
            ${assessment.findings.map((f: any) => `
                <div class="finding-card ${f.severity}">
                    <div class="finding-header">
                        <h3 class="finding-title">${f.title}</h3>
                        <span class="severity-badge" style="background: var(--${f.severity.toLowerCase()}); color: #000">
                            ${f.severity}
                        </span>
                    </div>
                    <p>${f.description}</p>
                    
                    ${f.remediation ? `
                        <div class="remediation-box">
                            <div class="remediation-title">Proposed Remediation</div>
                            <p>${f.remediation}</p>
                        </div>
                    ` : ""}

                    ${f.attachments.length > 0 ? `
                        <div class="attachments">
                            ${f.attachments.map((a: any) => `
                                <a href="${a.url}" class="attachment-link">${a.type}: Evidence</a>
                            `).join("")}
                        </div>
                    ` : ""}
                </div>
            `).join("")}
        </section>
    </div>

    <footer>
        &copy; ${new Date().getFullYear()} TYGR Security Operations. Confidential - Internal Use Only.
    </footer>
</body>
</html>
        `;
    }

    function calculateRiskScore(stats: { critical: number; high: number; medium: number; low: number }): number {
        const weights = { critical: 10, high: 5, medium: 2, low: 1 };
        const totalPoints = (stats.critical * weights.critical) +
            (stats.high * weights.high) +
            (stats.medium * weights.medium) +
            (stats.low * weights.low);

        // Dynamic normalization (cap at 100)
        const score = Math.min(100, Math.round((totalPoints / 25) * 100));
        return score;
    }

    /**
     * Generate Markdown report for assessment
     */
    export async function generateMarkdownReport(assessmentId: string): Promise<string> {
        const assessment = await prisma.assessment.findUnique({
            where: { id: assessmentId },
            include: {
                organization: true,
                findings: {
                    include: { attachments: true }
                }
            }
        });

        if (!assessment) {
            throw new Error("Assessment not found");
        }

        const stats = {
            total: assessment.findings.length,
            critical: assessment.findings.filter((f: any) => f.severity === "CRITICAL").length,
            high: assessment.findings.filter((f: any) => f.severity === "HIGH").length,
            medium: assessment.findings.filter((f: any) => f.severity === "MEDIUM").length,
            low: assessment.findings.filter((f: any) => f.severity === "LOW").length,
        };

        const riskScore = calculateRiskScore(stats);

        return `# Security Assessment Report
## ${assessment.name}

**Organization:** ${assessment.organization.name}  
**Assessment ID:** ${assessment.id}  
**Assessment Date:** ${new Date(assessment.createdAt).toLocaleDateString()}  
**Status:** ${assessment.status}

---

## Executive Summary

| Severity | Count |
|----------|-------|
| 🔴 Critical | ${stats.critical} |
| 🟠 High | ${stats.high} |
| 🟡 Medium | ${stats.medium} |
| 🟢 Low | ${stats.low} |
| **Total** | **${stats.total}** |

**Overall Risk Score:** ${riskScore}%

---

## Detailed Findings

${assessment.findings.map((f: any, i: number) => `
### ${i + 1}. ${f.title}

| Attribute | Value |
|-----------|-------|
| **Severity** | ${f.severity} |
| **CWE** | ${f.cwe || 'N/A'} |
| **CVSS** | ${f.cvss || 'N/A'} |
| **Affected Asset** | ${f.affectedAsset || 'N/A'} |

#### Description
${f.description}

${f.evidence ? `#### Evidence
\`\`\`
${f.evidence}
\`\`\`` : ''}

${f.remediation ? `#### Recommended Remediation
${f.remediation}` : ''}

${f.attachments?.length > 0 ? `#### Attachments
${f.attachments.map((a: any) => `- [${a.type}](${a.url})`).join('\n')}` : ''}

---
`).join('\n')}

## Report Generated By
**CisoAI Security Assessment Engine**  
Generated: ${new Date().toISOString()}
`;
    }

    /**
     * Save report to file system
     */
    export async function saveReport(
        assessmentId: string,
        format: "html" | "markdown" = "markdown"
    ): Promise<string> {
        const fs = await import('fs/promises');
        const path = await import('path');

        const content = format === "html"
            ? await generateHtmlReport(assessmentId)
            : await generateMarkdownReport(assessmentId);

        const ext = format === "html" ? ".html" : ".md";
        const filename = `assessment-report-${assessmentId}${ext}`;
        const reportsDir = path.join(process.cwd(), "reports");

        await fs.mkdir(reportsDir, { recursive: true });
        const filepath = path.join(reportsDir, filename);
        await fs.writeFile(filepath, content, 'utf-8');

        logger.info({ filepath }, "Report saved");
        return filepath;
    }
}




