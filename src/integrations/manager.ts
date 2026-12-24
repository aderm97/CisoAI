// import { PrismaClient } from "@prisma/client";
import { prisma } from "../core/db.js"; // Use shared instance (mocked/real)
import { IntegrationProvider, IntegrationConfig } from "./types.js";
import { JiraProvider } from "./jira.js";
import { logger } from "../lib/logger.js"; // Fixed import extension
import { decryptJson } from "../cisoai/core/crypto.js";

// const prisma = new PrismaClient(); // REMOVED duplicate instance

export class IntegrationManager {
    static async getProvider(organizationId: string, type: "JIRA" | "SERVICENOW"): Promise<IntegrationProvider | null> {
        const integration = await prisma.integration.findFirst({
            where: {
                organizationId,
                type,
                isEnabled: true
            }
        });

        if (!integration) return null;

        // Decrypt config if it's encrypted, otherwise use as-is (migration path)
        const config = decryptJson(integration.config) as unknown as IntegrationConfig;

        if (type === "JIRA") {
            return new JiraProvider(config);
        }

        // Future: ServiceNow implementation
        return null;
    }

    static async exportFinding(organizationId: string, finding: any): Promise<any> {
        // Try to get enabled providers
        const jira = await this.getProvider(organizationId, "JIRA");

        const results = [];

        if (jira) {
            try {
                const result = await jira.createTicket(
                    finding.title,
                    finding.description || "No description provided",
                    finding.severity,
                    finding.evidence
                );

                logger.info(`Exported finding ${finding.id} to Jira: ${result.key}`);
                results.push({ provider: "JIRA", ...result });
            } catch (err) {
                logger.error({ err }, "Failed to export to Jira");
                results.push({ provider: "JIRA", error: String(err) });
            }
        }

        return results;
    }
}



