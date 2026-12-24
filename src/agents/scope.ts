/**
 * Scope Validator
 *
 * Validates targets against authorized scopes with support for:
 * - Exact matches
 * - Wildcard domains (*.example.com)
 * - CIDR ranges (10.0.0.0/24)
 * - Exclusions
 */

import { parse as parseUrl } from "url";
import * as dns from "dns/promises";

export interface ScopePattern {
    pattern: string;
    type: "exact" | "wildcard" | "cidr" | "ip";
}

export class ScopeValidator {
    private authorized: ScopePattern[];
    private excluded: ScopePattern[];

    constructor(authorized: string[], excluded: string[] = []) {
        this.authorized = authorized.map(p => this.parsePattern(p));
        this.excluded = excluded.map(p => this.parsePattern(p));
    }

    /**
     * Parse a scope pattern and determine its type
     */
    private parsePattern(pattern: string): ScopePattern {
        // Wildcard domain: *.example.com
        if (pattern.startsWith("*.")) {
            return { pattern, type: "wildcard" };
        }

        // CIDR: 10.0.0.0/24
        if (pattern.includes("/")) {
            return { pattern, type: "cidr" };
        }

        // IP address
        if (this.isIPAddress(pattern)) {
            return { pattern, type: "ip" };
        }

        // Exact domain or hostname
        return { pattern, type: "exact" };
    }

    /**
     * Check if a target is within scope
     */
    async check(target: string): Promise<{ inScope: boolean; reason?: string }> {
        // Extract hostname from URL if provided
        const hostname = this.extractHostname(target);

        // First check exclusions
        if (await this.matchesAny(hostname, this.excluded)) {
            return { inScope: false, reason: "Target is explicitly excluded" };
        }

        // Then check authorized
        if (await this.matchesAny(hostname, this.authorized)) {
            return { inScope: true };
        }

        return { inScope: false, reason: "Target not in authorized scope" };
    }

    /**
     * Check if target matches any pattern in the list
     */
    private async matchesAny(target: string, patterns: ScopePattern[]): Promise<boolean> {
        for (const pattern of patterns) {
            if (await this.matches(target, pattern)) {
                return true;
            }
        }
        return false;
    }

    /**
     * Check if target matches a specific pattern
     */
    private async matches(target: string, scopePattern: ScopePattern): Promise<boolean> {
        const { pattern, type } = scopePattern;

        switch (type) {
            case "exact":
                return target === pattern || target.endsWith(`.${pattern}`);

            case "wildcard":
                const baseDomain = pattern.slice(2); // Remove *.
                return target === baseDomain || target.endsWith(`.${baseDomain}`);

            case "ip":
                return target === pattern;

            case "cidr":
                // Resolve hostname to IP if needed
                const targetIp = this.isIPAddress(target) ? target : await this.resolveToIp(target);
                if (!targetIp) return false;
                return this.ipInCidr(targetIp, pattern);

            default:
                return false;
        }
    }

    /**
     * Extract hostname from URL or return as-is
     */
    private extractHostname(target: string): string {
        try {
            // Try to parse as URL
            const parsed = parseUrl(target);
            if (parsed.hostname) {
                return parsed.hostname;
            }
        } catch {}

        // Return as-is (likely already a hostname or IP)
        return target.toLowerCase();
    }

    /**
     * Check if string is an IP address
     */
    private isIPAddress(str: string): boolean {
        // IPv4
        const ipv4Regex = /^(\d{1,3}\.){3}\d{1,3}$/;
        if (ipv4Regex.test(str)) {
            const parts = str.split(".").map(Number);
            return parts.every(p => p >= 0 && p <= 255);
        }

        // IPv6 (basic check)
        return str.includes(":") && str.split(":").length > 2;
    }

    /**
     * Resolve hostname to IP address
     */
    private async resolveToIp(hostname: string): Promise<string | null> {
        try {
            const addresses = await dns.resolve4(hostname);
            return addresses[0] || null;
        } catch (err) {
            console.warn(`[ScopeValidator] Failed to resolve ${hostname}:`, err);
            return null;
        }
    }

    /**
     * Check if IP is within CIDR range
     */
    private ipInCidr(ip: string, cidr: string): boolean {
        const [network, bits] = cidr.split("/");
        const maskBits = parseInt(bits, 10);

        const ipNum = this.ipToNumber(ip);
        const networkNum = this.ipToNumber(network);
        const mask = ((1 << (32 - maskBits)) - 1) ^ 0xffffffff;

        return (ipNum & mask) === (networkNum & mask);
    }

    /**
     * Convert IPv4 to number
     */
    private ipToNumber(ip: string): number {
        return ip.split(".").reduce((acc, octet) => (acc << 8) + parseInt(octet, 10), 0) >>> 0;
    }

    /**
     * Get all authorized patterns as strings
     */
    getAuthorizedPatterns(): string[] {
        return this.authorized.map(p => p.pattern);
    }

    /**
     * Get all excluded patterns as strings
     */
    getExcludedPatterns(): string[] {
        return this.excluded.map(p => p.pattern);
    }

    /**
     * Static helper to validate a single target
     */
    static async validateTarget(
        target: string,
        authorized: string[],
        excluded: string[] = []
    ): Promise<{ inScope: boolean; reason?: string }> {
        const validator = new ScopeValidator(authorized, excluded);
        return await validator.check(target);
    }
}

/**
 * Extract target from common tool commands
 */
export function extractTargetFromCommand(command: string): string | null {
    // Common patterns
    const patterns = [
        // nmap -sV 192.168.1.1
        /nmap\s+(?:-[A-Za-z0-9]+\s+)*([^\s-]+)/,
        // curl https://example.com
        /curl\s+(?:-[A-Za-z]+\s+)*([^\s-]+)/,
        // nuclei -u https://example.com
        /-u\s+([^\s]+)/,
        // --target example.com
        /--target[=\s]+([^\s]+)/,
        // -t example.com
        /-t\s+([^\s]+)/,
        // --url https://example.com
        /--url[=\s]+([^\s]+)/,
    ];

    for (const pattern of patterns) {
        const match = command.match(pattern);
        if (match && match[1]) {
            return match[1];
        }
    }

    return null;
}




