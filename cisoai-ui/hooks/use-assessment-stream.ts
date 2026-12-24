"use client";

import { useEffect, useRef } from "react";
import { useAssessmentStore } from "@/lib/stores/assessment-store";
import { useConsoleStore } from "@/lib/stores/console-store";

export function useAssessmentStream(planId: string | null) {
    const eventSourceRef = useRef<EventSource | null>(null);

    // Get console store handler separately (Console uses different store)
    const handleConsoleLog = useConsoleStore((state) => state.handleConsoleLog);

    const {
        setConnected,
        setExecuting,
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
        handlePresenceSync,
        handlePresenceUpdate
    } = useAssessmentStore();

    useEffect(() => {
        if (!planId) return;

        console.log(`[Stream] 🔗 Connecting to stream for plan: ${planId}`);
        const streamUrl = `${process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001"}/api/assessment/execute/${planId}`;

        const es = new EventSource(streamUrl);
        eventSourceRef.current = es;

        es.onopen = () => {
            console.log("[Stream] ✅ Connection established");
            setConnected(true);
            setExecuting(true);
        };

        es.onerror = (e) => {
            console.error("[Stream] ❌ Connection error:", e);
            setConnected(false);
            // EventSource auto-reconnects, but we update UI state
        };

        // Event Handlers
        es.addEventListener("init:ack", (e) => {
            try { handleInitAck(JSON.parse(e.data)); } catch (e) { console.error("Parse error", e); }
        });

        es.addEventListener("live:console", (e) => {
            try { handleConsoleLog(JSON.parse(e.data)); } catch (e) { console.error("Parse error", e); }
        });

        es.addEventListener("finding:discovered", (e) => {
            try { handleFindingDiscovered(JSON.parse(e.data)); } catch (e) { console.error("Parse error", e); }
        });

        es.addEventListener("phase:started", (e) => {
            try { handlePhaseStarted(JSON.parse(e.data)); } catch (e) { console.error("Parse error", e); }
        });

        es.addEventListener("phase:completed", (e) => {
            try { handlePhaseCompleted(JSON.parse(e.data)); } catch (e) { console.error("Parse error", e); }
        });

        es.addEventListener("task:started", (e) => {
            try { handleTaskStarted(JSON.parse(e.data)); } catch (e) { console.error("Parse error", e); }
        });

        es.addEventListener("task:completed", (e) => {
            try { handleTaskCompleted(JSON.parse(e.data)); } catch (e) { console.error("Parse error", e); }
        });

        es.addEventListener("approval:required", (e) => {
            try { handleApprovalRequired(JSON.parse(e.data)); } catch (e) { console.error("Parse error", e); }
        });

        es.addEventListener("feed:item", (e) => {
            try { handleFeedItem(JSON.parse(e.data)); } catch (e) { console.error("Parse error", e); }
        });

        es.addEventListener("heartbeat", (e) => {
            try { handleHeartbeat(JSON.parse(e.data)); } catch (e) { console.error("Parse error", e); }
        });

        es.addEventListener("subproblem:started", (e) => {
            try { handleSubproblemStarted(JSON.parse(e.data)); } catch (e) { console.error("Parse error", e); }
        });

        es.addEventListener("subproblem:completed", (e) => {
            try { handleSubproblemCompleted(JSON.parse(e.data)); } catch (e) { console.error("Parse error", e); }
        });

        es.addEventListener("processing:update", (e) => {
            try { handleProcessingUpdate(JSON.parse(e.data)); } catch (e) { console.error("Parse error", e); }
        });

        es.addEventListener("presence:sync", (e) => {
            try { handlePresenceSync(JSON.parse(e.data)); } catch (e) { console.error("Parse error", e); }
        });

        es.addEventListener("presence:update", (e) => {
            try { handlePresenceUpdate(JSON.parse(e.data)); } catch (e) { console.error("Parse error", e); }
        });

        es.addEventListener("assessment:completed", (e) => {
            try {
                handleAssessmentCompleted(JSON.parse(e.data));
                console.log("[Stream] Assessment completed, closing stream.");
                es.close();
                setConnected(false);
            } catch (e) { console.error("Parse error", e); }
        });

        // Cleanup
        return () => {
            console.log("[Stream] 🔌 Disconnecting stream...");
            es.close();
            setConnected(false);
        };
    }, [planId, setConnected, setExecuting, handleConsoleLog]);

    return eventSourceRef.current;
}
