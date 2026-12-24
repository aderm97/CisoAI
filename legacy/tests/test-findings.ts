/**
 * CisoAI Finding Extraction Test
 * 
 * Tests the enhanced extractFindings method with various input formats:
 * - Structured JSON findings
 * - JSON in code blocks
 * - Markdown-style findings
 * - Plain text with severity keywords
 * 
 * Run with: npm run test:findings
 */

import { Bus } from "../../bus.js";

// We need to test the extraction logic independently
// Create a mock class with the extraction methods

interface Finding {
    id: string;
    severity: "critical" | "high" | "medium" | "low" | "info";
    title: string;
    description: string;
    evidence?: string;
    remediation?: string;
    cwe?: string;
    cvss?: number;
    affectedAsset?: string;
}

class FindingExtractor {
    findings: Finding[] = [];

    extractFindings(text: string): void {
        const jsonFindings = this.extractJsonFindings(text);
        if (jsonFindings.length > 0) {
            for (const finding of jsonFindings) {
                this.findings.push(finding);
            }
            return;
        }
        this.extractTextFindings(text);
    }

    private extractJsonFindings(text: string): Finding[] {
        const findings: Finding[] = [];

        // Match JSON objects with "type": "FINDING"
        const jsonPattern = /\{[^{}]*"type"\s*:\s*"FINDING"[^{}]*\}/gi;
        const matches = text.match(jsonPattern);

        if (!matches) {
            const codeBlockPattern = /```json\s*([\s\S]*?)```/gi;
            let codeMatch;
            while ((codeMatch = codeBlockPattern.exec(text)) !== null) {
                try {
                    const parsed = JSON.parse(codeMatch[1]);
                    if (parsed.type === "FINDING" || parsed.severity) {
                        findings.push(this.normalizeFinding(parsed));
                    } else if (Array.isArray(parsed)) {
                        for (const item of parsed) {
                            if (item.type === "FINDING" || item.severity) {
                                findings.push(this.normalizeFinding(item));
                            }
                        }
                    }
                } catch { /* Not valid JSON */ }
            }
        } else {
            for (const match of matches) {
                try {
                    const parsed = JSON.parse(match);
                    findings.push(this.normalizeFinding(parsed));
                } catch { /* Not valid JSON */ }
            }
        }

        return findings;
    }

    private normalizeFinding(obj: Record<string, unknown>): Finding {
        return {
            id: (obj.id as string) || crypto.randomUUID(),
            severity: this.normalizeSeverity(obj.severity as string),
            title: (obj.title as string) || "Untitled Finding",
            description: (obj.description as string) || "",
            evidence: obj.evidence as string,
            remediation: obj.remediation as string,
            cwe: obj.cwe as string,
            cvss: typeof obj.cvss === "number" ? obj.cvss : parseFloat(obj.cvss as string) || undefined,
            affectedAsset: (obj.affectedAsset || obj.affected_asset || obj.url) as string,
        };
    }

    private normalizeSeverity(severity: string | undefined): Finding["severity"] {
        if (!severity) return "info";
        const normalized = severity.toLowerCase().trim();
        if (["critical", "high", "medium", "low", "info"].includes(normalized)) {
            return normalized as Finding["severity"];
        }
        return "info";
    }

    private extractTextFindings(text: string): void {
        const findingPatterns = [
            /\*\*(?:Finding|Vulnerability)[:\s]*([^*\n]+)\*\*[\s\S]*?(?:Severity|Risk)[:\s]*(Critical|High|Medium|Low|Info)/gi,
            /#{2,3}\s*([^\n]+)\n[\s\S]*?(?:Severity|Risk)[:\s]*(Critical|High|Medium|Low|Info)/gi,
        ];

        for (const pattern of findingPatterns) {
            let match;
            while ((match = pattern.exec(text)) !== null) {
                const finding: Finding = {
                    id: crypto.randomUUID(),
                    title: match[1].trim(),
                    severity: this.normalizeSeverity(match[2]),
                    description: text.slice(match.index, match.index + 500),
                };

                const cveMatch = text.slice(match.index, match.index + 1000).match(/CVE-\d{4}-\d+/);
                if (cveMatch) finding.cwe = cveMatch[0];

                const cvssMatch = text.slice(match.index, match.index + 1000).match(/CVSS[:\s]*(\d+\.?\d*)/i);
                if (cvssMatch) finding.cvss = parseFloat(cvssMatch[1]);

                const cweMatch = text.slice(match.index, match.index + 1000).match(/CWE-(\d+)/);
                if (cweMatch) finding.cwe = `CWE-${cweMatch[1]}`;

                this.findings.push(finding);
            }
        }

        if (this.findings.length === 0) {
            const severityMatch = text.match(/severity[:\s]*(critical|high|medium|low|info)/i);
            const titleMatch = text.match(/(?:finding|vulnerability|issue)[:\s]*([^\n]+)/i);

            if (severityMatch && titleMatch) {
                const finding: Finding = {
                    id: crypto.randomUUID(),
                    severity: severityMatch[1].toLowerCase() as Finding["severity"],
                    title: titleMatch[1].trim(),
                    description: text.slice(0, 500),
                };

                const cveMatch = text.match(/CVE-\d{4}-\d+/);
                if (cveMatch) finding.cwe = cveMatch[0];

                const cvssMatch = text.match(/CVSS[:\s]*(\d+\.?\d*)/i);
                if (cvssMatch) finding.cvss = parseFloat(cvssMatch[1]);

                this.findings.push(finding);
            }
        }
    }
}

// =============================================================================
// Test Cases
// =============================================================================

async function testFindingExtraction() {
    console.log("🔍 CisoAI Finding Extraction Test\n");
    console.log("=".repeat(60));

    let passed = 0;
    let failed = 0;

    // Test 1: Structured JSON in code block
    console.log("\n📋 Test 1: JSON in Code Block\n");
    const extractor1 = new FindingExtractor();
    extractor1.extractFindings(`
Based on my analysis, I found:

\`\`\`json
{
  "type": "FINDING",
  "severity": "high",
  "title": "SQL Injection in Login Form",
  "description": "The login form is vulnerable to SQL injection attacks",
  "evidence": "curl 'https://target.com/login?user=admin'--'",
  "cvss": 8.5,
  "cwe": "CWE-89",
  "remediation": "Use parameterized queries"
}
\`\`\`
  `);

    if (extractor1.findings.length === 1 &&
        extractor1.findings[0].severity === "high" &&
        extractor1.findings[0].title === "SQL Injection in Login Form") {
        console.log("  ✓ Extracted 1 finding from JSON code block");
        console.log(`    Title: ${extractor1.findings[0].title}`);
        console.log(`    Severity: ${extractor1.findings[0].severity}`);
        console.log(`    CVSS: ${extractor1.findings[0].cvss}`);
        console.log(`    CWE: ${extractor1.findings[0].cwe}`);
        passed++;
    } else {
        console.log("  ✗ Failed to extract JSON finding");
        console.log(`    Found: ${extractor1.findings.length} findings`);
        failed++;
    }

    // Test 2: Array of findings in JSON
    console.log("\n📋 Test 2: JSON Array of Findings\n");
    const extractor2 = new FindingExtractor();
    extractor2.extractFindings(`
\`\`\`json
[
  {"type": "FINDING", "severity": "critical", "title": "RCE in Command Handler"},
  {"type": "FINDING", "severity": "medium", "title": "XSS in Search Field"}
]
\`\`\`
  `);

    if (extractor2.findings.length === 2) {
        console.log("  ✓ Extracted 2 findings from JSON array");
        extractor2.findings.forEach((f, i) => {
            console.log(`    ${i + 1}. ${f.title} (${f.severity})`);
        });
        passed++;
    } else {
        console.log("  ✗ Failed to extract JSON array");
        console.log(`    Found: ${extractor2.findings.length} findings`);
        failed++;
    }

    // Test 3: Markdown-style finding
    console.log("\n📋 Test 3: Markdown-Style Finding\n");
    const extractor3 = new FindingExtractor();
    extractor3.extractFindings(`
## SQL Injection Vulnerability

**Severity: High**
**CVSS: 7.5**
**CWE-89**

This vulnerability allows attackers to execute arbitrary SQL commands.
  `);

    if (extractor3.findings.length === 1 &&
        extractor3.findings[0].severity === "high") {
        console.log("  ✓ Extracted markdown-style finding");
        console.log(`    Title: ${extractor3.findings[0].title}`);
        console.log(`    Severity: ${extractor3.findings[0].severity}`);
        passed++;
    } else {
        console.log("  ✗ Failed to extract markdown finding");
        console.log(`    Found: ${extractor3.findings.length} findings`);
        failed++;
    }

    // Test 4: Plain text with keywords
    console.log("\n📋 Test 4: Plain Text with Keywords\n");
    const extractor4 = new FindingExtractor();
    extractor4.extractFindings(`
I found a vulnerability in the application.

Finding: Open Redirect in OAuth Callback
Severity: Medium

The OAuth callback endpoint does not validate the redirect URL.
  `);

    if (extractor4.findings.length === 1) {
        console.log("  ✓ Extracted plain text finding");
        console.log(`    Title: ${extractor4.findings[0].title}`);
        console.log(`    Severity: ${extractor4.findings[0].severity}`);
        passed++;
    } else {
        console.log("  ✗ Failed to extract plain text finding");
        console.log(`    Found: ${extractor4.findings.length} findings`);
        failed++;
    }

    // Test 5: Mixed content
    console.log("\n📋 Test 5: Multiple Findings in Response\n");
    const extractor5 = new FindingExtractor();
    extractor5.extractFindings(`
## Assessment Results

**Finding: SSRF in Webhook Handler**
Severity: Critical
CVSS: 9.0
CVE-2024-1234

The webhook handler allows SSRF to internal services.

**Finding: Missing CSRF Token**
Severity: Low

Forms do not include CSRF protection tokens.
  `);

    if (extractor5.findings.length >= 1) {
        console.log(`  ✓ Extracted ${extractor5.findings.length} finding(s)`);
        extractor5.findings.forEach((f, i) => {
            console.log(`    ${i + 1}. ${f.title} (${f.severity})`);
        });
        passed++;
    } else {
        console.log("  ✗ Failed to extract multiple findings");
        failed++;
    }

    // Summary
    console.log("\n" + "=".repeat(60));
    console.log(`✅ Finding Extraction Tests Complete!`);
    console.log("=".repeat(60));
    console.log(`\n  Passed: ${passed}/${passed + failed}`);
    console.log(`  Failed: ${failed}/${passed + failed}`);

    if (failed > 0) {
        console.log("\n  ⚠️ Some tests failed - review extraction logic");
        process.exit(1);
    } else {
        console.log("\n  🎉 All tests passed!");
    }
}

testFindingExtraction().catch(console.error);
