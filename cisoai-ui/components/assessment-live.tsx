/**
 * AssessmentLive - Real-time assessment execution component
 * 
 * Shows live streaming assessment with:
 * - Tabbed view for Execution Log / Findings
 * - Live thinking/planning indicators
 * - Real-time task execution status
 * - Approval dialogs
 */

"use client";

import { useEffect, useState, useRef } from "react";
import { useAssessmentStream } from "@/lib/hooks/use-assessment-stream";
import { ExecutionTerminal } from "@/components/assessment/execution-terminal";
import { cn } from "@/lib/utils";
import type { Finding } from "@/types/assessment";
import { type ScanIntensity } from "@/components/ui/scan-intensity-slider";
import {
    Play,
    Pause,
    AlertTriangle,
    StopCircle,
    Terminal,
    Shield,
    Brain,
    Zap,
    Target,
    Search,
    CheckCircle,
    XCircle,
    Loader2,
    ChevronRight,
    Cpu
} from "lucide-react";

interface AssessmentLiveProps {
    planId: string;
    isNew?: boolean;
    isPlayback?: boolean;
    scanIntensity?: ScanIntensity;
    onComplete?: () => void;
}

type TabType = "intel" | "findings";

// Valid tabs for runtime validation (handles legacy 'execution' gracefully)
const VALID_TABS: TabType[] = ["intel", "findings"];

export function AssessmentLive({ planId, isNew = false, isPlayback = false, scanIntensity = "balanced", onComplete }: AssessmentLiveProps) {
    const [mounted, setMounted] = useState(false);
    const [activeTab, setActiveTab] = useState<TabType>("intel");
    const logEndRef = useRef<HTMLDivElement>(null);

    // Runtime guard: Reset invalid tab state (handles legacy 'execution' during deployment)
    const safeActiveTab = VALID_TABS.includes(activeTab) ? activeTab : "intel";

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

    // Auto-scroll handled by Intel Stream component

    // Reset store when planId changes
    useEffect(() => {
        reset();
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

    // Playback Mode: Staggered animation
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

    const displayFindings = isPlayback ? visibleFindings : findings;

    // Get status indicator for log type
    const getLogIcon = (type: string) => {
        switch (type) {
            case "phase":
                return <Brain className="h-4 w-4 text-purple-400" />;
            case "task":
                return <Zap className="h-4 w-4 text-cyan-400" />;
            case "finding":
                return <Shield className="h-4 w-4 text-yellow-400" />;
            case "error":
                return <XCircle className="h-4 w-4 text-red-400" />;
            case "approval":
                return <AlertTriangle className="h-4 w-4 text-orange-400" />;
            case "info":
            default:
                return <ChevronRight className="h-3 w-3 text-gray-500" />;
        }
    };

    // Parse log message for special formatting
    const formatLogMessage = (message: string, type: string) => {
        // Thinking messages
        if (message.includes("[CisoAI-Thinking]") || message.includes("💭")) {
            return (
                <span className="text-purple-300 italic">
                    <Brain className="h-3 w-3 inline mr-1" />
                    {message.replace("[CisoAI-Thinking]", "").replace("💭", "").trim()}
                </span>
            );
        }
        // Intelligence messages
        if (message.includes("[CisoAI-Intelligence]")) {
            return (
                <span className="text-cyan-300">
                    <Zap className="h-3 w-3 inline mr-1" />
                    {message.replace("[CisoAI-Intelligence]", "").trim()}
                </span>
            );
        }
        // Status updates
        if (message.includes("[STATUS]:")) {
            return (
                <span className="text-emerald-300 font-medium">
                    {message.replace("[STATUS]:", "▸").trim()}
                </span>
            );
        }
        // Results/Findings
        if (message.includes("[RESULT]:")) {
            return (
                <span className="text-yellow-300 font-medium">
                    <Target className="h-3 w-3 inline mr-1" />
                    {message.replace("[RESULT]:", "").trim()}
                </span>
            );
        }
        // Phase messages
        if (type === "phase") {
            return <span className="text-blue-300 font-semibold">{message}</span>;
        }
        // COMPLETED messages
        if (message.includes("COMPLETED:")) {
            return (
                <span className="text-green-400">
                    <CheckCircle className="h-3 w-3 inline mr-1" />
                    {message}
                </span>
            );
        }
        return message;
    };

    return (
        <div className="flex flex-col gap-6 h-full animate-in fade-in duration-700">
            {/* Titanium Prism Header */}
            <div className="bg-card-surface border border-card-border p-6 rounded-sm relative overflow-hidden">
                <div className="absolute top-0 left-0 w-full h-[1px] bg-gradient-to-r from-transparent via-primary/30 to-transparent" />
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-6">
                        {/* Status Indicator Bar */}
                        <div className="flex items-center gap-4">
                            <div className={cn(
                                "w-1.5 h-12 transition-all duration-700",
                                isConnected ? "bg-neon shadow-[0_0_15px_var(--neon)]" :
                                    isExecuting ? "bg-amber-500 shadow-[0_0_15px_rgba(245,158,11,0.5)]" :
                                        "bg-muted-foreground/30"
                            )} />
                            <div>
                                <div className="text-xs font-bold flex items-center gap-2">
                                    {isConnected ? (
                                        <span className="text-neon flex items-center gap-2">
                                            <span className="w-1.5 h-1.5 rounded-full bg-neon animate-pulse" />
                                            Op Status: Live Execution
                                        </span>
                                    ) : isExecuting ? (
                                        <span className="text-amber-500">Op Status: Initializing...</span>
                                    ) : (
                                        <span className="text-muted-foreground">Op Status: Standby</span>
                                    )}
                                </div>
                                {currentTask && (
                                    <div className="text-[10px] font-medium text-muted-foreground flex items-center gap-2 mt-1 max-w-[400px] truncate">
                                        <Loader2 className="h-3 w-3 animate-spin text-primary/40" />
                                        Current Node: {currentTask}
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Operational Context Badges */}
                        <div className="flex gap-3">
                            {isPlayback && (
                                <div className="px-3 py-1 bg-amber-500/10 text-amber-500 border border-amber-500/30 text-[10px] font-bold rounded-sm">
                                    Historical Replay
                                </div>
                            )}
                            {pendingApprovals.length > 0 && (
                                <div className="px-3 py-1 bg-siren/10 text-siren border border-siren/40 text-[10px] font-bold rounded-sm siren-glow">
                                    Attention: {pendingApprovals.length} Pending Approval
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Action Matrix */}
                    <div className="flex gap-3">
                        {!isConnected && !isExecuting && !isPlayback && (
                            <button
                                onClick={connect}
                                className="px-6 py-2 text-xs font-bold bg-neon/10 border border-neon/40 text-neon rounded-sm hover:bg-neon/20 transition-all duration-300 neon-glow flex items-center gap-3"
                            >
                                <Play className="h-4 w-4 fill-current" />
                                {executionLogs.length > 0 ? "Resync Stream" : isNew ? "Start Operation" : "Establish Uplink"}
                            </button>
                        )}
                        {isConnected && (
                            <>
                                {currentTask === "PAUSED" ? (
                                    <button
                                        onClick={resume}
                                        className="px-4 py-2 text-xs font-bold bg-neon border border-neon text-background rounded-sm hover:bg-neon/90 transition-all"
                                    >
                                        Resume Op
                                    </button>
                                ) : (
                                    <button
                                        onClick={pause}
                                        className="px-4 py-2 text-xs font-bold bg-amber-500/10 border border-amber-500/40 text-amber-500 rounded-sm hover:bg-amber-500/20 transition-all"
                                    >
                                        Suspend Op
                                    </button>
                                )}
                                <button
                                    onClick={disconnect}
                                    className="px-4 py-2 text-xs font-bold bg-siren/10 border border-siren/40 text-siren rounded-sm hover:bg-siren/20 transition-all"
                                >
                                    Abort Link
                                </button>
                            </>
                        )}
                    </div>
                </div>
            </div>

            {/* Critical Error Notification */}
            {error && (
                <div className="p-4 bg-siren/10 border border-siren/30 rounded-sm text-siren font-medium text-xs siren-glow flex items-center gap-3">
                    <XCircle className="h-4 w-4 shrink-0" />
                    <div>
                        Critical Error: {error}
                    </div>
                </div>
            )}

            {/* Pending Approvals Matrix */}
            {pendingApprovals.length > 0 && (
                <div className="space-y-4">
                    {pendingApprovals.map((approval) => (
                        <div
                            key={approval.id}
                            className="p-6 bg-card-surface border-l-4 border-amber-500 rounded-sm relative overflow-hidden"
                        >
                            <div className="absolute top-0 right-0 w-32 h-32 bg-[url('/caution.png')] opacity-[0.03] pointer-events-none" />
                            <div className="flex items-center justify-between relative z-10">
                                <div>
                                    <h4 className="text-sm font-bold flex items-center gap-3 text-foreground">
                                        <AlertTriangle className="h-4 w-4 text-amber-500" />
                                        Authentication Required: {approval.taskName}
                                    </h4>
                                    <div className="flex gap-6 mt-3">
                                        <p className="text-xs font-medium text-muted-foreground">
                                            Risk Evaluation: <span className="text-amber-500">{approval.risk}</span>
                                        </p>
                                        {approval.details && (
                                            <p className="text-xs font-medium text-muted-foreground/60">Details: {approval.details}</p>
                                        )}
                                    </div>
                                </div>
                                <div className="flex gap-3">
                                    <button
                                        onClick={() => submitApproval(approval.id, false)}
                                        className="px-4 py-2 text-xs font-bold bg-muted/20 border border-card-border text-muted-foreground rounded-sm hover:bg-siren/10 hover:text-siren hover:border-siren/40 transition-all"
                                    >
                                        Deny Op
                                    </button>
                                    <button
                                        onClick={() => submitApproval(approval.id, true)}
                                        className="px-4 py-2 text-xs font-bold bg-neon/10 border border-neon/40 text-neon rounded-sm hover:bg-neon/20 transition-all neon-glow"
                                    >
                                        Authorize Phase
                                    </button>
                                </div>
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {/* Industrial Tab Terminal */}
            <div className="flex border-b border-card-border bg-card-surface/30 px-4">
                <button
                    onClick={() => setActiveTab("intel")}
                    className={`px-6 py-3 text-xs font-bold transition-all relative group ${activeTab === "intel"
                        ? "text-primary"
                        : "text-muted-foreground hover:text-foreground"
                        }`}
                >
                    <div className="flex items-center gap-3">
                        <Terminal className={cn("h-4 w-4", activeTab === "intel" ? "text-primary" : "text-muted-foreground/40")} />
                        Execution Log
                        {isConnected && (
                            <span className="w-1.5 h-1.5 bg-neon rounded-full animate-prism-glow" />
                        )}
                    </div>
                    {activeTab === "intel" && (
                        <div className="absolute bottom-0 left-0 right-0 h-[2px] bg-primary shadow-[0_0_10px_var(--primary)]" />
                    )}
                </button>
                <button
                    onClick={() => setActiveTab("findings")}
                    className={`px-6 py-3 text-xs font-bold transition-all relative group ${activeTab === "findings"
                        ? "text-neon"
                        : "text-muted-foreground hover:text-foreground"
                        }`}
                >
                    <div className="flex items-center gap-3">
                        <Shield className={cn("h-4 w-4", activeTab === "findings" ? "text-neon" : "text-muted-foreground/40")} />
                        Findings Matrix
                        {displayFindings.length > 0 && (
                            <span className="px-2 py-0.5 bg-neon text-background text-[10px] font-bold rounded-[2px] neon-glow">
                                {displayFindings.length}
                            </span>
                        )}
                    </div>
                    {activeTab === "findings" && (
                        <div className="absolute bottom-0 left-0 right-0 h-[2px] bg-neon shadow-[0_0_10px_var(--neon)]" />
                    )}
                </button>
            </div>

            {/* Content Core */}
            <div className="flex-1 min-h-0">
                {safeActiveTab === "intel" && (
                    <div className="bg-card-surface border border-card-border border-t-0 p-0 rounded-sm overflow-hidden h-[600px]">
                        <ExecutionTerminal className="h-full border-none rounded-none" />
                    </div>
                )}


                {safeActiveTab === "findings" && (
                    <div className="bg-card-surface border border-card-border border-t-0 h-[600px] flex flex-col rounded-sm relative overflow-hidden">
                        <div className="absolute inset-0 bg-[url('/grid.svg')] opacity-[0.01] pointer-events-none" />
                        <div className="px-6 py-4 border-b border-card-border flex items-center justify-between bg-card-surface/50 backdrop-blur-sm z-10">
                            <div className="flex items-center gap-3">
                                <Shield className="h-4 w-4 text-neon" />
                                <span className="text-xs font-bold text-foreground italic">Security Vulnerability Registry</span>
                            </div>
                            <div className="flex items-center gap-4">
                                {isReplaying && (
                                    <span className="text-[10px] font-medium text-amber-500 bg-amber-500/10 px-3 py-1 rounded-[1px] border border-amber-500/30 animate-pulse">
                                        Replay Active: {playbackIndex}/{playbackFindings.length}
                                    </span>
                                )}
                                <span className="text-[10px] font-medium text-muted-foreground">{displayFindings.length} Entries Detected</span>
                            </div>
                        </div>
                        <div className="flex-1 overflow-auto p-6 space-y-4 relative z-10 scrollbar-thin scrollbar-thumb-card-border">
                            {displayFindings.length === 0 ? (
                                <div className="flex flex-col items-center justify-center h-full text-muted-foreground/30">
                                    <Shield className="h-20 w-20 mb-6 opacity-10" />
                                    <p className="text-xs font-bold mt-2">
                                        {isPlayback && !playbackComplete
                                            ? "Fetching data records..."
                                            : "Vulnerability registry clear: 0 entries"
                                        }
                                    </p>
                                </div>
                            ) : (
                                displayFindings.map((finding, idx) => (
                                    <FindingCard key={finding.id ?? idx} finding={finding} />
                                ))
                            )}
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}

// Titanium Prism Finding Card
function FindingCard({ finding }: { finding: Finding }) {
    const severityConfig: Record<string, { color: string; bg: string; border: string; glow: string }> = {
        CRITICAL: { color: "text-siren", bg: "bg-siren/10", border: "border-siren/40", glow: "siren-glow" },
        critical: { color: "text-siren", bg: "bg-siren/10", border: "border-siren/40", glow: "siren-glow" },
        HIGH: { color: "text-amber-500", bg: "bg-amber-500/10", border: "border-amber-500/40", glow: "shadow-[0_0_15px_rgba(245,158,11,0.2)]" },
        high: { color: "text-amber-500", bg: "bg-amber-500/10", border: "border-amber-500/40", glow: "shadow-[0_0_15px_rgba(245,158,11,0.2)]" },
        MEDIUM: { color: "text-electric", bg: "bg-electric/10", border: "border-electric/40", glow: "" },
        medium: { color: "text-electric", bg: "bg-electric/10", border: "border-electric/40", glow: "" },
        LOW: { color: "text-neon", bg: "bg-neon/10", border: "border-neon/40", glow: "" },
        low: { color: "text-neon", bg: "bg-neon/10", border: "border-neon/40", glow: "" },
        INFO: { color: "text-muted-foreground", bg: "bg-muted/10", border: "border-card-border", glow: "" },
        info: { color: "text-muted-foreground", bg: "bg-muted/10", border: "border-card-border", glow: "" },
    };

    const config = severityConfig[finding.severity] ?? severityConfig.info;

    return (
        <div className={cn(
            "p-5 rounded-sm border transition-all duration-300 hover:border-primary/50 relative overflow-hidden group bg-card-surface",
            config.border,
            config.glow
        )}>
            <div className="flex items-start gap-5">
                <span className={cn(
                    "px-3 py-1 text-[8px] font-black rounded-[1px] uppercase tracking-[0.2em] border",
                    config.bg, config.color, config.border
                )}>
                    {finding.severity}
                </span>
                <div className="flex-1 min-w-0">
                    <h4 className="text-sm font-bold text-foreground group-hover:text-primary transition-colors">{finding.title}</h4>
                    <p className="text-xs text-muted-foreground mt-2 font-medium line-clamp-2 leading-relaxed">{finding.description}</p>
                    {finding.affectedAsset && (
                        <p className="text-[10px] font-medium text-muted-foreground/60 mt-3 flex items-center gap-2">
                            <Target className="h-3 w-3 text-primary/30" />
                            Node: {finding.affectedAsset}
                        </p>
                    )}
                </div>
            </div>
            {/* Corner Accent */}
            <div className={cn("absolute top-0 right-0 w-8 h-8 opacity-[0.15] rotate-45 translate-x-4 -translate-y-4", config.bg)} />
        </div>
    );
}

export default AssessmentLive;
