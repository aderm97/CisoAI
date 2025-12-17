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

interface AssessmentLiveProps {
    planId: string;
    onComplete?: () => void;
}

export function AssessmentLive({ planId, onComplete }: AssessmentLiveProps) {
    const [autoStart, setAutoStart] = useState(true);

    const {
        isConnected,
        isExecuting,
        error,
        findings,
        pendingApprovals,
        executionLogs,
        currentPhase,
        currentTask,
        connect,
        disconnect,
        submitApproval,
        reset,
    } = useAssessmentStream(planId, { onComplete });

    // Auto-start execution
    useEffect(() => {
        if (autoStart && planId && !isConnected && !isExecuting) {
            connect();
            setAutoStart(false);
        }
    }, [planId, autoStart, isConnected, isExecuting, connect]);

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
                </div>
                <div className="flex gap-2">
                    {!isConnected && !isExecuting && (
                        <button
                            onClick={connect}
                            className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition"
                        >
                            Start Execution
                        </button>
                    )}
                    {isConnected && (
                        <button
                            onClick={disconnect}
                            className="px-4 py-2 text-sm bg-red-600 text-white rounded-lg hover:bg-red-700 transition"
                        >
                            Stop
                        </button>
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
                    <h3 className="text-sm font-semibold text-yellow-400">
                        ⚠️ Pending Approvals ({pendingApprovals.length})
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
                                        {new Date(log.timestamp).toLocaleTimeString()}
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
                        <h3 className="font-semibold">Findings</h3>
                        <span className="text-sm text-gray-400">{findings.length} found</span>
                    </div>
                    <div className="flex-1 overflow-auto p-4 space-y-2">
                        {findings.length === 0 ? (
                            <p className="text-gray-500">No findings yet...</p>
                        ) : (
                            findings.map((finding, idx) => (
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
