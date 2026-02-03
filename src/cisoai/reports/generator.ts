/**
 * CisoAI Report Generators
 *
 * Provides PDF and DOCX report generation from assessment data.
 * Uses:
 * - Puppeteer for PDF (HTML to PDF conversion)
 * - docx library for DOCX generation
 */

import * as fs from "fs/promises";
import * as path from "path";

// =============================================================================
// Types
// =============================================================================

export interface ReportConfig {
    title?: string;
    companyLogoUrl?: string;
    executiveSummary?: string;
    includeFullLogs?: boolean;
    watermark?: string;
}

export interface AssessmentData {
    id: string;
    name: string;
    target: string;
    type: string;
    status: string;
    createdAt: Date;
    organization: {
        name: string;
    };
    findings: FindingData[];
}

export interface FindingData {
    id: string;
    title: string;
    severity: string;
    description: string;
    remediation?: string;
    evidence?: string;
    asset: string;
    category?: string;
    cwe?: string;
    cvss?: number;
}

export interface ReportStats {
    total: number;
    critical: number;
    high: number;
    medium: number;
    low: number;
    info: number;
    riskScore: number;
}

// =============================================================================
// Report Generation
// =============================================================================

export class ReportGenerator {
    private config: ReportConfig;
    private assessment: AssessmentData;
    private stats: ReportStats;

    constructor(assessment: AssessmentData, config: ReportConfig = {}) {
        this.assessment = assessment;
        this.config = config;
        this.stats = this.calculateStats();
    }

    private calculateStats(): ReportStats {
        const findings = this.assessment.findings;
        const stats = {
            total: findings.length,
            critical: findings.filter((f) => f.severity === "CRITICAL").length,
            high: findings.filter((f) => f.severity === "HIGH").length,
            medium: findings.filter((f) => f.severity === "MEDIUM").length,
            low: findings.filter((f) => f.severity === "LOW").length,
            info: findings.filter((f) => f.severity === "INFO").length,
            riskScore: 0,
        };

        // Calculate risk score
        const weights = { critical: 10, high: 5, medium: 2, low: 1, info: 0 };
        const totalPoints =
            stats.critical * weights.critical +
            stats.high * weights.high +
            stats.medium * weights.medium +
            stats.low * weights.low;
        stats.riskScore = Math.min(100, Math.round((totalPoints / 25) * 100));

        return stats;
    }

    // =========================================================================
    // PDF Generation (uses HTML + Puppeteer)
    // =========================================================================

    /**
     * Generate PDF report
     * Requires puppeteer to be installed: npm install puppeteer
     */
    async generatePDF(): Promise<Buffer> {
        // Generate HTML first
        const html = this.generateHTML();

        // Try to use puppeteer for PDF generation
        try {
            // @ts-ignore
            const puppeteer = await import("puppeteer");
            const browser = await puppeteer.default.launch({
                headless: true,
                args: ["--no-sandbox", "--disable-setuid-sandbox"],
            });

            const page = await browser.newPage();
            await page.setContent(html, { waitUntil: "networkidle0" });

            const pdfBuffer = await page.pdf({
                format: "A4",
                printBackground: true,
                margin: {
                    top: "20mm",
                    bottom: "20mm",
                    left: "15mm",
                    right: "15mm",
                },
            });

            await browser.close();
            return Buffer.from(pdfBuffer);
        } catch (err) {
            console.warn("[ReportGenerator] Puppeteer not available, falling back to HTML");
            throw new Error(
                "PDF generation requires puppeteer. Install with: npm install puppeteer"
            );
        }
    }

    // =========================================================================
    // DOCX Generation
    // =========================================================================

    /**
     * Generate DOCX report
     * Requires docx to be installed: npm install docx
     */
    async generateDOCX(): Promise<Buffer> {
        try {
            // @ts-ignore
            const docx = await import("docx");
            const {
                Document,
                Paragraph,
                TextRun,
                Table,
                TableRow,
                TableCell,
                HeadingLevel,
                WidthType,
                AlignmentType,
            } = docx;

            // Create document sections
            const children: any[] = [];

            // Title
            children.push(
                new Paragraph({
                    text: this.config.title || "Security Assessment Report",
                    heading: HeadingLevel.TITLE,
                    alignment: AlignmentType.CENTER,
                })
            );

            // Assessment Info
            children.push(
                new Paragraph({
                    children: [
                        new TextRun({ text: "Assessment Name: ", bold: true }),
                        new TextRun(this.assessment.name),
                    ],
                })
            );
            children.push(
                new Paragraph({
                    children: [
                        new TextRun({ text: "Target: ", bold: true }),
                        new TextRun(this.assessment.target),
                    ],
                })
            );
            children.push(
                new Paragraph({
                    children: [
                        new TextRun({ text: "Organization: ", bold: true }),
                        new TextRun(this.assessment.organization.name),
                    ],
                })
            );
            children.push(
                new Paragraph({
                    children: [
                        new TextRun({ text: "Date: ", bold: true }),
                        new TextRun(new Date(this.assessment.createdAt).toLocaleDateString()),
                    ],
                })
            );
            children.push(new Paragraph({ text: "" }));

            // Executive Summary
            children.push(
                new Paragraph({
                    text: "Executive Summary",
                    heading: HeadingLevel.HEADING_1,
                })
            );

            if (this.config.executiveSummary) {
                children.push(
                    new Paragraph({ text: this.config.executiveSummary })
                );
            } else {
                children.push(
                    new Paragraph({
                        text: `This security assessment identified ${this.stats.total} findings across the target systems. The overall risk score is ${this.stats.riskScore}%.`,
                    })
                );
            }

            // Summary Table
            children.push(new Paragraph({ text: "" }));
            children.push(
                new Paragraph({
                    text: "Findings Summary",
                    heading: HeadingLevel.HEADING_2,
                })
            );

            const summaryTable = new Table({
                width: { size: 100, type: WidthType.PERCENTAGE },
                rows: [
                    new TableRow({
                        children: [
                            new TableCell({
                                children: [new Paragraph({ text: "Severity", alignment: AlignmentType.CENTER })],
                            }),
                            new TableCell({
                                children: [new Paragraph({ text: "Count", alignment: AlignmentType.CENTER })],
                            }),
                        ],
                    }),
                    ...this.createSummaryRows(TableRow, TableCell, Paragraph),
                ],
            });
            children.push(summaryTable);

            // Detailed Findings
            children.push(new Paragraph({ text: "" }));
            children.push(
                new Paragraph({
                    text: "Detailed Findings",
                    heading: HeadingLevel.HEADING_1,
                })
            );

            for (const finding of this.assessment.findings) {
                children.push(
                    new Paragraph({
                        text: `${finding.title}`,
                        heading: HeadingLevel.HEADING_2,
                    })
                );
                children.push(
                    new Paragraph({
                        children: [
                            new TextRun({ text: "Severity: ", bold: true }),
                            new TextRun({ text: finding.severity, color: this.getSeverityColor(finding.severity) }),
                        ],
                    })
                );
                children.push(
                    new Paragraph({
                        children: [
                            new TextRun({ text: "Asset: ", bold: true }),
                            new TextRun(finding.asset),
                        ],
                    })
                );
                if (finding.cvss) {
                    children.push(
                        new Paragraph({
                            children: [
                                new TextRun({ text: "CVSS: ", bold: true }),
                                new TextRun(finding.cvss.toString()),
                            ],
                        })
                    );
                }
                children.push(new Paragraph({ text: "" }));
                children.push(
                    new Paragraph({
                        children: [new TextRun({ text: "Description:", bold: true })],
                    })
                );
                children.push(new Paragraph({ text: finding.description }));

                if (finding.remediation) {
                    children.push(new Paragraph({ text: "" }));
                    children.push(
                        new Paragraph({
                            children: [new TextRun({ text: "Remediation:", bold: true })],
                        })
                    );
                    children.push(new Paragraph({ text: finding.remediation }));
                }

                children.push(new Paragraph({ text: "" }));
            }

            // Create Document
            const doc = new Document({
                sections: [{ children }],
            });

            // Generate buffer
            const buffer = await docx.Packer.toBuffer(doc);
            return buffer;
        } catch (err) {
            console.error("[ReportGenerator] DOCX generation error:", err);
            throw new Error(
                "DOCX generation requires docx library. Install with: npm install docx"
            );
        }
    }

    private createSummaryRows(TableRow: any, TableCell: any, Paragraph: any): any[] {
        const rows = [
            { label: "Critical", count: this.stats.critical, color: "FF0000" },
            { label: "High", count: this.stats.high, color: "FF9900" },
            { label: "Medium", count: this.stats.medium, color: "FFCC00" },
            { label: "Low", count: this.stats.low, color: "00FF00" },
            { label: "Info", count: this.stats.info, color: "0099FF" },
            { label: "Total", count: this.stats.total, color: "000000" },
        ];

        return rows.map((row) => new TableRow({
            children: [
                new TableCell({
                    children: [new Paragraph({ text: row.label })],
                }),
                new TableCell({
                    children: [new Paragraph({ text: row.count.toString() })],
                }),
            ],
        }));
    }

    private getSeverityColor(severity: string): string {
        const colors: Record<string, string> = {
            CRITICAL: "FF0000",
            HIGH: "FF9900",
            MEDIUM: "FFCC00",
            LOW: "00FF00",
            INFO: "0099FF",
        };
        return colors[severity] || "000000";
    }

    // =========================================================================
    // HTML Generation
    // =========================================================================

    generateHTML(): string {
        const title = this.config.title || "Security Assessment Report";
        const logo = this.config.companyLogoUrl
            ? `<img src="${this.config.companyLogoUrl}" alt="Logo" style="max-height: 60px; margin-bottom: 20px;">`
            : `<div class="logo">CisoAI</div>`;

        return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${title}</title>
    <style>
        :root {
            --bg: #0a0a0c;
            --card-bg: rgba(22, 22, 26, 0.9);
            --accent: #00f2ff;
            --critical: #ff3e3e;
            --high: #ff9d00;
            --medium: #ffea00;
            --low: #00ff9d;
            --info: #00b4d8;
            --text: #e1e1e6;
            --text-dim: #a1a1aa;
            --border: rgba(255, 255, 255, 0.1);
        }
        
        * {
            box-sizing: border-box;
            margin: 0;
            padding: 0;
        }
        
        body {
            background: var(--bg);
            color: var(--text);
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            line-height: 1.6;
            padding: 40px;
        }
        
        .container {
            max-width: 900px;
            margin: 0 auto;
        }
        
        header {
            display: flex;
            justify-content: space-between;
            align-items: flex-start;
            border-bottom: 2px solid var(--accent);
            padding-bottom: 24px;
            margin-bottom: 40px;
        }
        
        .logo {
            font-size: 2rem;
            font-weight: 800;
            color: var(--accent);
            letter-spacing: 2px;
        }
        
        .meta {
            text-align: right;
            color: var(--text-dim);
            font-size: 0.9rem;
        }
        
        h1, h2, h3 { margin-bottom: 16px; }
        h1 { font-size: 1.75rem; }
        h2 { font-size: 1.25rem; color: var(--accent); }
        
        .executive-summary {
            background: rgba(255, 255, 255, 0.03);
            border: 1px solid var(--border);
            padding: 30px;
            border-radius: 12px;
            margin-bottom: 40px;
            white-space: pre-wrap;
        }

        .summary-grid {
            display: grid;
            grid-template-columns: repeat(5, 1fr);
            gap: 16px;
            margin-bottom: 40px;
        }
        
        .stat-card {
            background: var(--card-bg);
            border: 1px solid var(--border);
            padding: 20px;
            border-radius: 8px;
            text-align: center;
        }
        
        .stat-value {
            font-size: 2rem;
            font-weight: 700;
        }
        
        .stat-label {
            font-size: 0.75rem;
            text-transform: uppercase;
            color: var(--text-dim);
        }
        
        .risk-banner {
            background: linear-gradient(135deg, rgba(0, 242, 255, 0.15), rgba(0, 0, 0, 0));
            border: 1px solid var(--accent);
            padding: 24px;
            border-radius: 12px;
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-bottom: 40px;
        }
        
        .risk-score {
            font-size: 3rem;
            font-weight: 800;
            color: var(--accent);
        }
        
        .finding {
            background: var(--card-bg);
            border: 1px solid var(--border);
            border-left: 4px solid var(--border);
            padding: 24px;
            border-radius: 8px;
            margin-bottom: 20px;
        }
        
        .finding.CRITICAL { border-left-color: var(--critical); }
        .finding.HIGH { border-left-color: var(--high); }
        .finding.MEDIUM { border-left-color: var(--medium); }
        .finding.LOW { border-left-color: var(--low); }
        .finding.INFO { border-left-color: var(--info); }
        
        .finding-header {
            display: flex;
            justify-content: space-between;
            margin-bottom: 12px;
        }
        
        .finding-title {
            font-size: 1.1rem;
            font-weight: 600;
        }
        
        .severity-badge {
            padding: 4px 12px;
            border-radius: 4px;
            font-size: 0.7rem;
            font-weight: 700;
            text-transform: uppercase;
            color: #000;
        }
        
        .severity-badge.CRITICAL { background: var(--critical); }
        .severity-badge.HIGH { background: var(--high); }
        .severity-badge.MEDIUM { background: var(--medium); }
        .severity-badge.LOW { background: var(--low); }
        .severity-badge.INFO { background: var(--info); }
        
        .remediation {
            background: rgba(0, 242, 255, 0.05);
            border: 1px solid rgba(0, 242, 255, 0.2);
            padding: 16px;
            border-radius: 6px;
            margin-top: 16px;
        }
        
        .remediation-label {
            color: var(--accent);
            font-size: 0.75rem;
            font-weight: 700;
            text-transform: uppercase;
            margin-bottom: 8px;
        }
        
        pre {
            background: #000;
            padding: 12px;
            border-radius: 4px;
            overflow-x: auto;
            font-size: 0.85rem;
            margin-top: 12px;
            border: 1px solid var(--border);
        }
        
        footer {
            text-align: center;
            padding: 40px;
            color: var(--text-dim);
            font-size: 0.8rem;
            border-top: 1px solid var(--border);
            margin-top: 40px;
        }
        
        @media print {
            body { background: white; color: black; }
            .finding { break-inside: avoid; }
            pre { background: #f5f5f5; color: black; }
        }
    </style>
</head>
<body>
    <div class="container">
        <header>
            <div>
                ${logo}
                <div style="color: var(--text-dim); font-weight: bold; margin-top: 4px;">${title}</div>
            </div>
            <div class="meta">
                <div>Target ID: ${this.assessment.id}</div>
                <div>Target Asset: ${this.assessment.target}</div>
                <div>Organization: ${this.assessment.organization.name}</div>
                <div>Date: ${new Date(this.assessment.createdAt).toLocaleDateString()}</div>
            </div>
        </header>
        
        ${this.config.executiveSummary ? `
            <h2>Executive Summary</h2>
            <div class="executive-summary">${this.config.executiveSummary}</div>
        ` : ""}

        <div class="risk-banner">
            <div>
                <h2>Security Risk Score</h2>
                <p style="color: var(--text-dim)">Based on total analysis of ${this.stats.total} identified findings</p>
            </div>
            <div class="risk-score">${this.stats.riskScore}%</div>
        </div>
        
        <div class="summary-grid">
            <div class="stat-card">
                <div class="stat-value" style="color: var(--critical)">${this.stats.critical}</div>
                <div class="stat-label">Critical</div>
            </div>
            <div class="stat-card">
                <div class="stat-value" style="color: var(--high)">${this.stats.high}</div>
                <div class="stat-label">High</div>
            </div>
            <div class="stat-card">
                <div class="stat-value" style="color: var(--medium)">${this.stats.medium}</div>
                <div class="stat-label">Medium</div>
            </div>
            <div class="stat-card">
                <div class="stat-value" style="color: var(--low)">${this.stats.low}</div>
                <div class="stat-label">Low</div>
            </div>
            <div class="stat-card">
                <div class="stat-value" style="color: var(--accent)">${this.stats.total}</div>
                <div class="stat-label">Total</div>
            </div>
        </div>
        
        <h1>Detailed Findings</h1>
        
        <div class="findings-list">
            ${this.assessment.findings.length === 0 ? '<p>No findings identified during this assessment.</p>' : ''}
            ${this.assessment.findings.map((f, index) => `
                <div class="finding ${f.severity}">
                    <div class="finding-header">
                        <div class="finding-title">${index + 1}. ${f.title}</div>
                        <span class="severity-badge ${f.severity}">${f.severity}</span>
                    </div>
                    <p style="margin-bottom: 12px; color: var(--text-dim); font-size: 0.9rem;">Asset: ${f.asset || this.assessment.target}</p>
                    <p>${f.description}</p>
                    ${f.remediation ? `
                        <div class="remediation">
                            <div class="remediation-label">Recommended Remediation</div>
                            <p>${f.remediation}</p>
                        </div>
                    ` : ""}
                    ${f.evidence ? `<pre>${f.evidence}</pre>` : ""}
                </div>
            `).join("")}
        </div>
    </div>
    
    <footer>
        Generated by CisoAI Security Assessment Engine | ${new Date().toISOString()} | All Rights Reserved.
    </footer>
</body>
</html>`;
    }

    // =========================================================================
    // Save to File
    // =========================================================================

    async saveToFile(
        format: "pdf" | "docx" | "html",
        outputDir?: string
    ): Promise<string> {
        const dir = outputDir || path.join(process.cwd(), "reports");
        await fs.mkdir(dir, { recursive: true });

        const timestamp = new Date().toISOString().split("T")[0];
        const filename = `report-${this.assessment.id}-${timestamp}.${format}`;
        const filepath = path.join(dir, filename);

        let content: Buffer | string;

        switch (format) {
            case "pdf":
                content = await this.generatePDF();
                break;
            case "docx":
                content = await this.generateDOCX();
                break;
            case "html":
                content = this.generateHTML();
                break;
        }

        await fs.writeFile(filepath, content);
        console.log(`[ReportGenerator] Saved: ${filepath}`);
        return filepath;
    }
}

// =============================================================================
// Factory Function
// =============================================================================

export function createReportGenerator(
    assessment: AssessmentData,
    config?: ReportConfig
): ReportGenerator {
    return new ReportGenerator(assessment, config);
}

// =============================================================================
// Quick Export Functions
// =============================================================================

export async function generatePDFReport(
    assessment: AssessmentData,
    config?: ReportConfig
): Promise<Buffer> {
    const generator = new ReportGenerator(assessment, config);
    return generator.generatePDF();
}

export async function generateDOCXReport(
    assessment: AssessmentData,
    config?: ReportConfig
): Promise<Buffer> {
    const generator = new ReportGenerator(assessment, config);
    return generator.generateDOCX();
}

export async function generateHTMLReport(
    assessment: AssessmentData,
    config?: ReportConfig
): Promise<string> {
    const generator = new ReportGenerator(assessment, config);
    return generator.generateHTML();
}



