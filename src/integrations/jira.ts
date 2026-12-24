import { IntegrationProvider, IntegrationConfig, TicketResult } from "./types.js";
import { logger } from "../lib/logger.js";

export class JiraProvider implements IntegrationProvider {
    name: "JIRA" = "JIRA";
    private config: IntegrationConfig;

    constructor(config: IntegrationConfig) {
        this.config = config;
    }

    private getAuthHeader(): string {
        const credentials = Buffer.from(`${this.config.email}:${this.config.apiToken}`).toString('base64');
        return `Basic ${credentials}`;
    }

    async validateConfig(config: IntegrationConfig): Promise<boolean> {
        try {
            // Check current user or project to validate creds
            const res = await fetch(`${config.url}/rest/api/3/myself`, {
                headers: {
                    "Authorization": `Basic ${Buffer.from(`${config.email}:${config.apiToken}`).toString('base64')}`,
                    "Accept": "application/json"
                }
            });
            return res.ok;
        } catch (err) {
            logger.error({ err }, "Jira validation failed");
            return false;
        }
    }

    async createTicket(title: string, description: string, severity: string, _evidence?: any): Promise<TicketResult> {
        try {
            const body = {
                fields: {
                    project: {
                        key: this.config.projectKey
                    },
                    summary: `[TYGR] ${severity}: ${title}`,
                    description: {
                        type: "doc",
                        version: 1,
                        content: [
                            {
                                type: "paragraph",
                                content: [
                                    {
                                        type: "text",
                                        text: description
                                    }
                                ]
                            }
                        ]
                    },
                    issuetype: {
                        name: "Bug"
                    },
                    priority: {
                        name: this.mapSeverity(severity)
                    }
                }
            };

            const res = await fetch(`${this.config.url}/rest/api/3/issue`, {
                method: "POST",
                headers: {
                    "Authorization": this.getAuthHeader(),
                    "Accept": "application/json",
                    "Content-Type": "application/json"
                },
                body: JSON.stringify(body)
            });

            if (!res.ok) {
                const text = await res.text();
                throw new Error(`Jira API Error: ${res.status} ${text}`);
            }

            const data = await res.json() as { id: string; key: string };

            return {
                id: data.id,
                key: data.key,
                url: `${this.config.url}/browse/${data.key}`
            };

        } catch (err) {
            logger.error({ err }, "Failed to create Jira ticket");
            throw err;
        }
    }

    private mapSeverity(severity: string): string {
        switch (severity.toUpperCase()) {
            case "CRITICAL": return "Highest";
            case "HIGH": return "High";
            case "MEDIUM": return "Medium";
            case "LOW": return "Low";
            default: return "Lowest";
        }
    }
}



