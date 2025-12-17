/**
 * useAssessmentStream - SSE connection hook for real-time assessment updates
 */

"use client";

import { useEffect, useRef, useCallback } from "react";
import { useAssessmentStore } from "@/lib/stores/assessment-store";
import { apiClient } from "@/lib/api/client";

interface UseAssessmentStreamOptions {
    onComplete?: () => void;
    onError?: (error: string) => void;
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
        setConnected,
        setExecuting,
        setError,
        handlePhaseStarted,
        handlePhaseCompleted,
        handleTaskStarted,
        handleTaskCompleted,
        handleFindingDiscovered,
        handleApprovalRequired,
        handleAssessmentCompleted,
        addLog,
        reset,
    } = store;

    // Connect to SSE stream
    const connect = useCallback(() => {
        if (!planId) return;
        if (eventSourceRef.current) {
            eventSourceRef.current.close();
        }

        const eventSource = new EventSource(
            `${process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001"}/api/assessment/execute/${planId}`
        );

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
        eventSource.addEventListener("assessment:started", (e) => {
            addLog("info", "Assessment execution started");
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
            const data = e.data ? JSON.parse(e.data) : { message: "Unknown error" };
            setError(data.message);
            addLog("error", data.message);
            eventSource.close();
            setConnected(false);
            setExecuting(false);
            options.onError?.(data.message);
        });

        eventSourceRef.current = eventSource;
    }, [planId, options]);

    // Disconnect
    const disconnect = useCallback(() => {
        if (eventSourceRef.current) {
            eventSourceRef.current.close();
            eventSourceRef.current = null;
        }
        setConnected(false);
        setExecuting(false);
    }, []);

    // Cleanup on unmount
    useEffect(() => {
        return () => {
            if (eventSourceRef.current) {
                eventSourceRef.current.close();
            }
        };
    }, []);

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
        submitApproval,
        reset,
    };
}
