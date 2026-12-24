/**
 * Assessment Form Schema
 * 
 * Zod validation schemas for all 6 assessment categories.
 * Used with React Hook Form for dynamic form rendering.
 */

import { z } from "zod";

// =============================================================================
// Assessment Category Metadata
// =============================================================================

export interface AssessmentCategoryMeta {
    id: AssessmentCategory;
    displayName: string;
    icon: string;
    description: string;
    estimatedDuration: string;
    requiredFields: string[];
    color: string;
}

export type AssessmentCategory =
    | "blackBox"
    | "whiteBox"
    | "apiSecurity"
    | "internal"
    | "sourceCode"
    | "mobile";

export const ASSESSMENT_CATEGORIES: AssessmentCategoryMeta[] = [
    {
        id: "blackBox",
        displayName: "Black Box Testing",
        icon: "🔒",
        description: "External penetration testing without internal knowledge",
        estimatedDuration: "2-4 hours",
        requiredFields: ["target", "scope"],
        color: "#00f2ff",
    },
    {
        id: "whiteBox",
        displayName: "White Box Testing",
        icon: "🔓",
        description: "Authenticated testing with credentials and access",
        estimatedDuration: "4-8 hours",
        requiredFields: ["target", "credentials", "scope"],
        color: "#7c3aed",
    },
    {
        id: "apiSecurity",
        displayName: "API Security",
        icon: "🔌",
        description: "REST/GraphQL API security assessment",
        estimatedDuration: "2-6 hours",
        requiredFields: ["target"],
        color: "#ff9d00",
    },
    {
        id: "internal",
        displayName: "Internal Assessment",
        icon: "🏢",
        description: "Internal network and Active Directory testing",
        estimatedDuration: "8-24 hours",
        requiredFields: ["target", "accessMethod"],
        color: "#ff3e3e",
    },
    {
        id: "sourceCode",
        displayName: "Source Code Review",
        icon: "📝",
        description: "Static code analysis and security review",
        estimatedDuration: "4-12 hours",
        requiredFields: ["repositoryUrl"],
        color: "#00ff9d",
    },
    {
        id: "mobile",
        displayName: "Mobile Application",
        icon: "📱",
        description: "iOS and Android application security testing",
        estimatedDuration: "4-8 hours",
        requiredFields: ["platform"],
        color: "#3b82f6",
    },
];

// =============================================================================
// Base Schemas
// =============================================================================

const dateRangeSchema = z.object({
    start: z.date().optional(),
    end: z.date().optional(),
});

const credentialsSchema = z.object({
    username: z.string().min(1, "Username is required"),
    password: z.string().min(1, "Password is required"),
});

const sshCredentialsSchema = z.object({
    host: z.string().min(1, "SSH host is required"),
    port: z.number().default(22),
    username: z.string().min(1, "SSH username is required"),
    privateKey: z.string().optional(),
    password: z.string().optional(),
});

// =============================================================================
// Category-Specific Schemas
// =============================================================================

export const blackBoxSchema = z.object({
    name: z.string().min(1, "Assessment name is required"),
    target: z.string().min(1, "Target is required"),
    scope: z.array(z.string()).min(1, "At least one scope item is required").or(
        z.string().transform(s => s.split(",").map(x => x.trim()).filter(x => x.length > 0))
    ),
    testingWindow: dateRangeSchema.optional(),
    excludedEndpoints: z.array(z.string()).optional(),
    methodology: z.enum(["PTES", "OWASP", "OSSTMM", "NIST"]).default("PTES"),
    isDemoMode: z.boolean().default(false),
});

export const whiteBoxSchema = z.object({
    name: z.string().min(1, "Assessment name is required"),
    target: z.string().min(1, "Target is required"),
    credentials: credentialsSchema,
    scope: z.array(z.string()).min(1, "At least one scope item is required").or(
        z.string().transform(s => s.split(",").map(x => x.trim()).filter(x => x.length > 0))
    ),
    testingWindow: dateRangeSchema.optional(),
    accessLevel: z.enum(["user", "admin", "superadmin"]).default("user"),
    methodology: z.enum(["PTES", "OWASP", "OSSTMM", "NIST"]).default("PTES"),
    isDemoMode: z.boolean().default(false),
});

export const apiSecuritySchema = z.object({
    name: z.string().min(1, "Assessment name is required"),
    target: z.string().min(1, "Target is required"),
    specType: z.enum(["swagger", "openapi", "graphql", "none"]).default("none"),
    specUrl: z.string().url().optional().or(z.literal("")),
    // specFile handled separately via FormData
    authType: z.enum(["none", "apiKey", "oauth2", "bearer", "basic"]).default("none"),
    apiCredentials: z.record(z.string(), z.string()).optional(),
    rateLimitTest: z.boolean().default(true),
    isDemoMode: z.boolean().default(false),
});

export const internalSchema = z.object({
    name: z.string().min(1, "Assessment name is required"),
    target: z.string().min(1, "Target network/range is required"),
    accessMethod: z.enum(["vpn", "ssh", "agent", "direct"]),
    // VPN config - optional, used when accessMethod is vpn
    vpnConfigType: z.enum(["openvpn", "wireguard", "ipsec"]).optional(),
    // vpnConfigFile handled separately via FormData
    // SSH credentials - optional, used when accessMethod is ssh
    sshCredentials: sshCredentialsSchema.optional(),
    // Target ranges and exclusions
    targetRanges: z.array(z.string()).optional(),
    excludedRanges: z.array(z.string()).optional(),
    adDomain: z.string().optional(),
    isDemoMode: z.boolean().default(false),
});

export const sourceCodeSchema = z.object({
    name: z.string().min(1, "Assessment name is required"),
    repositoryUrl: z.string().url("Must be a valid repository URL"),
    branch: z.string().default("main"),
    accessToken: z.string().optional(),
    language: z.enum(["javascript", "typescript", "python", "java", "go", "csharp", "auto"]).default("auto"),
    sandboxEnabled: z.boolean().default(false),
    focusAreas: z.array(z.enum(["auth", "injection", "crypto", "secrets", "deps", "all"])).default(["all"]),
    isDemoMode: z.boolean().default(false),
});

export const mobileSchema = z.object({
    name: z.string().min(1, "Assessment name is required"),
    platform: z.enum(["ios", "android", "both"]),
    appUrl: z.string().url().optional().or(z.literal("")),
    // appFile (APK/IPA) handled separately via FormData
    bundleId: z.string().optional(),
    testTypes: z.array(z.enum(["static", "dynamic", "network", "storage", "crypto"])).default(["static", "dynamic"]),
    sandboxEnabled: z.boolean().default(false),
    isDemoMode: z.boolean().default(false),
});

// =============================================================================
// Combined Schema Type
// =============================================================================

export const assessmentFormSchemas = {
    blackBox: blackBoxSchema,
    whiteBox: whiteBoxSchema,
    apiSecurity: apiSecuritySchema,
    internal: internalSchema,
    sourceCode: sourceCodeSchema,
    mobile: mobileSchema,
} as const;

export type AssessmentFormData<T extends AssessmentCategory> = z.infer<typeof assessmentFormSchemas[T]>;

// =============================================================================
// Unified Create Assessment Request
// =============================================================================

export interface CreateAssessmentRequest {
    category: AssessmentCategory;
    formData: AssessmentFormData<AssessmentCategory>;
}

// =============================================================================
// Helper Functions
// =============================================================================

export function getCategoryMetadata(category: AssessmentCategory): AssessmentCategoryMeta {
    return ASSESSMENT_CATEGORIES.find(c => c.id === category) ?? ASSESSMENT_CATEGORIES[0];
}

export function getSchemaForCategory(category: AssessmentCategory) {
    return assessmentFormSchemas[category];
}

export function mapCategoryToAssessmentType(category: AssessmentCategory): string {
    const mapping: Record<AssessmentCategory, string> = {
        blackBox: "external-vapt",
        whiteBox: "web-app-pentest",
        apiSecurity: "api-pentest",
        internal: "internal-vapt",
        sourceCode: "code-review",
        mobile: "mobile-pentest",
    };
    return mapping[category];
}
