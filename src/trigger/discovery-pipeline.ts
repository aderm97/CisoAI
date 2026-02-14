/**
 * Discovery Pipeline — Trigger.dev Task
 * 
 * Deterministic 6-step discovery pipeline:
 * 1. Passive Discovery (waymore + gau)
 * 2. Active Discovery (curl link extraction)
 * 3. Fingerprinting (nmap + curl + whatweb)
 * 4. Deep Extraction (Crawl4AI)
 * 5. LLM Threat Mapping (Kimi/Claude → STRIDE + OWASP Top 10)
 * 6. Persistence (PostgreSQL)
 */

import { task, logger, metadata } from "@trigger.dev/sdk";
import { executeInDocker } from "./docker-tools.js";
import {
    type LLMProvider,
    DEFAULT_LLM_PROVIDER,
    createLLMClient
} from "./llm-provider.js";
import { getProviderModel } from "../agents/executor-config.js";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

// =============================================================================
// Types
// =============================================================================

interface DiscoveryPayload {
    target: string;
    assessmentId: string;
    organizationId: string;
    /** Max URLs to spider per tool */
    maxUrls?: number;
    /** Skip Crawl4AI deep extraction */
    skipDeepExtraction?: boolean;
    /** LLM provider for threat mapping (default: kimi) */
    llmProvider?: LLMProvider;
}

interface DiscoveryOutput {
    /** All live, cleaned, deduplicated URLs (passive + active merged) */
    liveUrls: string[];
    /** JS/static files discovered */
    jsFiles: string[];
    /** Fingerprint data */
    fingerprint: Fingerprint;
    /** Aggregated discovery inventory */
    inventory: DiscoveryInventory;
    /** Threat model output */
    threatModel: ThreatModelOutput;
    /** URL filtering stats */
    urlStats: { rawPassive: number; livePassive: number; rawActive: number; totalLive: number; garbageRemoved: number; duplicatesRemoved: number };
}

/** Aggregated discovery inventory — single source of truth for all discovered data */
interface DiscoveryInventory {
    /** All live, clean, deduplicated URLs */
    liveUrls: string[];
    /** URLs with query parameters (high-interest for injection testing) */
    parameterized: string[];
    /** Authentication/login related pages */
    authPages: string[];
    /** API endpoints */
    apiEndpoints: string[];
    /** Forms with fields and methods */
    forms: DiscoveredForm[];
    /** URL parameters (method + params) */
    parameters: ParameterInfo[];
    /** Static assets (JS, CSS, images) */
    staticAssets: string[];
    /** Regular pages */
    pages: string[];
}

interface Fingerprint {
    webserver: string | null;
    cdn: string | null;
    technologies: string[];
    frameworks: string[];
    title: string | null;
    statusCode: number | null;
    openPorts: { port: number; service: string; version: string }[];
    securityHeaders: Record<string, string>;
    headers: Record<string, string>;
}

interface ExtractedData {
    forms: DiscoveredForm[];
    apiEndpoints: string[];
    authPages: string[];
    parameters: ParameterInfo[];
}

interface DiscoveredForm {
    url: string;
    action: string;
    method: string;
    fields: string[];
}

interface ParameterInfo {
    url: string;
    params: string[];
    method: string;
}

interface ThreatModelOutput {
    stride: ThreatCategory[];
    owaspTop10: ThreatCategory[];
    riskRating: string;
    summary: string;
}

interface ThreatCategory {
    category: string;
    threats: {
        threat: string;
        likelihood: string;
        impact: string;
        components: string[];
        mitigations: string[];
    }[];
}

// =============================================================================
// Step 1: Passive Discovery (waymore + gau)
// =============================================================================

async function runPassiveDiscovery(target: string, maxUrls: number): Promise<string[]> {
    logger.info("🔍 Step 1: Passive Discovery — waymore + gau");

    // Extract domain from URL
    const domain = target.replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/:\d+$/, "");
    const urls = new Set<string>();

    // Run gau (Get All URLs) — historical URLs from multiple sources
    try {
        const gauResult = await executeInDocker("/bin/sh", ["-c",
            `timeout -k 5s 60s echo "${domain}" | gau --threads 5 --o /dev/stdout 2>/dev/null | head -n ${maxUrls}`
        ], { timeout: 120_000 });

        if (gauResult.stdout) {
            gauResult.stdout.split("\n").filter(l => l.trim().startsWith("http")).forEach(u => urls.add(u.trim()));
        }
        logger.info(`gau found ${urls.size} URLs`);
    } catch (err: any) {
        logger.warn(`gau failed: ${err.message}`);
    }

    // Run waymore — even more historical URLs
    try {
        const waymoreResult = await executeInDocker("/bin/sh", ["-c",
            `timeout -k 5s 120s waymore -i "${domain}" -mode U -oU /dev/stdout 2>/dev/null | head -n ${maxUrls}`
        ], { timeout: 180_000 });

        if (waymoreResult.stdout) {
            waymoreResult.stdout.split("\n").filter(l => l.trim().startsWith("http")).forEach(u => urls.add(u.trim()));
        }
        logger.info(`waymore total: ${urls.size} URLs`);
    } catch (err: any) {
        logger.warn(`waymore failed: ${err.message}`);
    }

    const result = Array.from(urls).slice(0, maxUrls);
    logger.info(`✅ Step 1 complete: ${result.length} passive URLs discovered`);
    return result;
}

// =============================================================================
// Step 1b: URL Liveness Check (batch curl probe)
// =============================================================================

async function checkUrlLiveness(urls: string[], label: string): Promise<string[]> {
    if (urls.length === 0) return [];

    logger.info(`🩺 Liveness check: probing ${urls.length} ${label} URLs...`);
    const liveUrls: string[] = [];
    const batchSize = 20;

    for (let i = 0; i < urls.length; i += batchSize) {
        const batch = urls.slice(i, i + batchSize);

        // Build a single command that probes all URLs in parallel using xargs
        const urlList = batch.map(u => `"${u}"`).join(" ");
        const cmd = `echo ${urlList} | tr ' ' '\\n' | xargs -P 10 -I {} sh -c 'code=$(curl -sIL -o /dev/null -w "%{http_code}" --connect-timeout 5 -m 8 "{}" 2>/dev/null); echo "$code {}"'`;

        try {
            const result = await executeInDocker("/bin/sh", ["-c", cmd], { timeout: 60_000 });

            if (result.stdout) {
                for (const line of result.stdout.split("\n")) {
                    const match = line.match(/^(\d{3})\s+(.+)$/);
                    if (match) {
                        const code = parseInt(match[1]);
                        const url = match[2].trim();
                        // 200-499 = live (includes redirects, auth challenges, etc.)
                        if (code >= 200 && code < 500) {
                            liveUrls.push(url);
                        }
                    }
                }
            }
        } catch (err: any) {
            logger.warn(`Liveness batch failed (${i}-${i + batch.length}): ${err.message}`);
            // On timeout, consider batch URLs as potentially live
            liveUrls.push(...batch);
        }

        if ((i + batchSize) % 100 === 0 || i + batchSize >= urls.length) {
            logger.info(`  Probed ${Math.min(i + batchSize, urls.length)}/${urls.length}: ${liveUrls.length} live so far`);
        }
    }

    const deadCount = urls.length - liveUrls.length;
    logger.info(`🩺 Liveness result: ${liveUrls.length} live, ${deadCount} dead out of ${urls.length} ${label} URLs`);
    return liveUrls;
}

// =============================================================================
// Step 2: Active Discovery (gospider + hakrawler)
// =============================================================================

async function runActiveDiscovery(target: string, maxUrls: number): Promise<{ urls: string[]; jsFiles: string[] }> {
    logger.info("🕷️ Step 2: Active Discovery — Firecrawl Map (or curl fallback)");

    const urls = new Set<string>();
    const jsFiles = new Set<string>();
    const domain = target.replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/:\d+$/, "");

    // ─── Try Firecrawl /map ────────────────────────────────────────────────
    const firecrawlKey = process.env.FIRECRAWL_API_KEY;
    let usedFirecrawl = false;

    if (firecrawlKey) {
        try {
            logger.info("🔥 Using Firecrawl /map for active discovery");
            const response = await fetch("https://api.firecrawl.dev/v0/map", {
                method: "POST",
                headers: {
                    "Authorization": `Bearer ${firecrawlKey}`,
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    url: target,
                    limit: maxUrls,
                    search: domain, // Focus on this domain
                    // ignoreSitemap: false, // Use sitemap if available
                    // includeSubdomains: false // Keep strict to target for now
                })
            });

            if (response.ok) {
                const data = await response.json();
                if (data.success && Array.isArray(data.links)) {
                    for (const link of data.links) {
                        const url = link.trim();
                        if (!url) continue;

                        // Identify JS files
                        if (url.endsWith(".js") || url.endsWith(".mjs") || url.includes(".js?")) {
                            jsFiles.add(url);
                        } else {
                            urls.add(url);
                        }
                    }
                    usedFirecrawl = true;
                    logger.info(`Firecrawl Map: found ${data.links.length} URLs`);
                }
            } else {
                logger.warn(`Firecrawl Map failed: ${response.status} ${response.statusText}`);
            }
        } catch (err: any) {
            logger.warn(`Firecrawl Map error: ${err.message}`);
        }
    }

    // ─── Fallback: Curl Spidering (if Firecrawl skipped or failed) ─────────
    if (!usedFirecrawl || urls.size === 0) {
        logger.info("🕸️ Fallback: Running curl-based spidering");

        // Step 2a: Crawl the main page
        try {
            const crawlResult = await executeInDocker("/bin/sh", ["-c",
                `curl -sL "${target}" -m 15 2>/dev/null | grep -oP '(?:href|src|action)="\\K[^"]+' | sort -u | head -n ${maxUrls}`
            ], { timeout: 30_000 });

            if (crawlResult.stdout) {
                for (const line of crawlResult.stdout.split("\n")) {
                    let url = line.trim();
                    if (!url) continue;

                    // Convert relative URLs to absolute
                    if (url.startsWith("/")) {
                        url = `${target.replace(/\/$/, "")}${url}`;
                    } else if (!url.startsWith("http")) {
                        url = `${target.replace(/\/$/, "")}/${url}`;
                    }

                    if (!url.includes(domain)) continue;

                    if (url.endsWith(".js") || url.endsWith(".mjs") || url.includes(".js?")) {
                        jsFiles.add(url);
                    } else if (url.startsWith("http")) {
                        urls.add(url);
                    }
                }
            }
        } catch (err: any) {
            logger.warn(`Curl crawl failed: ${err.message}`);
        }

        // Step 2b: Spider 1-level deep
        const pagesToCrawl = Array.from(urls).filter(u =>
            u.includes(".php") || u.includes(".asp") || u.includes(".html") || u.includes("?") || u.endsWith("/")
        ).slice(0, 5);

        for (const page of pagesToCrawl) {
            try {
                const subResult = await executeInDocker("/bin/sh", ["-c",
                    `curl -sL "${page}" -m 10 2>/dev/null | grep -oP '(?:href|src|action)="\\K[^"]+' | sort -u | head -20`
                ], { timeout: 15_000 });

                if (subResult.stdout) {
                    for (const line of subResult.stdout.split("\n")) {
                        let url = line.trim();
                        if (!url) continue;
                        if (url.startsWith("/")) url = `${target.replace(/\/$/, "")}${url}`;
                        else if (!url.startsWith("http")) url = `${target.replace(/\/$/, "")}/${url}`;
                        if (!url.includes(domain)) continue;

                        if (url.endsWith(".js") || url.endsWith(".mjs") || url.includes(".js?")) {
                            jsFiles.add(url);
                        } else if (url.startsWith("http")) {
                            urls.add(url);
                        }
                    }
                }
            } catch { /* skip */ }
        }
    }

    const result = {
        urls: Array.from(urls).slice(0, maxUrls),
        jsFiles: Array.from(jsFiles).slice(0, 200),
    };
    logger.info(`✅ Step 2 complete: ${result.urls.length} active URLs, ${result.jsFiles.length} JS files`);
    return result;
}

// =============================================================================
// URL Normalization & Filtering (between Steps 2 and 3)
// =============================================================================

interface NormalizedUrls {
    /** Clean, deduplicated URLs ready for further analysis */
    all: string[];
    /** URLs with query parameters (high-interest for injection testing) */
    parameterized: string[];
    /** Authentication/login related pages */
    auth: string[];
    /** API endpoints */
    api: string[];
    /** Static asset URLs (JS, CSS, images) */
    static: string[];
    /** Everything else */
    pages: string[];
    /** Counts before/after filtering */
    stats: { rawTotal: number; afterFilter: number; duplicatesRemoved: number; garbageRemoved: number };
}

function normalizeAndFilterUrls(
    passiveUrls: string[],
    activeUrls: string[],
    jsFiles: string[],
    targetDomain: string
): NormalizedUrls {
    logger.info("🧹 URL Normalization & Filtering");

    const rawTotal = passiveUrls.length + activeUrls.length + jsFiles.length;
    let garbageRemoved = 0;

    // ─── Step 1: Normalize each URL ──────────────────────────────────────
    function normalizeUrl(raw: string): string | null {
        let url = raw.trim();
        if (!url) return null;

        // Strip encoded garbage prefixes from gau/waymore (e.g. %CB%93%E2%86%92)
        url = url.replace(/^(https?:\/\/[^/]+\/)(%[A-F0-9]{2}){2,}(?=\w)/i, "$1");

        // Remove FUZZ placeholders and repeated wildcard strings
        if (/FUZZ|\*{3,}|%00|<script|javascript:/i.test(url)) {
            garbageRemoved++;
            return null;
        }

        // Strip fragments (#...)
        url = url.replace(/#.*$/, "");

        // Strip trailing whitespace, quotes, angle brackets
        url = url.replace(/["'<>\s]+$/, "");

        // Ensure it starts with http
        if (!url.startsWith("http")) return null;

        // Validate URL format
        try {
            const parsed = new URL(url);
            // Only keep same-domain or subdomain URLs
            if (!parsed.hostname.endsWith(targetDomain) && !targetDomain.endsWith(parsed.hostname)) {
                return null;
            }
            // Reconstruct clean URL (normalizes encoding)
            return `${parsed.origin}${parsed.pathname}${parsed.search}`;
        } catch {
            garbageRemoved++;
            return null;
        }
    }

    // ─── Step 2: Normalize all URLs ──────────────────────────────────────
    const seen = new Set<string>();
    const cleanUrls: string[] = [];

    for (const raw of [...passiveUrls, ...activeUrls]) {
        const clean = normalizeUrl(raw);
        if (clean && !seen.has(clean)) {
            seen.add(clean);
            cleanUrls.push(clean);
        }
    }

    const cleanJsFiles: string[] = [];
    for (const raw of jsFiles) {
        const clean = normalizeUrl(raw);
        if (clean && !seen.has(clean)) {
            seen.add(clean);
            cleanJsFiles.push(clean);
        }
    }

    const duplicatesRemoved = rawTotal - garbageRemoved - seen.size;

    // ─── Step 3: Categorize ──────────────────────────────────────────────
    const parameterized: string[] = [];
    const auth: string[] = [];
    const api: string[] = [];
    const staticAssets: string[] = [...cleanJsFiles];
    const pages: string[] = [];

    for (const url of cleanUrls) {
        if (/\/api\/|\/graphql|\/rest\/|\/v[0-9]+\//i.test(url)) {
            api.push(url);
        } else if (/login|signin|signup|register|auth|oauth|sso|password|forgot/i.test(url)) {
            auth.push(url);
        } else if (/\.(js|css|png|jpg|jpeg|gif|svg|ico|woff|ttf|eot|map)$/i.test(url)) {
            staticAssets.push(url);
        } else if (url.includes("?")) {
            parameterized.push(url);
        } else {
            pages.push(url);
        }
    }

    // ─── Step 4: Log results ─────────────────────────────────────────────
    const stats = { rawTotal, afterFilter: cleanUrls.length, duplicatesRemoved, garbageRemoved };

    logger.info(`🧹 URL Filter: ${rawTotal} raw → ${cleanUrls.length} clean (${duplicatesRemoved} duplicates, ${garbageRemoved} garbage removed)`);
    logger.info(`📂 Categories: ${parameterized.length} parameterized, ${auth.length} auth, ${api.length} API, ${pages.length} pages, ${staticAssets.length} static`);

    // Log top URLs by category
    if (parameterized.length > 0) {
        logger.info(`🎯 Top parameterized URLs:\n${parameterized.slice(0, 10).map(u => `  • ${u}`).join("\n")}`);
    }
    if (auth.length > 0) {
        logger.info(`🔐 Auth pages:\n${auth.map(u => `  • ${u}`).join("\n")}`);
    }
    if (api.length > 0) {
        logger.info(`🔌 API endpoints:\n${api.map(u => `  • ${u}`).join("\n")}`);
    }
    if (pages.length > 0) {
        logger.info(`📄 Top pages:\n${pages.slice(0, 10).map(u => `  • ${u}`).join("\n")}`);
    }

    return {
        all: cleanUrls,
        parameterized,
        auth,
        api,
        static: staticAssets,
        pages,
        stats,
    };
}
// =============================================================================
// Step 3: Fingerprinting (nmap + curl + whatweb)
// =============================================================================

async function runFingerprinting(target: string): Promise<Fingerprint> {
    logger.info("🔎 Step 3: Fingerprinting — nmap + curl + whatweb");

    const fingerprint: Fingerprint = {
        webserver: null,
        cdn: null,
        technologies: [],
        frameworks: [],
        title: null,
        statusCode: null,
        openPorts: [],
        securityHeaders: {},
        headers: {},
    };

    // Extract hostname for nmap (no protocol/path)
    const hostname = target.replace(/^https?:\/\//, "").replace(/[\/:].*$/, "");

    // ─── Probe 1: nmap service/version detection ─────────────────────────
    try {
        const nmapResult = await executeInDocker("/bin/sh", ["-c",
            `nmap -sV -T4 --top-ports 50 --open ${hostname} 2>/dev/null`
        ], { timeout: 60_000 });

        if (nmapResult.stdout) {
            // Parse nmap text output for open ports
            // Format: "80/tcp   open  http   nginx 1.19.0"
            const portRegex = /^(\d+)\/tcp\s+open\s+(\S+)\s*(.*)$/gm;
            let match;
            while ((match = portRegex.exec(nmapResult.stdout)) !== null) {
                const port = parseInt(match[1]);
                const service = match[2];
                const version = match[3]?.trim() || "";

                fingerprint.openPorts.push({ port, service, version });

                // Infer webserver from nmap if not yet known
                if ((service === "http" || service === "https") && version && !fingerprint.webserver) {
                    fingerprint.webserver = version;
                }

                // Add unique technologies from version strings
                if (version) {
                    fingerprint.technologies.push(`${service}/${version}`);
                }
            }
        }
        logger.info(`nmap: ${fingerprint.openPorts.length} open ports — ${fingerprint.openPorts.map(p => `${p.port}/${p.service}`).join(", ")}`);
    } catch (err: any) {
        logger.warn(`nmap failed: ${err.message}`);
    }

    // ─── Probe 2: HTTP headers (curl -sIL) ───────────────────────────────
    try {
        const curlResult = await executeInDocker("/bin/sh", ["-c",
            `curl -sIL "${target}" -m 15 2>/dev/null`
        ], { timeout: 30_000 });

        if (curlResult.stdout) {
            const rawHeaders = curlResult.stdout;

            // Extract status code (last response in redirect chain)
            const statusMatches = rawHeaders.match(/HTTP\/[\d.]+ (\d+)/g);
            if (statusMatches) {
                const lastStatus = statusMatches[statusMatches.length - 1];
                const code = lastStatus.match(/(\d+)$/);
                if (code) fingerprint.statusCode = parseInt(code[1]);
            }

            // Parse all headers (last response)
            const blocks = rawHeaders.split(/\r?\n\r?\n/);
            const lastBlock = blocks.filter(b => b.trim()).pop() || rawHeaders;
            for (const line of lastBlock.split(/\r?\n/)) {
                const colonIdx = line.indexOf(":");
                if (colonIdx > 0) {
                    const key = line.slice(0, colonIdx).trim().toLowerCase();
                    const value = line.slice(colonIdx + 1).trim();
                    fingerprint.headers[key] = value;
                }
            }

            // Server
            if (fingerprint.headers["server"] && !fingerprint.webserver) {
                fingerprint.webserver = fingerprint.headers["server"];
            }

            // X-Powered-By
            if (fingerprint.headers["x-powered-by"]) {
                fingerprint.technologies.push(fingerprint.headers["x-powered-by"]);
            }

            // CDN detection
            if (fingerprint.headers["cf-ray"]) fingerprint.cdn = "Cloudflare";
            else if (fingerprint.headers["x-amz-cf-id"]) fingerprint.cdn = "CloudFront";
            else if (fingerprint.headers["x-cache"]?.toLowerCase().includes("hit")) fingerprint.cdn = fingerprint.headers["x-cache"];
            else if (fingerprint.headers["via"]?.toLowerCase().includes("cloudfront")) fingerprint.cdn = "CloudFront";
            else if (fingerprint.headers["via"]?.toLowerCase().includes("akamai")) fingerprint.cdn = "Akamai";

            // Security headers (important for threat model)
            const secHeaders = [
                "content-security-policy", "strict-transport-security",
                "x-frame-options", "x-content-type-options",
                "x-xss-protection", "referrer-policy",
                "permissions-policy", "access-control-allow-origin",
            ];
            for (const h of secHeaders) {
                if (fingerprint.headers[h]) {
                    fingerprint.securityHeaders[h] = fingerprint.headers[h];
                }
            }
        }
        logger.info(`curl: server=${fingerprint.webserver}, status=${fingerprint.statusCode}, security headers=${Object.keys(fingerprint.securityHeaders).length}`);
    } catch (err: any) {
        logger.warn(`curl header fingerprint failed: ${err.message}`);
    }

    // ─── Probe 3: Page title ─────────────────────────────────────────────
    try {
        const titleResult = await executeInDocker("/bin/sh", ["-c",
            `curl -sL "${target}" -m 10 2>/dev/null | grep -ioP '(?<=<title>).*?(?=</title>)' | head -1`
        ], { timeout: 15_000 });
        if (titleResult.stdout?.trim()) {
            fingerprint.title = titleResult.stdout.trim();
        }
    } catch { /* skip */ }

    // ─── Probe 4: whatweb CMS/framework detection ────────────────────────
    try {
        const whatwebResult = await executeInDocker("/bin/sh", ["-c",
            `timeout -k 5s 60s whatweb "${target}" --log-json=- 2>/dev/null`
        ], { timeout: 60_000 });

        if (whatwebResult.stdout) {
            try {
                const raw = whatwebResult.stdout.trim();
                let plugins: Record<string, any> = {};

                if (raw.startsWith("[")) {
                    const arr = JSON.parse(raw);
                    plugins = arr?.[0]?.plugins || {};
                } else {
                    const firstLine = raw.split("\n")[0];
                    const data = JSON.parse(firstLine);
                    plugins = data?.plugins || {};
                }

                logger.info(`whatweb plugins: ${Object.keys(plugins).join(", ")}`);

                for (const [name, info] of Object.entries(plugins)) {
                    if (["IP", "Country", "Title", "RedirectLocation", "UncommonHeaders"].includes(name)) continue;

                    if (name === "HTTPServer") {
                        const serverStr = (info as any)?.string?.[0] || (info as any)?.[0];
                        if (serverStr && !fingerprint.webserver) {
                            fingerprint.webserver = serverStr;
                        }
                        continue;
                    }

                    const version = (info as any)?.version?.[0];
                    const str = (info as any)?.string?.[0];
                    const label = version ? `${name} ${version}` : str ? `${name} (${str})` : name;
                    fingerprint.frameworks.push(label);
                }
            } catch (e: any) {
                logger.warn(`whatweb JSON parse: ${e.message}, raw: ${whatwebResult.stdout.slice(0, 200)}`);
            }
        }
        logger.info(`whatweb: ${fingerprint.frameworks.length} frameworks detected`);
    } catch (err: any) {
        logger.warn(`whatweb failed: ${err.message}`);
    }

    // ─── Summary ─────────────────────────────────────────────────────────
    // Deduplicate technologies
    fingerprint.technologies = [...new Set(fingerprint.technologies)];
    fingerprint.frameworks = [...new Set(fingerprint.frameworks)];

    const missingSecHeaders = ["content-security-policy", "strict-transport-security", "x-frame-options", "x-content-type-options"]
        .filter(h => !fingerprint.securityHeaders[h]);

    logger.info(`✅ Step 3 complete: ${fingerprint.openPorts.length} open ports, ${fingerprint.technologies.length} tech, ${fingerprint.frameworks.length} frameworks, ${Object.keys(fingerprint.securityHeaders).length} security headers (missing: ${missingSecHeaders.join(", ") || "none"})`);
    return fingerprint;
}

// =============================================================================
// Step 4: Deep Extraction (Crawl4AI)
// =============================================================================

/** Identify high-interest URLs for deep extraction */
function identifyHighInterestUrls(allUrls: string[]): string[] {
    const patterns = [
        /\/login/i, /\/signin/i, /\/signup/i, /\/register/i,
        /\/admin/i, /\/dashboard/i, /\/panel/i,
        /\/api\//i, /\/graphql/i, /\/rest\//i,
        /\/upload/i, /\/file/i,
        /\/auth/i, /\/oauth/i, /\/sso/i,
        /\/account/i, /\/profile/i, /\/user/i,
        /\/search/i, /\/cart/i, /\/checkout/i, /\/pay/i,
        /\?.*=/,  // Any URL with query parameters
    ];

    const highInterest = allUrls.filter(url =>
        patterns.some(p => p.test(url))
    );

    // Always include the root URL
    const rootUrls = allUrls.filter(u => {
        try { return new URL(u).pathname === "/"; } catch { return false; }
    });

    const combined = new Set([...rootUrls, ...highInterest]);
    return Array.from(combined).slice(0, 20); // Max 20 for deep extraction
}

async function runDeepExtraction(target: string, highInterestUrls: string[], skip?: boolean): Promise<ExtractedData> {
    logger.info(`🔬 Step 4: Deep Extraction — ${highInterestUrls.length} high-interest URLs`);

    const extracted: ExtractedData = {
        forms: [],
        apiEndpoints: [],
        authPages: [],
        parameters: [],
    };

    if (skip || highInterestUrls.length === 0) {
        logger.info("⏭️ Skipping deep extraction");
        return extracted;
    }

    // Try Crawl4AI first, fall back to curl-based extraction
    for (const url of highInterestUrls.slice(0, 10)) {
        try {
            // Use curl to extract forms and parameters (reliable fallback)
            const curlResult = await executeInDocker("/bin/sh", ["-c",
                `curl -sL "${url}" -m 10 2>/dev/null | grep -iE '<form|<input|action=|method=|type=|name=' | head -50`
            ], { timeout: 30_000 });

            if (curlResult.stdout) {
                const html = curlResult.stdout;

                // Extract forms
                const formActions = html.match(/action=["']([^"']+)["']/gi) || [];
                const formMethods = html.match(/method=["']([^"']+)["']/gi) || [];
                const inputNames = html.match(/name=["']([^"']+)["']/gi) || [];

                const fields = inputNames.map(n => n.replace(/name=["']/i, "").replace(/["']$/, ""));

                if (formActions.length > 0 || fields.length > 0) {
                    extracted.forms.push({
                        url,
                        action: formActions[0]?.replace(/action=["']/i, "").replace(/["']$/, "") || url,
                        method: formMethods[0]?.replace(/method=["']/i, "").replace(/["']$/, "") || "GET",
                        fields,
                    });
                }

                // Detect auth pages
                if (/login|signin|password|auth/i.test(html)) {
                    extracted.authPages.push(url);
                }
            }

            // Extract URL parameters
            try {
                const parsedUrl = new URL(url);
                if (parsedUrl.search) {
                    const params = Array.from(parsedUrl.searchParams.keys());
                    if (params.length > 0) {
                        extracted.parameters.push({
                            url,
                            params,
                            method: "GET",
                        });
                    }
                }
            } catch { /* invalid URL */ }

            // Detect API endpoints
            if (/\/api\/|\/graphql|\/rest\//i.test(url)) {
                extracted.apiEndpoints.push(url);
            }

        } catch (err: any) {
            logger.warn(`Extraction failed for ${url}: ${err.message}`);
        }
    }

    // Try Firecrawl API (if configured) for richer JS-rendered extraction
    const firecrawlKey = process.env.FIRECRAWL_API_KEY;
    if (firecrawlKey) {
        logger.info("🔥 Using Firecrawl for deep extraction");
        // Limit to 5 URLs to control costs/time
        for (const url of highInterestUrls.slice(0, 5)) {
            try {
                // Use built-in fetch (Node 18+)
                const response = await fetch("https://api.firecrawl.dev/v1/extract", {
                    method: "POST",
                    headers: {
                        "Authorization": `Bearer ${firecrawlKey}`,
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify({
                        url,
                        prompt: "Extract all forms and API endpoints from the page.",
                        schema: {
                            type: "object",
                            properties: {
                                forms: {
                                    type: "array",
                                    items: {
                                        type: "object",
                                        properties: {
                                            action: { type: "string" },
                                            method: { type: "string" },
                                            inputs: { type: "array", items: { type: "string" } }
                                        },
                                        required: ["action", "method"]
                                    }
                                },
                                api_endpoints: {
                                    type: "array",
                                    items: { type: "string" }
                                }
                            }
                        }
                    })
                });

                if (response.ok) {
                    const data = await response.json();
                    if (data.success && data.data) {
                        const { forms, api_endpoints } = data.data;

                        // Process Forms from Schema
                        if (Array.isArray(forms)) {
                            for (const form of forms) {
                                extracted.forms.push({
                                    url,
                                    action: form.action || url,
                                    method: form.method || "GET",
                                    fields: form.inputs || ["detected_via_firecrawl_agent"]
                                });
                            }
                        }

                        // Process API Endpoints from Schema
                        if (Array.isArray(api_endpoints)) {
                            for (const ep of api_endpoints) {
                                if (typeof ep === "string") {
                                    extracted.apiEndpoints.push(ep);
                                }
                            }
                        }

                        logger.info(`Firecrawl Agent success for ${url}: ${forms?.length || 0} forms, ${api_endpoints?.length || 0} API endpoints`);
                    }
                } else {
                    logger.warn(`Firecrawl failed for ${url}: ${response.status} ${response.statusText}`);
                }
            } catch (err: any) {
                logger.warn(`Firecrawl error for ${url}: ${err.message}`);
            }
        }
    } else {
        logger.info("ℹ️ FIRECRAWL_API_KEY not set, skipping deep extraction via Firecrawl");
    }

    // Deduplicate
    extracted.apiEndpoints = [...new Set(extracted.apiEndpoints)];
    extracted.authPages = [...new Set(extracted.authPages)];

    logger.info(`✅ Step 4 complete: ${extracted.forms.length} forms, ${extracted.apiEndpoints.length} API endpoints, ${extracted.authPages.length} auth pages, ${extracted.parameters.length} parameterized URLs`);
    return extracted;
}

// =============================================================================
// Step 5: LLM Threat Mapping (Kimi/Claude → STRIDE + OWASP Top 10)
// =============================================================================

async function mapToThreatFrameworks(
    target: string,
    data: {
        passiveUrls: string[];
        activeUrls: string[];
        fingerprint: Fingerprint;
        extracted: ExtractedData;
    },
    payload?: DiscoveryPayload
): Promise<ThreatModelOutput> {
    logger.info("🧠 Step 5: LLM Threat Mapping — STRIDE + OWASP Top 10");

    const prompt = `You are a security threat modeling expert. Based on the following discovery data for target "${target}", create a structured threat model using both STRIDE and OWASP Top 10 frameworks.

## Discovery Data

### Technology Stack
- Web Server: ${data.fingerprint.webserver || "Unknown"}
- CDN: ${data.fingerprint.cdn || "None"}
- Technologies: ${data.fingerprint.technologies.join(", ") || "None detected"}
- Frameworks: ${data.fingerprint.frameworks.join(", ") || "None detected"}
- Open Ports: ${data.fingerprint.openPorts.map(p => `${p.port}/${p.service} ${p.version}`).join(", ") || "None detected"}
- Security Headers Present: ${Object.keys(data.fingerprint.securityHeaders).join(", ") || "NONE"}
- Missing Security Headers: ${["content-security-policy", "strict-transport-security", "x-frame-options", "x-content-type-options"].filter(h => !data.fingerprint.securityHeaders[h]).join(", ") || "None"}

### Discovered Endpoints (${data.activeUrls.length} total)
${data.activeUrls.slice(0, 30).join("\n")}

### Authentication Pages
${data.extracted.authPages.join("\n") || "None found"}

### Forms (${data.extracted.forms.length} total)
${data.extracted.forms.slice(0, 10).map(f => `- ${f.url}: method=${f.method}, fields=[${f.fields.join(", ")}]`).join("\n") || "None found"}

### API Endpoints
${data.extracted.apiEndpoints.join("\n") || "None found"}

### Parameters (${data.extracted.parameters.length} total)
${data.extracted.parameters.slice(0, 20).map(p => `- ${p.url}: params=[${p.params.join(", ")}]`).join("\n") || "None found"}

### Passive URLs (${data.passiveUrls.length} historical)
${data.passiveUrls.slice(0, 20).join("\n")}

## Required Output
Respond with ONLY valid JSON (no markdown fences) in this exact format:
{
  "stride": [
    {
      "category": "Spoofing|Tampering|Repudiation|Information Disclosure|Denial of Service|Elevation of Privilege",
      "threats": [
        {
          "threat": "Description of the specific threat",
          "likelihood": "HIGH|MEDIUM|LOW",
          "impact": "HIGH|MEDIUM|LOW",
          "components": ["affected URLs/endpoints"],
          "mitigations": ["recommended fixes"]
        }
      ]
    }
  ],
  "owaspTop10": [
    {
      "category": "A01:2021-Broken Access Control|A02:2021-Cryptographic Failures|...",
      "threats": [
        {
          "threat": "Specific threat based on discovered data",
          "likelihood": "HIGH|MEDIUM|LOW",
          "impact": "HIGH|MEDIUM|LOW",
          "components": ["affected URLs/endpoints"],
          "mitigations": ["recommended fixes"]
        }
      ]
    }
  ],
  "riskRating": "CRITICAL|HIGH|MEDIUM|LOW",
  "summary": "2-3 sentence executive summary of the threat landscape"
}

Base your analysis on the ACTUAL discovered data, not hypotheticals. Focus on concrete threats based on the technology stack, exposed endpoints, and form parameters found.`;

    try {
        const provider = payload?.llmProvider || DEFAULT_LLM_PROVIDER;
        const client = createLLMClient(provider);
        const model = getProviderModel(provider, "standard");

        logger.info(`Using ${provider} (${model}) for threat mapping`);

        const response = await client.complete({
            model,
            maxTokens: 4096,
            temperature: 0.2,
            system: "You are a security threat modeling expert. Respond with ONLY valid JSON, no markdown fences.",
            messages: [{ role: "user", content: prompt }],
            tools: [],
        });

        if (response.text) {
            // Strip markdown code fences if present
            let rawText = response.text
                .replace(/```json\s*/gi, "")
                .replace(/```\s*/g, "")
                .trim();

            // Extract JSON using bracket-matching (not greedy regex)
            const startIdx = rawText.indexOf("{");
            if (startIdx >= 0) {
                let depth = 0;
                let endIdx = -1;
                for (let i = startIdx; i < rawText.length; i++) {
                    if (rawText[i] === "{") depth++;
                    else if (rawText[i] === "}") {
                        depth--;
                        if (depth === 0) { endIdx = i; break; }
                    }
                }

                if (endIdx > startIdx) {
                    let jsonStr = rawText.slice(startIdx, endIdx + 1);

                    // Fix common LLM JSON mistakes: trailing commas before } or ]
                    jsonStr = jsonStr.replace(/,\s*([}\]])/g, "$1");

                    try {
                        const parsed = JSON.parse(jsonStr);
                        logger.info(`✅ Step 5 complete: ${parsed.stride?.length || 0} STRIDE categories, ${parsed.owaspTop10?.length || 0} OWASP categories, risk=${parsed.riskRating}`);
                        return parsed as ThreatModelOutput;
                    } catch (parseErr: any) {
                        logger.error(`JSON parse failed after extraction: ${parseErr.message}, json length=${jsonStr.length}, snippet: ${jsonStr.slice(0, 200)}...`);
                    }
                } else {
                    logger.error(`Could not find matching closing brace. Raw response length=${rawText.length}`);
                }
            } else {
                logger.error(`No JSON object found in LLM response. Raw: ${rawText.slice(0, 200)}`);
            }
        }
    } catch (err: any) {
        logger.error(`LLM threat mapping failed: ${err.message}`);
    }

    // Fallback empty model
    return {
        stride: [],
        owaspTop10: [],
        riskRating: "UNKNOWN",
        summary: "Threat mapping failed — manual review required.",
    };
}

// =============================================================================
// Step 6: Persistence
// =============================================================================

async function persistResults(payload: DiscoveryPayload, data: {
    passiveUrls: string[];
    activeUrls: string[];
    jsFiles: string[];
    fingerprint: Fingerprint;
    extracted: ExtractedData;
    threatModel: ThreatModelOutput;
}) {
    logger.info("💾 Step 6: Persisting results to PostgreSQL");

    // Verify assessment exists before persisting (avoids FK violation on test payloads)
    const assessment = await prisma.assessment.findUnique({
        where: { id: payload.assessmentId },
        select: { id: true },
    });

    if (!assessment) {
        logger.warn(`⚠️ Assessment ${payload.assessmentId} not found — skipping DB persistence. Discovery results will be returned but not saved.`);
        return;
    }

    const discovery = await prisma.discoveryResult.create({
        data: {
            assessmentId: payload.assessmentId,
            target: payload.target,
            passiveUrls: data.passiveUrls,
            activeUrls: data.activeUrls,
            jsFiles: data.jsFiles,
            technologies: data.fingerprint as any,
            extractedData: data.extracted as any,
        },
    });

    // Create threat model entries
    if (data.threatModel.stride.length > 0) {
        await prisma.threatModel.create({
            data: {
                discoveryId: discovery.id,
                framework: "STRIDE",
                threats: data.threatModel.stride as any,
                riskRating: data.threatModel.riskRating,
                summary: data.threatModel.summary,
            },
        });
    }

    if (data.threatModel.owaspTop10.length > 0) {
        await prisma.threatModel.create({
            data: {
                discoveryId: discovery.id,
                framework: "OWASP_TOP_10",
                threats: data.threatModel.owaspTop10 as any,
                riskRating: data.threatModel.riskRating,
                summary: data.threatModel.summary,
            },
        });
    }

    logger.info(`✅ Step 6 complete: DiscoveryResult ${discovery.id} saved with threat models`);
}

// =============================================================================
// Main Task
// =============================================================================

export const discoveryPipeline = task({
    id: "discovery-pipeline",
    maxDuration: 1800, // 30 min max
    retry: {
        maxAttempts: 2,
        minTimeoutInMs: 5000,
        maxTimeoutInMs: 30000,
        factor: 2,
    },
    run: async (payload: DiscoveryPayload): Promise<DiscoveryOutput> => {
        const maxUrls = payload.maxUrls || 500;
        const targetDomain = payload.target.replace(/^https?:\/\//, "").replace(/[\/:].*$/, "");

        logger.info(`🚀 Discovery Pipeline started for ${payload.target}`);
        metadata.set("pipeline", { step: 0, total: 6, status: "Starting" });

        // =====================================================================
        // Step 1: Passive Discovery + Normalize + Liveness Check
        // =====================================================================
        metadata.set("pipeline", { step: 1, total: 6, status: "Passive Discovery (waymore + gau)" });
        const rawPassiveUrls = await runPassiveDiscovery(payload.target, maxUrls);

        // Normalize passive URLs (strip garbage, validate format)
        const cleanPassive = normalizeAndFilterUrls(rawPassiveUrls, [], [], targetDomain);
        logger.info(`Step 1 normalized: ${rawPassiveUrls.length} raw → ${cleanPassive.all.length} clean passive URLs`);

        // Liveness check: probe clean passive URLs to discard dead ones
        metadata.set("pipeline", { step: 1, total: 6, status: "Checking passive URL liveness..." });
        const livePassiveUrls = await checkUrlLiveness(cleanPassive.all, "passive");
        metadata.set("pipeline", { step: 1, total: 6, status: "Complete", rawPassive: rawPassiveUrls.length, livePassive: livePassiveUrls.length });

        // =====================================================================
        // Step 2: Active Discovery + Merge with Live Passive
        // =====================================================================
        metadata.set("pipeline", { step: 2, total: 6, status: "Active Discovery (curl link extraction)" });
        const activeResult = await runActiveDiscovery(payload.target, maxUrls);

        // Merge: live passive + active → single unified URL set
        const mergedNormalized = normalizeAndFilterUrls(
            livePassiveUrls,
            activeResult.urls,
            activeResult.jsFiles,
            targetDomain
        );

        const urlStats = {
            rawPassive: rawPassiveUrls.length,
            livePassive: livePassiveUrls.length,
            rawActive: activeResult.urls.length,
            totalLive: mergedNormalized.all.length,
            garbageRemoved: mergedNormalized.stats.garbageRemoved,
            duplicatesRemoved: mergedNormalized.stats.duplicatesRemoved,
        };

        metadata.set("pipeline", { step: 2, total: 6, status: "Complete", ...urlStats });
        metadata.set("urlStats", urlStats);
        logger.info(`📊 URL Merge: ${urlStats.rawPassive} raw passive → ${urlStats.livePassive} live → merged with ${urlStats.rawActive} active → ${urlStats.totalLive} unique live URLs`);

        // =====================================================================
        // Step 3: Fingerprinting
        // =====================================================================
        metadata.set("pipeline", { step: 3, total: 6, status: "Fingerprinting (nmap + curl + whatweb)" });
        const fingerprint = await runFingerprinting(payload.target);
        metadata.set("pipeline", { step: 3, total: 6, status: "Complete", tech: fingerprint.technologies, openPorts: fingerprint.openPorts.length });

        // =====================================================================
        // Step 4: Deep Extraction + Build Aggregated Inventory
        // =====================================================================
        metadata.set("pipeline", { step: 4, total: 6, status: "Deep Extraction (Crawl4AI)" });
        const highInterestUrls = identifyHighInterestUrls(mergedNormalized.all);
        const extracted = await runDeepExtraction(payload.target, highInterestUrls, payload.skipDeepExtraction);

        // Build the aggregated discovery inventory
        const authPages = [...new Set([...mergedNormalized.auth, ...extracted.authPages])];
        const apiEndpoints = [...new Set([...mergedNormalized.api, ...extracted.apiEndpoints])];

        const inventory: DiscoveryInventory = {
            liveUrls: mergedNormalized.all,
            parameterized: mergedNormalized.parameterized,
            authPages,
            apiEndpoints,
            forms: extracted.forms,
            parameters: extracted.parameters,
            staticAssets: mergedNormalized.static,
            pages: mergedNormalized.pages,
        };

        metadata.set("pipeline", {
            step: 4, total: 6, status: "Complete",
            liveUrls: inventory.liveUrls.length,
            parameterized: inventory.parameterized.length,
            authPages: inventory.authPages.length,
            apiEndpoints: inventory.apiEndpoints.length,
            forms: inventory.forms.length,
            params: inventory.parameters.length,
        });

        logger.info(`📦 Aggregated Inventory: ${inventory.liveUrls.length} live URLs, ${inventory.parameterized.length} parameterized, ${inventory.authPages.length} auth, ${inventory.apiEndpoints.length} API, ${inventory.forms.length} forms, ${inventory.parameters.length} params`);

        // =====================================================================
        // Step 5: LLM Threat Mapping (uses aggregated inventory)
        // =====================================================================
        metadata.set("pipeline", { step: 5, total: 6, status: "Threat Mapping (STRIDE + OWASP)" });
        const threatModel = await mapToThreatFrameworks(payload.target, {
            passiveUrls: inventory.liveUrls,
            activeUrls: inventory.parameterized,
            fingerprint,
            extracted: {
                forms: inventory.forms,
                apiEndpoints: inventory.apiEndpoints,
                authPages: inventory.authPages,
                parameters: inventory.parameters,
            },
        }, payload);
        metadata.set("pipeline", { step: 5, total: 6, status: "Complete", riskRating: threatModel.riskRating });

        // =====================================================================
        // Step 6: Persistence
        // =====================================================================
        metadata.set("pipeline", { step: 6, total: 6, status: "Saving to database" });
        await persistResults(payload, {
            passiveUrls: inventory.liveUrls,
            activeUrls: inventory.parameterized,
            jsFiles: inventory.staticAssets,
            fingerprint,
            extracted: {
                forms: inventory.forms,
                apiEndpoints: inventory.apiEndpoints,
                authPages: inventory.authPages,
                parameters: inventory.parameters,
            },
            threatModel,
        });
        metadata.set("pipeline", { step: 6, total: 6, status: "Complete" });

        logger.info(`🎉 Discovery Pipeline complete for ${payload.target}`);

        // Build the output
        const output: DiscoveryOutput = {
            liveUrls: inventory.liveUrls,
            jsFiles: inventory.staticAssets,
            fingerprint,
            inventory,
            threatModel,
            urlStats,
        };

        // Log a compact summary for dashboard
        logger.info(`📊 FINAL SUMMARY:
  Target: ${payload.target}
  Raw Passive: ${urlStats.rawPassive} → Live: ${urlStats.livePassive}
  Active: ${urlStats.rawActive}
  Total Live (merged): ${urlStats.totalLive}
  Garbage Removed: ${urlStats.garbageRemoved}
  Duplicates Removed: ${urlStats.duplicatesRemoved}
  ─────────────────────────────────
  Open Ports: ${fingerprint.openPorts.map(p => `${p.port}/${p.service}`).join(", ") || "none"}
  Web Server: ${fingerprint.webserver || "unknown"}
  Technologies: ${fingerprint.technologies.join(", ") || "none"}
  Security Headers: ${Object.keys(fingerprint.securityHeaders).join(", ") || "NONE"}
  ─────────────────────────────────
  Parameterized URLs: ${inventory.parameterized.length}
  Auth Pages: ${inventory.authPages.join(", ") || "none"}
  API Endpoints: ${inventory.apiEndpoints.join(", ") || "none"}
  Forms: ${inventory.forms.length}
  Parameters: ${inventory.parameters.length}
  ─────────────────────────────────
  Risk Rating: ${threatModel.riskRating}
  STRIDE: ${threatModel.stride.length} categories
  OWASP: ${threatModel.owaspTop10.length} categories
  Summary: ${threatModel.summary}`);

        return output;
    },
});
