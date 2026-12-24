/**
 * CisoAI Permission System
 * 
 * Handles human approval workflows for risky operations.
 * Supports auto-approval thresholds and custom approval handlers.
 */

import { Bus, Events } from "../core/bus.js";

// =============================================================================
// Types
// =============================================================================

export type PermissionMode = "auto" | "manual" | "hybrid";
export type RiskLevel = "low" | "medium" | "high";

export interface PermissionRequest {
    id: string;
    action: string;
    description: string;
    risk: RiskLevel;
    tool?: string;
    args?: Record<string, unknown>;
    target?: string;
    sessionId?: string;
    timestamp: string;
}

export interface PermissionResponse {
    requestId: string;
    approved: boolean;
    reason?: string;
    approvedBy?: string;
    timestamp: string;
}

export interface PermissionConfig {
    mode: PermissionMode;
    autoApproveRisk: RiskLevel | "none";
    timeout: number; // ms
    defaultDeny: boolean;
}

// =============================================================================
// Permission System
// =============================================================================

export namespace Permission {
    let config: PermissionConfig = {
        mode: "hybrid",
        autoApproveRisk: "low",
        timeout: 300000, // 5 minutes
        defaultDeny: true,
    };

    const pendingRequests = new Map<string, {
        request: PermissionRequest;
        resolve: (approved: boolean) => void;
        timer: NodeJS.Timeout;
    }>();

    /**
     * Configure permission settings
     */
    export function configure(options: Partial<PermissionConfig>): void {
        config = { ...config, ...options };
    }

    /**
     * Get current configuration
     */
    export function getConfig(): PermissionConfig {
        return { ...config };
    }

    /**
     * Request permission for an action
     */
    export async function request(req: Omit<PermissionRequest, "id" | "timestamp">): Promise<boolean> {
        const request: PermissionRequest = {
            ...req,
            id: crypto.randomUUID(),
            timestamp: new Date().toISOString(),
        };

        // Check if auto-approve applies
        if (shouldAutoApprove(request.risk)) {
            return true;
        }

        // In manual/hybrid mode, request human approval
        return requestHumanApproval(request);
    }

    /**
     * Check if risk level should be auto-approved
     */
    function shouldAutoApprove(risk: RiskLevel): boolean {
        if (config.mode === "manual") return false;
        if (config.autoApproveRisk === "none") return false;

        const riskOrder: RiskLevel[] = ["low", "medium", "high"];
        const requestRiskIndex = riskOrder.indexOf(risk);
        const configRiskIndex = riskOrder.indexOf(config.autoApproveRisk);

        return requestRiskIndex <= configRiskIndex;
    }

    /**
     * Request human approval
     */
    async function requestHumanApproval(request: PermissionRequest): Promise<boolean> {
        return new Promise((resolve) => {
            // Set timeout for auto-deny
            const timer = setTimeout(() => {
                pendingRequests.delete(request.id);
                resolve(!config.defaultDeny); // If defaultDeny is true, timeout = false
            }, config.timeout);

            // Store pending request
            pendingRequests.set(request.id, { request, resolve, timer });

            // Publish approval required event
            console.log(`🔔 [Permission] Requesting human approval: ${request.id} (${request.action})`);
            Bus.publish(Events.APPROVAL_REQUIRED, request);

            // Also listen for response via bus
            Bus.subscribe<boolean>(`approval:${request.id}`, (approved) => {
                console.log(`✅ [Permission] Received Bus signal for ${request.id}: ${approved ? "APPROVED" : "DENIED"}`);
                clearTimeout(timer);
                pendingRequests.delete(request.id);
                resolve(approved);
            });
        });
    }

    /**
     * Approve a pending request
     */
    export function approve(requestId: string, approvedBy?: string): boolean {
        const pending = pendingRequests.get(requestId);
        if (!pending) return false;

        clearTimeout(pending.timer);
        pendingRequests.delete(requestId);

        const response: PermissionResponse = {
            requestId,
            approved: true,
            approvedBy,
            timestamp: new Date().toISOString(),
        };

        Bus.publish(Events.APPROVAL_GRANTED, response);
        console.log(`✔️ [Permission] Approved: ${requestId} by ${approvedBy}`);
        pending.resolve(true);
        return true;
    }

    /**
     * Deny a pending request
     */
    export function deny(requestId: string, reason?: string): boolean {
        const pending = pendingRequests.get(requestId);
        if (!pending) return false;

        clearTimeout(pending.timer);
        pendingRequests.delete(requestId);

        const response: PermissionResponse = {
            requestId,
            approved: false,
            reason,
            timestamp: new Date().toISOString(),
        };

        Bus.publish(Events.APPROVAL_DENIED, response);
        console.log(`❌ [Permission] Denied: ${requestId}, Reason: ${reason}`);
        pending.resolve(false);
        return true;
    }

    /**
     * Get pending approval requests
     */
    export function getPending(sessionId?: string): PermissionRequest[] {
        const requests: PermissionRequest[] = [];
        for (const { request } of pendingRequests.values()) {
            if (!sessionId || request.sessionId === sessionId) {
                requests.push(request);
            }
        }
        return requests;
    }

    /**
     * Cancel all pending requests for a session
     */
    export function cancelSession(sessionId: string): number {
        let cancelled = 0;
        for (const [id, { request, timer, resolve }] of pendingRequests.entries()) {
            if (request.sessionId === sessionId) {
                clearTimeout(timer);
                pendingRequests.delete(id);
                resolve(false);
                cancelled++;
            }
        }
        return cancelled;
    }
}

export default Permission;




