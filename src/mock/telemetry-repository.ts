/**
 * Mock Telemetry Repository
 * 
 * JSON-based mock telemetry data for demo mode.
 * Provides pre-defined logs and findings for each assessment type.
 */

import type { AssessmentType } from "../agents/skills.js";
import type { MockTelemetryData, MockLogEntry, MockFinding, MockTelemetryConfig } from "./types.js";

// =============================================================================
// Sample Mock Data Templates
// =============================================================================

const RECON_LOGS: MockLogEntry[] = [
    { timestamp: "", level: "info", phase: "reconnaissance", message: "🔍 Starting reconnaissance phase..." },
    { timestamp: "", level: "info", phase: "reconnaissance", tool: "nmap", message: "Running port scan on target..." },
    { timestamp: "", level: "info", phase: "reconnaissance", tool: "nmap", message: "Discovered 12 open ports" },
    { timestamp: "", level: "info", phase: "reconnaissance", tool: "httpx", message: "HTTP probing complete - 8 web services identified" },
    { timestamp: "", level: "info", phase: "reconnaissance", tool: "subfinder", message: "Found 15 subdomains" },
    { timestamp: "", level: "debug", phase: "reconnaissance", message: "DNS enumeration complete" },
    { timestamp: "", level: "info", phase: "reconnaissance", message: "✅ Reconnaissance phase complete" },
];

const VULN_SCAN_LOGS: MockLogEntry[] = [
    { timestamp: "", level: "info", phase: "vulnerability-scan", message: "🔬 Starting vulnerability scanning..." },
    { timestamp: "", level: "info", phase: "vulnerability-scan", tool: "nuclei", message: "Running 5,247 vulnerability templates..." },
    { timestamp: "", level: "warn", phase: "vulnerability-scan", tool: "nuclei", message: "⚠️ Potential SQL injection detected" },
    { timestamp: "", level: "warn", phase: "vulnerability-scan", tool: "nuclei", message: "⚠️ XSS vulnerability in search parameter" },
    { timestamp: "", level: "info", phase: "vulnerability-scan", tool: "nikto", message: "Web server misconfiguration check..." },
    { timestamp: "", level: "warn", phase: "vulnerability-scan", tool: "nikto", message: "Directory listing enabled on /backup/" },
    { timestamp: "", level: "info", phase: "vulnerability-scan", message: "✅ Vulnerability scan phase complete" },
];

const EXPLOITATION_LOGS: MockLogEntry[] = [
    { timestamp: "", level: "info", phase: "exploitation", message: "🎯 Starting controlled exploitation phase..." },
    { timestamp: "", level: "info", phase: "exploitation", message: "Testing SQL injection vulnerability..." },
    { timestamp: "", level: "info", phase: "exploitation", message: "SQL injection confirmed - extracted database version" },
    { timestamp: "", level: "info", phase: "exploitation", message: "Testing XSS payload execution..." },
    { timestamp: "", level: "info", phase: "exploitation", message: "Reflected XSS confirmed in search parameter" },
    { timestamp: "", level: "info", phase: "exploitation", message: "✅ Exploitation phase complete" },
];

const REPORTING_LOGS: MockLogEntry[] = [
    { timestamp: "", level: "info", phase: "reporting", message: "📊 Generating assessment report..." },
    { timestamp: "", level: "info", phase: "reporting", message: "Aggregating 4 findings..." },
    { timestamp: "", level: "info", phase: "reporting", message: "Calculating risk scores..." },
    { timestamp: "", level: "info", phase: "reporting", message: "✅ Assessment complete!" },
];

const SAMPLE_FINDINGS: MockFinding[] = [
    {
        id: "DEMO-001",
        title: "SQL Injection in Login Form",
        severity: "CRITICAL",
        category: "Injection",
        asset: "/api/auth/login",
        description: "The login endpoint is vulnerable to SQL injection via the username parameter. An attacker can bypass authentication or extract database contents.",
        evidence: "Payload: admin'-- | Response: 200 OK with valid session token",
        remediation: "Use parameterized queries or prepared statements. Implement input validation and WAF rules.",
        cvss: 9.8,
        cwe: "CWE-89",
    },
    {
        id: "DEMO-002",
        title: "Reflected Cross-Site Scripting (XSS)",
        severity: "HIGH",
        category: "XSS",
        asset: "/search",
        description: "The search functionality reflects user input without proper encoding, allowing script injection.",
        evidence: "Payload: <script>alert(1)</script> | Response: Script executed in browser",
        remediation: "Implement output encoding and Content Security Policy headers.",
        cvss: 7.5,
        cwe: "CWE-79",
    },
    {
        id: "DEMO-003",
        title: "Directory Listing Enabled",
        severity: "MEDIUM",
        category: "Information Disclosure",
        asset: "/backup/",
        description: "Directory listing is enabled, exposing backup files and potentially sensitive data.",
        evidence: "Accessible at: https://target.com/backup/",
        remediation: "Disable directory listing in web server configuration. Remove or restrict access to backup directories.",
        cvss: 5.3,
        cwe: "CWE-548",
    },
    {
        id: "DEMO-004",
        title: "Missing Security Headers",
        severity: "LOW",
        category: "Configuration",
        asset: "/*",
        description: "Several security headers are missing: X-Content-Type-Options, X-Frame-Options, Content-Security-Policy.",
        evidence: "curl -I https://target.com | No security headers present",
        remediation: "Configure web server to return appropriate security headers.",
        cvss: 3.1,
        cwe: "CWE-693",
    },
];

const API_FINDINGS: MockFinding[] = [
    {
        id: "DEMO-API-001",
        title: "Broken Object Level Authorization (BOLA)",
        severity: "CRITICAL",
        category: "Authorization",
        asset: "/api/v1/users/{id}",
        description: "API endpoint allows access to any user's data by changing the ID parameter. No authorization check performed.",
        evidence: "GET /api/v1/users/999 returns other user's PII",
        remediation: "Implement proper authorization checks. Validate user owns requested resource.",
        cvss: 9.1,
        cwe: "CWE-639",
    },
    {
        id: "DEMO-API-002",
        title: "Excessive Data Exposure",
        severity: "HIGH",
        category: "Data Exposure",
        asset: "/api/v1/profile",
        description: "API returns sensitive fields not needed by the client, including password hashes and internal IDs.",
        evidence: "Response includes: password_hash, internal_user_id, admin_notes",
        remediation: "Implement response filtering. Only return fields required by the client.",
        cvss: 7.2,
        cwe: "CWE-200",
    },
    {
        id: "DEMO-API-003",
        title: "Rate Limiting Not Implemented",
        severity: "MEDIUM",
        category: "Resource Management",
        asset: "/api/v1/auth/login",
        description: "No rate limiting on authentication endpoint allows brute force attacks.",
        evidence: "1000 requests in 60 seconds - all processed",
        remediation: "Implement rate limiting. Consider account lockout after failed attempts.",
        cvss: 5.9,
        cwe: "CWE-307",
    },
];

// =============================================================================
// Mock Data Generator
// =============================================================================

function generateTimestamps(logs: MockLogEntry[], startTime: Date, intervalMs: number): MockLogEntry[] {
    return logs.map((log, index) => ({
        ...log,
        timestamp: new Date(startTime.getTime() + index * intervalMs).toISOString(),
    }));
}

function shuffleAndLimit<T>(arr: T[], limit: number): T[] {
    const shuffled = [...arr].sort(() => Math.random() - 0.5);
    return shuffled.slice(0, limit);
}

// =============================================================================
// Telemetry Repository
// =============================================================================

export namespace MockTelemetryRepository {
    /**
     * Get mock telemetry data for an assessment type
     */
    export function getTelemetry(
        assessmentType: AssessmentType,
        target: string,
        config: MockTelemetryConfig = {}
    ): MockTelemetryData {
        const { fastMode = false, includeErrors = false, findingCount = 4 } = config;

        const startTime = new Date();
        const intervalMs = fastMode ? 200 : 800;

        // Build log sequence
        let logs = [
            ...RECON_LOGS,
            ...VULN_SCAN_LOGS,
            ...EXPLOITATION_LOGS,
            ...REPORTING_LOGS,
        ];

        if (includeErrors) {
            logs.splice(5, 0, {
                timestamp: "",
                level: "error",
                phase: "reconnaissance",
                message: "❌ Connection timeout - retrying...",
            });
        }

        logs = generateTimestamps(logs, startTime, intervalMs);

        // Select findings based on assessment type
        let findings: MockFinding[];
        if (assessmentType === "api-pentest") {
            findings = shuffleAndLimit(API_FINDINGS, findingCount);
        } else {
            findings = shuffleAndLimit(SAMPLE_FINDINGS, findingCount);
        }

        // Inject target into findings
        findings = findings.map(f => ({
            ...f,
            asset: target + f.asset,
        }));

        return {
            assessmentType,
            target,
            logs,
            findings,
            streamDelayMs: intervalMs,
            totalDurationMs: logs.length * intervalMs,
        };
    }

    /**
     * Get available assessment types for demo
     */
    export function getAvailableTypes(): AssessmentType[] {
        return [
            "external-vapt",
            "internal-vapt",
            "web-app-pentest",
            "api-pentest",
            "mobile-pentest",
            "cloud-audit",
            "code-review",
        ];
    }
}

export default MockTelemetryRepository;
