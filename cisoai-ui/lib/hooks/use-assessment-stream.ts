/**
 * useAssessmentStream - SSE connection hook for real-time assessment updates
 */

"use client";

import { useEffect, useRef, useCallback } from "react";
import { useAssessmentStore } from "@/lib/stores/assessment-store";

interface UseAssessmentStreamOptions {
    onComplete?: () => void;
    onError?: (error: string) => void;
    scanIntensity?: 'stealth' | 'balanced' | 'aggressive' | 'extreme';
}

export function useAssessmentStream(
    planId: string | null,
    options: UseAssessmentStreamOptions = {}
) {
    const eventSourceRef = useRef<EventSource | null>(null);

    const store = useAssessmentStore();
    const {
        isConnected,
        isExecuting,
        findings,
        pendingApprovals,
        executionLogs,
        currentPhase,
        currentTask,
        error,
        liveStream,
        setConnected,
        setExecuting,
        setError,
        handlePhaseStarted,
        handlePhaseCompleted,
        handleTaskStarted,
        handleTaskCompleted,
        handleFindingDiscovered,
        handleApprovalRequired,
        handleFeedItem,
        handleInitAck,
        handleAssessmentCompleted,
        handleHeartbeat,
        handleSubproblemStarted,
        handleSubproblemCompleted,
        handleProcessingUpdate,
        handleAgentThinking,
        handleAgentToolCall,
        handleAgentToolOutput,
        handleAgentStreaming,
        addLiveStreamEntry,
        setLastHeartbeat,
        addLog,
        reset,
    } = store;

    // Connect to SSE stream
    const connect = useCallback(() => {
        if (!planId) return;

        // Reset state before connecting to prevent finding accumulation on re-sync
        reset();
        if (eventSourceRef.current) {
            eventSourceRef.current.close();
        }

        // Use the Next.js proxy route which adds auth headers from session cookie
        // The proxy is at /api/proxy/... and forwards to the backend
        const url = new URL(`/api/proxy/assessment/execute/${planId}`, window.location.origin);
        if (options.scanIntensity) {
            url.searchParams.append('intensity', options.scanIntensity);
        }

        const eventSource = new EventSource(url.toString());

        eventSource.onopen = () => {
            setConnected(true);
            setExecuting(true);
            setError(null);
            addLog("info", "Connected to assessment stream");
        };

        eventSource.onerror = () => {
            setConnected(false);
            setExecuting(false);
            setError("Connection lost");
            options.onError?.("Connection to server lost");
        };

        // Event handlers
        // Immediate acknowledgment handler
        eventSource.addEventListener("init:ack", (e) => {
            const data = JSON.parse(e.data);
            handleInitAck(data);
        });

        eventSource.addEventListener("assessment:started", (e) => {
            addLog("info", "Assessment execution started");
        });

        // Heartbeat handler to track connection health
        eventSource.addEventListener("heartbeat", (e) => {
            handleHeartbeat(JSON.parse(e.data));
        });

        // Sub-problem decomposition handlers
        eventSource.addEventListener("subproblem:started", (e) => {
            handleSubproblemStarted(JSON.parse(e.data));
        });

        eventSource.addEventListener("subproblem:completed", (e) => {
            handleSubproblemCompleted(JSON.parse(e.data));
        });

        // Processing update handler for real-time status
        eventSource.addEventListener("processing:update", (e) => {
            handleProcessingUpdate(JSON.parse(e.data));
        });

        eventSource.addEventListener("phase:started", (e) => {
            const data = JSON.parse(e.data);
            handlePhaseStarted(data);
        });

        eventSource.addEventListener("phase:completed", (e) => {
            const data = JSON.parse(e.data);
            handlePhaseCompleted(data);
        });

        eventSource.addEventListener("task:started", (e) => {
            const data = JSON.parse(e.data);
            handleTaskStarted(data);
        });

        eventSource.addEventListener("task:completed", (e) => {
            const data = JSON.parse(e.data);
            handleTaskCompleted(data);
        });

        eventSource.addEventListener("finding:discovered", (e) => {
            const finding = JSON.parse(e.data);
            handleFindingDiscovered(finding);
        });

        eventSource.addEventListener("feed:item", (e) => {
            const item = JSON.parse(e.data);
            handleFeedItem(item);
        });

        // Intel stream events - agent thinking/reasoning
        eventSource.addEventListener("agent:thinking", (e) => {
            const data = JSON.parse(e.data);
            handleAgentThinking(data);
        });

        eventSource.addEventListener("agent:tool_call", (e) => {
            const data = JSON.parse(e.data);
            handleAgentToolCall(data);
        });

        eventSource.addEventListener("agent:tool_output", (e) => {
            const data = JSON.parse(e.data);
            handleAgentToolOutput(data);
        });

        eventSource.addEventListener("agent:reasoning", (e) => {
            const data = JSON.parse(e.data);
            addLiveStreamEntry({
                type: "reasoning",
                content: data.message || data.reasoning || "Analyzing...",
            });
        });

        // Agent streaming - real-time text chunks from Claude
        eventSource.addEventListener("agent:streaming", (e) => {
            const data = JSON.parse(e.data);
            handleAgentStreaming(data);
        });

        // Legacy event handlers (deprecated, for backward compatibility during rolling deployments)
        // These map old event names to new handlers - remove in v2.6
        eventSource.addEventListener("task:started", (e) => {
            const data = JSON.parse(e.data);
            // Map legacy task:started to handleTaskStarted for execution log
            handleTaskStarted(data);
        });

        eventSource.addEventListener("task:completed", (e) => {
            const data = JSON.parse(e.data);
            handleTaskCompleted(data);
        });

        eventSource.addEventListener("approval:required", (e) => {
            const data = JSON.parse(e.data);
            handleApprovalRequired({
                id: data.approvalId,
                taskName: data.task?.name ?? "Unknown task",
                risk: data.risk ?? "medium",
                details: data.details ?? "",
                timestamp: new Date().toISOString(),
            });
        });

        eventSource.addEventListener("assessment:completed", (e) => {
            const data = JSON.parse(e.data);
            handleAssessmentCompleted(data);
            eventSource.close();
            setConnected(false);
            options.onComplete?.();
        });

        eventSource.addEventListener("error", (e: any) => {
            // Named 'error' events usually have data. Generic SSE errors (like connection lost)
            // also trigger this listener in some browsers, but without data.
            // We only want to handle explicit error messages from our backend here.
            if (e.data) {
                try {
                    const data = JSON.parse(e.data);
                    // Extract error message from various possible formats
                    let errorMessage = "Execution error";
                    if (typeof data.message === "string") {
                        errorMessage = data.message;
                    } else if (typeof data.error === "string") {
                        errorMessage = data.error;
                    } else if (data.message && typeof data.message === "object") {
                        errorMessage = JSON.stringify(data.message);
                    } else if (data.error && typeof data.error === "object") {
                        errorMessage = JSON.stringify(data.error);
                    }
                    setError(errorMessage);
                    addLog("error", errorMessage);
                } catch (err) {
                    console.error("Failed to parse error event data:", e.data);
                }
            }
            // Generic connection errors are already handled by eventSource.onerror
        });

        eventSourceRef.current = eventSource;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [planId, options.scanIntensity]); // Only depend on planId and scanIntensity, not entire options object

    // Disconnect
    const disconnect = useCallback(() => {
        if (eventSourceRef.current) {
            eventSourceRef.current.close();
            eventSourceRef.current = null;
        }
        setConnected(false);
        setExecuting(false);
    }, [setConnected, setExecuting]);

    // Cleanup on unmount
    useEffect(() => {
        return () => {
            if (eventSourceRef.current) {
                eventSourceRef.current.close();
            }
        };
    }, []);

    // Pause assessment
    const pause = useCallback(async () => {
        if (!planId) return;
        try {
            await fetch(
                `${process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001"}/api/assessment/${planId}/pause`,
                { method: "POST" }
            );
            addLog("info", "Pause command sent to agent");
        } catch (error) {
            addLog("error", `Failed to pause: ${error}`);
        }
    }, [planId, addLog]);

    // Resume assessment
    const resume = useCallback(async () => {
        if (!planId) return;
        try {
            await fetch(
                `${process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001"}/api/assessment/${planId}/resume`,
                { method: "POST" }
            );
            addLog("info", "Resume command sent to agent");
        } catch (error) {
            addLog("error", `Failed to resume: ${error}`);
        }
    }, [planId, addLog]);

    // Submit approval
    const submitApproval = useCallback(
        async (approvalId: string, approved: boolean) => {
            try {
                await fetch(
                    `${process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001"}/api/approval/${approvalId}`,
                    {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ approved }),
                    }
                );
                store.handleApprovalResolved(approvalId);
                addLog("info", `Approval ${approved ? "granted" : "denied"}: ${approvalId}`);
            } catch (error) {
                addLog("error", `Failed to submit approval: ${error}`);
            }
        },
        [store, addLog]
    );

    return {
        // State
        isConnected,
        isExecuting,
        error,
        findings,
        pendingApprovals,
        executionLogs,
        currentPhase,
        currentTask,

        // Actions
        connect,
        disconnect,
        pause,
        resume,
        submitApproval,
        reset,
    };
}


