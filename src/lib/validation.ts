
import { z } from "zod";

/**
 * Common Validation Schemas
 * Used by backend API to validate request bodies
 */

// Assessment Plan Schema
export const AssessmentPlanSchema = z.object({
    type: z.enum([
        "web-app-pentest",
        "api-pentest",
        "external-vapt",
        "internal-vapt",
        "cloud-audit",
        "code-review",
        "mobile-pentest"
    ]).optional(),
    target: z.string().min(1, "Target is required").max(200, "Target too long"),
    name: z.string().max(200).optional(),
    scope: z.array(z.string().max(100)).max(20, "Too many scope items").optional(),
    methodology: z.enum(["OWASP", "NIST", "CUSTOM", "PTES", "OSSTMM"]).optional(),
    priority: z.enum(["speed", "thoroughness", "stealth"]).optional(),
    compliance: z.array(z.string()).optional(),
    constraints: z.array(z.string()).optional(),
});

// CLI Command Schema (Strict for security)
export const CommandSchema = z.object({
    command: z.string()
        .min(1, "Command is required")
        .max(1000, "Command too long")
        // Prevent common injection chars (basic layer, proper sanitization handled by shell exec method)
        .refine((cmd: string) => !cmd.includes("&&") && !cmd.includes(";"), "Chaining commands is not allowed")
        .refine((cmd: string) => !cmd.includes("|"), "Piping commands is not allowed")
});

// Approval Schema
export const ApprovalSchema = z.object({
    approved: z.boolean(),
    reason: z.string().max(500).optional(),
});

export type AssessmentPlanInput = z.infer<typeof AssessmentPlanSchema>;
export type CommandInput = z.infer<typeof CommandSchema>;




