/**
 * AssessmentIntelStream - Intel-style real-time execution stream for assessments
 * 
 * Provides Console-style live updates for assessments with:
 * - Real-time AI thinking/reasoning display
 * - Tool execution with animated indicators
 * - Phase transitions with visual cues
 * - Same dark terminal aesthetic as Console's Intel feed
 */

"use client";

import { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
    Brain,
    Zap,
    Terminal,
    Sparkles,
    Wrench,
    ChevronRight,
    Loader2,
    Clock,
    Lightbulb
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useAssessmentStore, type LiveStreamEntry } from "@/lib/stores/assessment-store";

interface AssessmentIntelStreamProps {
    className?: string;
}

export function AssessmentIntelStream({ className }: AssessmentIntelStreamProps) {
    const scrollRef = useRef<HTMLDivElement>(null);
    const [mounted, setMounted] = useState(false);
    const { liveStream, isExecuting, currentTask } = useAssessmentStore();

    useEffect(() => {
        setMounted(true);
    }, []);

    // Auto-scroll on new entries
    useEffect(() => {
        if (scrollRef.current) {
            scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
        }
    }, [liveStream]);

    // Get icon and styling for each stream entry type
    const getEntryConfig = (type: LiveStreamEntry["type"]) => {
        switch (type) {
            case "thinking":
                return {
                    icon: <Brain className="h-4 w-4" />,
                    color: "text-purple-400",
                    bgColor: "bg-purple-500/10",
                    borderColor: "border-purple-500/30",
                    label: "Thinking",
                };
            case "reasoning":
                return {
                    icon: <Lightbulb className="h-4 w-4" />,
                    color: "text-amber-400",
                    bgColor: "bg-amber-500/10",
                    borderColor: "border-amber-500/30",
                    label: "Reasoning",
                };
            case "tool_call":
                return {
                    icon: <Wrench className="h-4 w-4" />,
                    color: "text-cyan-400",
                    bgColor: "bg-cyan-500/10",
                    borderColor: "border-cyan-500/30",
                    label: "Tool",
                };
            case "tool_output":
                return {
                    icon: <Terminal className="h-4 w-4" />,
                    color: "text-emerald-400",
                    bgColor: "bg-emerald-500/10",
                    borderColor: "border-emerald-500/30",
                    label: "Output",
                };
            case "phase_transition":
                return {
                    icon: <Sparkles className="h-4 w-4" />,
                    color: "text-blue-400",
                    bgColor: "bg-blue-500/10",
                    borderColor: "border-blue-500/30",
                    label: "Phase",
                };
            case "insight":
                return {
                    icon: <Zap className="h-4 w-4" />,
                    color: "text-yellow-400",
                    bgColor: "bg-yellow-500/10",
                    borderColor: "border-yellow-500/30",
                    label: "Insight",
                };
            default:
                return {
                    icon: <ChevronRight className="h-3 w-3" />,
                    color: "text-gray-400",
                    bgColor: "bg-gray-500/10",
                    borderColor: "border-gray-500/20",
                    label: "Info",
                };
        }
    };

    const initialEntries: LiveStreamEntry[] = [
        {
            id: "init-1",
            type: "insight",
            content: "CisoAI Intelligence Core v2.5.0 – Assessment Mode",
            timestamp: new Date().toISOString()
        },
        {
            id: "init-2",
            type: "insight",
            content: "Neural Assessment Engine Ready • Awaiting Execution",
            timestamp: new Date().toISOString()
        },
    ];

    const displayEntries = liveStream.length > 0 ? liveStream : initialEntries;

    return (
        <div className={cn(
            "flex flex-col h-full bg-card-surface rounded-sm border border-card-border shadow-2xl overflow-hidden font-mono text-[11px]",
            className
        )}>
            {/* Industrial Header Bar */}
            <div className="bg-muted/5 px-6 py-3 flex items-center justify-between border-b border-card-border">
                <div className="flex items-center gap-4">
                    <div className="flex items-center gap-3">
                        <div className="p-1 bg-primary/10 rounded-sm">
                            <Brain className="h-4 w-4 text-primary" />
                        </div>
                        <span className="text-xs font-bold text-foreground font-mono italic">
                            Intel Core :: Stream Uplink
                        </span>
                    </div>
                    {isExecuting && (
                        <div className="flex items-center gap-3 px-3 py-1 bg-primary/5 rounded-sm border border-primary/20">
                            <div className="w-1.5 h-1.5 bg-primary rounded-full animate-pulse" />
                            <span className="text-[10px] text-primary/70 font-bold truncate max-w-[200px]">
                                {currentTask || "Processing Nodes"}
                            </span>
                        </div>
                    )}
                </div>
                <div className="flex items-center gap-4">
                    <div className="flex gap-1">
                        <div className="h-1.5 w-4 bg-muted/20 rounded-sm" />
                        <div className="h-1.5 w-4 bg-muted/20 rounded-sm" />
                        <div className="h-1.5 w-4 bg-primary/40 rounded-sm" />
                    </div>
                </div>
            </div>

            {/* Stream Content */}
            <div
                ref={scrollRef}
                className="flex-1 p-4 space-y-2 overflow-y-auto scrollbar-hidden"
            >
                <AnimatePresence mode="popLayout">
                    {displayEntries.map((entry, idx) => {
                        const config = getEntryConfig(entry.type);
                        return (
                            <motion.div
                                key={entry.id}
                                initial={{ opacity: 0, x: -10 }}
                                animate={{ opacity: 1, x: 0 }}
                                exit={{ opacity: 0, x: 10 }}
                                transition={{ duration: 0.2, delay: idx * 0.02 }}
                                className={cn(
                                    "group p-4 rounded-sm border transition-all duration-300 relative overflow-hidden",
                                    config.bgColor,
                                    config.borderColor
                                )}
                            >
                                <div className="absolute top-0 right-0 w-1 h-full bg-current opacity-20" />
                                <div className="flex items-start gap-4">
                                    <span className={cn("shrink-0 mt-0.5", config.color)}>
                                        {entry.type === "thinking" && isExecuting ? (
                                            <Loader2 className="h-4 w-4 animate-spin" />
                                        ) : (
                                            config.icon
                                        )}
                                    </span>
                                    <div className="flex-1 min-w-0">
                                        <div className="flex items-center gap-3 mb-2">
                                            <span className={cn(
                                                "text-[9px] font-bold px-2 py-0.5 rounded-[1px] border",
                                                config.bgColor,
                                                config.color,
                                                config.borderColor
                                            )}>
                                                {config.label}
                                            </span>
                                            {entry.metadata?.toolName && (
                                                <span className="text-[10px] text-muted-foreground/60 font-bold italic font-mono">
                                                    :: {entry.metadata.toolName}
                                                </span>
                                            )}
                                            {entry.metadata?.duration && (
                                                <span className="text-[9px] text-muted-foreground/40 flex items-center gap-1 font-medium">
                                                    <Clock className="h-2 w-2" />
                                                    {(entry.metadata.duration / 1000).toFixed(1)}s Latency
                                                </span>
                                            )}
                                            <span className="text-[9px] text-muted-foreground/30 ml-auto font-medium italic">
                                                Timestamp: {mounted ? new Date(entry.timestamp).toLocaleTimeString() : "--:--:--"}
                                            </span>
                                        </div>
                                        <div className={cn(
                                            "text-[11px] leading-relaxed break-words font-medium",
                                            entry.type === "thinking" ? "italic text-purple-300/80" :
                                                entry.type === "tool_output" ? "font-mono text-emerald-300/90 bg-black/20 p-2 rounded-sm mt-2 border border-emerald-500/10" :
                                                    "text-foreground/80"
                                        )}>
                                            {entry.content}
                                        </div>
                                    </div>
                                </div>
                            </motion.div>
                        );
                    })}
                </AnimatePresence>
            </div>

            {/* Industrial Footer Status Bar */}
            <div className="px-6 py-3 bg-muted/5 border-t border-card-border flex items-center justify-between">
                <div className="flex items-center gap-3">
                    <span className={cn(
                        "w-1.5 h-1.5 rounded-full",
                        isExecuting ? "bg-neon animate-prism-glow" : "bg-muted-foreground/30"
                    )} />
                    <span className="text-[10px] text-muted-foreground/60 font-bold">
                        {isExecuting ? "D Link Established" : "Uplink Standby"}
                    </span>
                </div>
                <span className="text-[10px] text-muted-foreground/60 font-medium">
                    {displayEntries.length} Log Entries
                </span>
            </div>
        </div>
    );
}

export default AssessmentIntelStream;
