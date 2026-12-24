export interface IntegrationConfig {
    url: string;
    projectKey?: string;
    email?: string; // For Jira Basic Auth
    apiToken: string;
}

export interface TicketResult {
    id: string;
    url: string;
    key: string;
}

export interface IntegrationProvider {
    name: "JIRA" | "SERVICENOW";
    validateConfig(config: IntegrationConfig): Promise<boolean>;
    createTicket(title: string, description: string, severity: string, evidence?: any): Promise<TicketResult>;
}



