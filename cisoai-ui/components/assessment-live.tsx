/**
 * AssessmentLive - Real-time assessment execution component
 * 
 * Shows live streaming assessment with:
 * - Phase progress
 * - Task execution logs
 * - Findings list
 * - Approval dialogs
 */

"use client";

import { useEffect, useState } from "react";
import { useAssessmentStream } from "@/lib/hooks/use-assessment-stream";
import type { Finding } from "@/types/assessment";
import { ScanIntensitySlider, type ScanIntensity } from "@/components/ui/scan-intensity-slider";
import { Play, Pause, AlertTriangle, StopCircle } from "lucide-react";

interface AssessmentLiveProps {
    planId: string;
    isNew?: boolean;
    isPlayback?: boolean; // Historical recap mode - shows read-only UI
    scanIntensity?: ScanIntensity; // Intensity passed from parent (create form)
    onComplete?: () => void;
}

export function AssessmentLive({ planId, isNew = false, isPlayback = false, scanIntensity = "balanced", onComplete }: AssessmentLiveProps) {
    const [mounted, setMounted] = useState(false);

    // Playback mode state
    const [playbackFindings, setPlaybackFindings] = useState<Finding[]>([]);
    const [visibleFindings, setVisibleFindings] = useState<Finding[]>([]);
    const [playbackIndex, setPlaybackIndex] = useState(0);
    const [isReplaying, setIsReplaying] = useState(false);
    const [playbackComplete, setPlaybackComplete] = useState(false);

    useEffect(() => {
        setMounted(true);
    }, []);

    const {
        isConnected,
        isExecuting,
        error,
        findings,
        pendingApprovals,
        executionLogs,
        currentTask,
        connect,
        disconnect,
        pause,
        resume,
        submitApproval,
        reset,
    } = useAssessmentStream(planId, {
        onComplete,
        scanIntensity: scanIntensity
    });

    // Reset store when planId changes to prevent data flicker from previous scans
    useEffect(() => {
        reset();
        // Also reset playback state
        setPlaybackFindings([]);
        setVisibleFindings([]);
        setPlaybackIndex(0);
        setIsReplaying(false);
        setPlaybackComplete(false);
    }, [planId, reset]);

    // Playback Mode: Fetch findings when isPlayback is true
    useEffect(() => {
        if (isPlayback && planId) {
            const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";
            fetch(`${API_URL}/api/assessment/${planId}`)
                .then(res => res.json())
                .then(data => {
                    const fetchedFindings = data.findings || [];
                    setPlaybackFindings(fetchedFindings);
                    if (fetchedFindings.length > 0) {
                        setIsReplaying(true);
                    } else {
                        setPlaybackComplete(true);
                    }
                })
                .catch(err => {
                    console.error("Failed to fetch playback findings:", err);
                    setPlaybackComplete(true);
                });
        }
    }, [isPlayback, planId]);

    // Playback Mode: Staggered animation - add one finding every 500ms
    useEffect(() => {
        if (isReplaying && playbackIndex < playbackFindings.length) {
            const timer = setTimeout(() => {
                setVisibleFindings(prev => [...prev, playbackFindings[playbackIndex]]);
                setPlaybackIndex(prev => prev + 1);
            }, 500);
            return () => clearTimeout(timer);
        } else if (isReplaying && playbackIndex >= playbackFindings.length) {
            setIsReplaying(false);
            setPlaybackComplete(true);
        }
    }, [isReplaying, playbackIndex, playbackFindings]);

    // Use playback findings if in playback mode, otherwise use live findings
    const displayFindings = isPlayback ? visibleFindings : findings;

    // NOTE: Auto-start removed - user must click "Start Execution" button

    return (
        <div className="flex flex-col gap-6 h-full">
            {/* Header */}
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                    <div
                        className={`w-3 h-3 rounded-full ${isConnected
                            ? "bg-green-500 animate-pulse"
                            : isExecuting
                                ? "bg-yellow-500"
                                : "bg-gray-400"
                            }`}
                    />
                    <span className="text-sm font-medium">
                        {isConnected
                            ? "Connected - Executing"
                            : isExecuting
                                ? "Processing..."
                                : "Idle"}
                    </span>
                    {currentTask && (
                        <span className="text-sm text-gray-500 truncate max-w-[300px]">
                            → {currentTask}
                        </span>
                    )}
                    {isPlayback && (
                        <div className="px-2 py-0.5 bg-amber-600/20 text-amber-400 rounded text-[10px] font-bold uppercase tracking-wider border border-amber-600/30 animate-pulse">
                            📂 Historical Recap
                        </div>
                    )}
                    {!isPlayback && !isExecuting && !isConnected && executionLogs.some(l => l.message.includes("Historical")) && (
                        <div className="px-2 py-0.5 bg-blue-600/20 text-blue-400 rounded text-[10px] font-bold uppercase tracking-wider border border-blue-600/30">
                            Playback Mode
                        </div>
                    )}
                </div>
                <div className="flex gap-2">
                    {/* Only show connect button if NOT in playback mode or if already connected */}
                    {!isConnected && !isExecuting && !isPlayback && (
                        <button
                            onClick={connect}
                            className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition"
                        >
                            {executionLogs.length > 0 ? "Re-sync Stream" : isNew ? "Start Execution" : "Load History Stream"}
                        </button>
                    )}
                    {isConnected && (
                        <>
                            {currentTask === "PAUSED" ? (
                                <button
                                    onClick={resume}
                                    className="px-4 py-2 text-sm bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 transition flex items-center gap-2 font-bold uppercase tracking-wider"
                                >
                                    <Play className="h-4 w-4 fill-current" /> Resume
                                </button>
                            ) : (
                                <button
                                    onClick={pause}
                                    className="px-4 py-2 text-sm bg-amber-600 text-white rounded-lg hover:bg-amber-700 transition flex items-center gap-2 font-bold uppercase tracking-wider"
                                >
                                    <Pause className="h-4 w-4 fill-current" /> Pause
                                </button>
                            )}
                            <button
                                onClick={disconnect}
                                className="px-4 py-2 text-sm bg-crimson text-white rounded-lg hover:bg-crimson/90 transition flex items-center gap-2 font-bold uppercase tracking-wider"
                            >
                                <StopCircle className="h-4 w-4" /> Stop
                            </button>
                        </>
                    )}
                </div>
            </div>

            {/* Error */}
            {error && (
                <div className="p-4 bg-red-500/10 border border-red-500/20 rounded-lg text-red-400">
                    <strong>Error:</strong> {error}
                </div>
            )}

            {/* Pending Approvals */}
            {pendingApprovals.length > 0 && (
                <div className="space-y-3">
                    <h3 className="text-sm font-bold text-amber flex items-center gap-2 uppercase tracking-widest">
                        <AlertTriangle className="h-4 w-4" /> Pending Approvals ({pendingApprovals.length})
                    </h3>
                    {pendingApprovals.map((approval) => (
                        <div
                            key={approval.id}
                            className="p-4 bg-yellow-500/10 border border-yellow-500/30 rounded-lg"
                        >
                            <div className="flex items-center justify-between">
                                <div>
                                    <h4 className="font-medium">{approval.taskName}</h4>
                                    <p className="text-sm text-gray-400">
                                        Risk: <span className="uppercase font-semibold">{approval.risk}</span>
                                    </p>
                                    {approval.details && (
                                        <p className="text-sm text-gray-500 mt-1">{approval.details}</p>
                                    )}
                                </div>
                                <div className="flex gap-2">
                                    <button
                                        onClick={() => submitApproval(approval.id, false)}
                                        className="px-3 py-1.5 text-sm bg-red-600 text-white rounded hover:bg-red-700"
                                    >
                                        Deny
                                    </button>
                                    <button
                                        onClick={() => submitApproval(approval.id, true)}
                                        className="px-3 py-1.5 text-sm bg-green-600 text-white rounded hover:bg-green-700"
                                    >
                                        Approve
                                    </button>
                                </div>
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {/* Main content */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 flex-1 min-h-0">
                {/* Execution Log */}
                <div className="flex flex-col bg-gray-900/50 rounded-lg border border-gray-800 h-[400px]">
                    <div className="px-4 py-3 border-b border-gray-800">
                        <h3 className="font-semibold">Execution Log</h3>
                    </div>
                    <div className="flex-1 overflow-auto p-4 font-mono text-sm space-y-1">
                        {executionLogs.length === 0 ? (
                            <p className="text-gray-500">Waiting for execution...</p>
                        ) : (
                            executionLogs.map((log) => (
                                <div
                                    key={log.id}
                                    className={`flex gap-2 ${log.type === "error"
                                        ? "text-red-400"
                                        : log.type === "finding"
                                            ? "text-yellow-400"
                                            : log.type === "phase"
                                                ? "text-blue-400"
                                                : log.type === "approval"
                                                    ? "text-orange-400"
                                                    : "text-gray-300"
                                        }`}
                                >
                                    <span className="text-gray-600 shrink-0">
                                        {mounted ? new Date(log.timestamp).toLocaleTimeString() : "--:--:--"}
                                    </span>
                                    <span>{log.message}</span>
                                </div>
                            ))
                        )}
                    </div>
                </div>

                {/* Findings */}
                <div className="flex flex-col bg-gray-900/50 rounded-lg border border-gray-800 h-[400px]">
                    <div className="px-4 py-3 border-b border-gray-800 flex justify-between items-center">
                        <div className="flex items-center gap-2">
                            <h3 className="font-semibold">Findings</h3>
                            {isReplaying && (
                                <span className="text-xs text-amber-400 bg-amber-400/10 px-2 py-0.5 rounded border border-amber-400/30 animate-pulse">
                                    ▶️ Replaying {playbackIndex} of {playbackFindings.length}
                                </span>
                            )}
                            {playbackComplete && isPlayback && (
                                <span className="text-xs text-green-400 bg-green-400/10 px-2 py-0.5 rounded border border-green-400/30">
                                    ✅ Replay Complete
                                </span>
                            )}
                        </div>
                        <span className="text-sm text-gray-400">{displayFindings.length} found</span>
                    </div>
                    <div className="flex-1 overflow-auto p-4 space-y-2">
                        {displayFindings.length === 0 ? (
                            <p className="text-gray-500">
                                {isPlayback && !playbackComplete ? "Loading findings..." : "No findings yet..."}
                            </p>
                        ) : (
                            displayFindings.map((finding, idx) => (
                                <FindingCard key={finding.id ?? idx} finding={finding} />
                            ))
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}

// Finding Card Component
function FindingCard({ finding }: { finding: Finding }) {
    const severityColors: Record<string, string> = {
        critical: "bg-red-600",
        high: "bg-orange-600",
        medium: "bg-yellow-600",
        low: "bg-blue-600",
        info: "bg-gray-600",
    };

    return (
        <div className="p-3 bg-gray-800/50 rounded border border-gray-700">
            <div className="flex items-start gap-2">
                <span
                    className={`px-2 py-0.5 text-xs font-semibold rounded ${severityColors[finding.severity] ?? "bg-gray-600"
                        }`}
                >
                    {finding.severity.toUpperCase()}
                </span>
                <div className="flex-1 min-w-0">
                    <h4 className="font-medium truncate">{finding.title}</h4>
                    <p className="text-sm text-gray-400 line-clamp-2">{finding.description}</p>
                </div>
            </div>
        </div>
    );
}

export default AssessmentLive;
