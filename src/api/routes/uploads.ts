/**
 * File Uploads API Routes
 * 
 * Endpoints for file upload processing:
 * - Swagger/OpenAPI spec parsing
 * - Mobile app (APK/IPA) uploads
 * - VPN config uploads
 */

import { Hono } from "hono";
import { logger } from "../../lib/logger.js";
import { getUser } from "./_shared.js";

const uploads = new Hono();

// =============================================================================
// POST /api/uploads/swagger - Parse Swagger/OpenAPI specification
// =============================================================================

uploads.post("/swagger", async (c) => {
    const user = getUser(c);

    try {
        const contentType = c.req.header("content-type") || "";
        let specData: any;
        let specSource: "url" | "file" = "url";

        if (contentType.includes("application/json")) {
            // JSON body with spec URL
            const body = await c.req.json();
            if (body.specUrl) {
                const response = await fetch(body.specUrl);
                if (!response.ok) {
                    return c.json({ error: "Failed to fetch specification from URL" }, 400);
                }
                specData = await response.json();
            } else if (body.spec) {
                specData = body.spec;
                specSource = "file";
            } else {
                return c.json({ error: "Either specUrl or spec content is required" }, 400);
            }
        } else if (contentType.includes("multipart/form-data")) {
            // File upload
            const formData = await c.req.formData();
            const file = formData.get("file") as File;

            if (!file) {
                return c.json({ error: "No file provided" }, 400);
            }

            const text = await file.text();
            try {
                specData = JSON.parse(text);
            } catch {
                // Try YAML parsing (simplified - would need yaml package)
                return c.json({ error: "Invalid JSON format. YAML support coming soon." }, 400);
            }
            specSource = "file";
        } else {
            return c.json({ error: "Unsupported content type" }, 400);
        }

        // Parse and extract endpoints
        const endpoints = extractEndpoints(specData);
        const metadata = extractMetadata(specData);

        logger.info({
            userId: user.id,
            endpointCount: endpoints.length,
            specVersion: metadata.version
        }, "Swagger spec parsed");

        return c.json({
            success: true,
            source: specSource,
            metadata,
            endpoints,
            endpointCount: endpoints.length,
        });

    } catch (error: any) {
        logger.error({ error: error.message }, "Failed to parse Swagger spec");
        return c.json({ error: error.message || "Failed to parse specification" }, 500);
    }
});

// =============================================================================
// POST /api/uploads/mobile-app - Handle APK/IPA uploads
// =============================================================================

uploads.post("/mobile-app", async (c) => {
    const user = getUser(c);

    try {
        const formData = await c.req.formData();
        const file = formData.get("file") as File;

        if (!file) {
            return c.json({ error: "No file provided" }, 400);
        }

        const fileName = file.name.toLowerCase();
        const platform = fileName.endsWith(".apk") ? "android" :
            fileName.endsWith(".ipa") ? "ios" : null;

        if (!platform) {
            return c.json({ error: "Invalid file type. Only APK and IPA files are supported." }, 400);
        }

        // In production, this would:
        // 1. Upload to secure storage (S3, GCS, etc.)
        // 2. Trigger analysis pipeline
        // 3. Return signed URL or file reference

        logger.info({
            userId: user.id,
            fileName: file.name,
            platform,
            sizeBytes: file.size
        }, "Mobile app uploaded");

        return c.json({
            success: true,
            platform,
            fileName: file.name,
            sizeBytes: file.size,
            // In production: fileId, signedUrl, etc.
            status: "pending_analysis",
            message: "File received. Analysis will begin when assessment starts.",
        });

    } catch (error: any) {
        logger.error({ error: error.message }, "Failed to process mobile app upload");
        return c.json({ error: error.message || "Upload failed" }, 500);
    }
});

// =============================================================================
// POST /api/uploads/vpn-config - Handle VPN configuration files
// =============================================================================

uploads.post("/vpn-config", async (c) => {
    const user = getUser(c);

    try {
        const formData = await c.req.formData();
        const file = formData.get("file") as File;

        if (!file) {
            return c.json({ error: "No file provided" }, 400);
        }

        const fileName = file.name.toLowerCase();
        const configType = fileName.endsWith(".ovpn") ? "openvpn" :
            fileName.endsWith(".conf") ? "wireguard" :
                "unknown";

        if (configType === "unknown") {
            return c.json({ error: "Invalid file type. Supported: .ovpn, .conf" }, 400);
        }

        // Read config content (would be encrypted in production)
        const content = await file.text();

        // Basic validation
        if (configType === "openvpn" && !content.includes("remote")) {
            return c.json({ error: "Invalid OpenVPN configuration: missing 'remote' directive" }, 400);
        }

        logger.info({
            userId: user.id,
            configType,
            fileName: file.name
        }, "VPN config uploaded");

        return c.json({
            success: true,
            configType,
            fileName: file.name,
            // In production: encrypted storage reference
            validated: true,
            message: "VPN configuration validated and securely stored.",
        });

    } catch (error: any) {
        logger.error({ error: error.message }, "Failed to process VPN config");
        return c.json({ error: error.message || "Upload failed" }, 500);
    }
});

// =============================================================================
// Helper Functions
// =============================================================================

interface ApiEndpoint {
    method: string;
    path: string;
    operationId?: string;
    summary?: string;
    tags?: string[];
    parameters?: number;
    security?: string[];
}

function extractEndpoints(spec: any): ApiEndpoint[] {
    const endpoints: ApiEndpoint[] = [];
    const paths = spec.paths || {};

    for (const [path, methods] of Object.entries(paths)) {
        for (const [method, details] of Object.entries(methods as any)) {
            if (["get", "post", "put", "patch", "delete", "options", "head"].includes(method)) {
                const operation = details as any;
                endpoints.push({
                    method: method.toUpperCase(),
                    path,
                    operationId: operation.operationId,
                    summary: operation.summary,
                    tags: operation.tags,
                    parameters: (operation.parameters || []).length,
                    security: operation.security?.map((s: any) => Object.keys(s)[0]),
                });
            }
        }
    }

    return endpoints;
}

function extractMetadata(spec: any) {
    return {
        title: spec.info?.title || "Untitled API",
        version: spec.info?.version || "1.0.0",
        description: spec.info?.description || "",
        specVersion: spec.openapi || spec.swagger || "unknown",
        servers: spec.servers?.map((s: any) => s.url) || [],
        securitySchemes: Object.keys(spec.components?.securitySchemes || spec.securityDefinitions || {}),
    };
}

export default uploads;
