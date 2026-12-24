/**
 * CisoAI Event Bus
 * 
 * Simple pub/sub event system for component communication.
 * Used for agent events, tool results, and approval workflows.
 */

// =============================================================================
// Types
// =============================================================================

export interface BusMessage<T = unknown> {
    topic: string;
    data: T;
    timestamp: string;
    sessionId?: string;
}

type Subscriber<T = unknown> = (data: T) => void | Promise<void>;

// =============================================================================
// Event Names
// =============================================================================

export const Events = {
    // Heartbeat / Progress events (keep-alive)
    HEARTBEAT: "heartbeat",
    SUBPROBLEM_STARTED: "subproblem:started",
    SUBPROBLEM_COMPLETED: "subproblem:completed",
    PROCESSING_UPDATE: "processing:update",

    // Agent events
    AGENT_THINKING: "agent:thinking",
    AGENT_STREAMING: "agent:streaming",
    AGENT_TOOL_CALL: "agent:tool_call",
    AGENT_TOOL_OUTPUT: "agent:tool_output",
    AGENT_TOOL_RESULT: "agent:tool_result",
    AGENT_COMPLETE: "agent:complete",
    AGENT_ERROR: "agent:error",

    // Finding events
    FINDING_DISCOVERED: "finding:discovered",
    FINDING_VALIDATED: "finding:validated",

    // Plan events
    PLAN_CREATED: "plan:created",
    PLAN_PHASE_START: "plan:phase_start",
    PLAN_PHASE_COMPLETE: "plan:phase_complete",
    PLAN_COMPLETE: "plan:complete",

    // Approval events
    APPROVAL_REQUIRED: "approval:required",
    APPROVAL_GRANTED: "approval:granted",
    APPROVAL_DENIED: "approval:denied",

    // Session events
    SESSION_CREATED: "session:created",
    SESSION_ENDED: "session:ended",

    // Presence events (for collaborative viewing)
    USER_PRESENCE: "user:presence",
} as const;

export type EventType = typeof Events[keyof typeof Events];

// =============================================================================
// Bus Implementation
// =============================================================================

import { safePublish } from "./db.js";

export namespace Bus {
    const subscribers = new Map<string, Set<Subscriber>>();
    const history: BusMessage[] = [];
    const MAX_HISTORY = 1000;
    const MAX_SUBSCRIBERS = 50;

    /**
     * Initialize the event bus
     */
    export function init(): void {
        subscribers.clear();
        console.log("🚌 Event bus initialized");
    }

    /**
     * Validate event topic
     */
    function isValidEvent(topic: string): boolean {
        // Allow defined events
        if (Object.values(Events).includes(topic as any)) return true;
        // Allow wildcard subscriptions (e.g. agent:*)
        if (topic.endsWith(":*")) return true;

        console.warn(`[BUS] Warning: Unpublished event topic used: ${topic}`);
        return false;
    }

    /**
     * Type guard for BusMessage
     */

    /**
     * Subscribe to a topic
     */
    export function subscribe<T = unknown>(topic: string, handler: Subscriber<T>): () => void {
        isValidEvent(topic);

        if (!subscribers.has(topic)) {
            subscribers.set(topic, new Set());
        }

        const topicSubs = subscribers.get(topic)!;

        if (topicSubs.size >= MAX_SUBSCRIBERS) {
            console.warn(`[BUS] Max subscribers reached for ${topic}. Subscription rejected.`);
            return () => { };
        }

        topicSubs.add(handler as Subscriber);

        // Return unsubscribe function
        return () => {
            subscribers.get(topic)?.delete(handler as Subscriber);
        };
    }

    /**
     * Subscribe to all events for a session
     */
    export function subscribeSession(sessionId: string, handler: Subscriber<BusMessage>): () => void {
        const unsubscribers: (() => void)[] = [];

        // Subscribe to all event types
        for (const eventName of Object.values(Events)) {
            const unsub = subscribe(eventName, (data: unknown) => {
                // Safe check for sessionId
                if (typeof data === 'object' && data !== null && 'sessionId' in data) {
                    const msg = data as { sessionId: string };
                    if (msg.sessionId === sessionId) {
                        try {
                            handler({
                                topic: eventName,
                                data,
                                timestamp: new Date().toISOString(),
                                sessionId,
                            });
                        } catch (err) {
                            console.error(`[BUS] Session subscriber error for ${eventName}:`, err);
                        }
                    }
                }
            });
            unsubscribers.push(unsub);
        }

        return () => unsubscribers.forEach(unsub => unsub());
    }

    /**
     * Publish a message to a topic
     */
    export function publish<T = unknown>(topic: string, data: T): void {
        isValidEvent(topic);

        // Extract sessionId safely
        let sessionId: string | undefined;
        if (typeof data === 'object' && data !== null && 'sessionId' in data) {
            sessionId = (data as any).sessionId;
        }

        const message: BusMessage<T> = {
            topic,
            data,
            timestamp: new Date().toISOString(),
            sessionId,
        };

        // Store in history
        history.push(message as BusMessage);
        if (history.length > MAX_HISTORY) {
            history.shift();
        }

        // Notify subscribers
        const topicSubscribers = subscribers.get(topic);
        if (topicSubscribers) {
            for (const handler of topicSubscribers) {
                try {
                    handler(data);
                } catch (error) {
                    console.error(`[BUS] Handler error for ${topic}:`, error);
                }
            }
        }

        // Bridge to Redis/Local Fallback for UI Visibility (SSE)
        if (message.sessionId) {
            // Non-blocking catch
            safePublish(`session-events:${message.sessionId}`, JSON.stringify(message)).catch(err => {
                console.error("[BUS] Failed to bridge event to pub/sub:", err);
            });
        }

        // Wildcard subscribers (topic:*)
        const parts = topic.split(":");
        if (parts.length > 1) {
            const wildcardTopic = parts[0] + ":*";
            const wildcardSubscribers = subscribers.get(wildcardTopic);
            if (wildcardSubscribers) {
                for (const handler of wildcardSubscribers) {
                    try {
                        handler(data);
                    } catch (error) {
                        console.error(`[BUS] Wildcard handler error for ${wildcardTopic}:`, error);
                    }
                }
            }
        }
    }

    /**
     * Get recent messages for a session
     */
    export function getHistory(sessionId?: string, limit: number = 100): BusMessage[] {
        let messages = history;
        if (sessionId) {
            messages = history.filter(m => m.sessionId === sessionId);
        }
        return messages.slice(-limit);
    }

    /**
     * Wait for a specific event
     */
    export function waitFor<T = unknown>(topic: string, timeout: number = 30000): Promise<T> {
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                unsubscribe();
                reject(new Error(`Timeout waiting for ${topic}`));
            }, timeout);

            const unsubscribe = subscribe<T>(topic, (data) => {
                clearTimeout(timer);
                unsubscribe();
                resolve(data);
            });
        });
    }

    /**
     * Clear all subscriptions and history
     */
    export function reset(): void {
        subscribers.clear();
        history.length = 0;
    }
}

export default Bus;




