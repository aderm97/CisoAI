"use client";

import { useState, useEffect, useRef } from "react";
import { Terminal as TerminalIcon, Zap, Loader2 } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { useAssessmentStore } from "@/lib/stores/assessment-store";
import { cn } from "@/lib/utils";

export function WebCLI() {
    const [input, setInput] = useState("");
    const [history, setHistory] = useState<string[]>([]);
    const [historyIndex, setHistoryIndex] = useState(-1);
    const [mounted, setMounted] = useState(false);
    const { consoleLogs, isExecuting, handleConsoleLog, sessionId } = useAssessmentStore();
    const scrollRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        setMounted(true);
    }, []);

    useEffect(() => {
        if (scrollRef.current) {
            scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
        }
    }, [consoleLogs]);

    const handleCommand = async (e: React.KeyboardEvent) => {
        if (e.key === "Enter" && input.trim()) {
            const cmd = input.trim();
            setInput("");
            setHistory(prev => [cmd, ...prev].slice(0, 50));
            setHistoryIndex(-1);

            // Local clear command
            if (cmd.toLowerCase() === "clear") {
                useAssessmentStore.setState({ consoleLogs: [] });
                return;
            }

            // Publish command to UI immediately
            handleConsoleLog({ type: "info", text: `> ${cmd}` });

            try {
                await fetch(`${process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001"}/api/console/command`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        command: cmd,
                        sessionId: sessionId || "global"
                    })
                });
            } catch (err) {
                handleConsoleLog({ type: "err", text: "CONNECTION ERROR: Backend unreachable" });
            }
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            const newIndex = Math.min(historyIndex + 1, history.length - 1);
            if (newIndex >= 0) {
                setHistoryIndex(newIndex);
                setInput(history[newIndex]);
            }
        } else if (e.key === "ArrowDown") {
            e.preventDefault();
            const newIndex = Math.max(historyIndex - 1, -1);
            setHistoryIndex(newIndex);
            setInput(newIndex === -1 ? "" : history[newIndex]);
        }
    };

    const initialLogs = [
        { type: "info", text: "TYGR Security Enterprise v2.5.0-PROD", timestamp: new Date().toISOString() },
        { type: "info", text: "COMMAND_CENTER_READY: ENCRYPTED_TUNNEL_ESTABLISHED", timestamp: new Date().toISOString() },
    ];

    const displayLogs = consoleLogs.length > 0 ? consoleLogs : initialLogs;

    return (
        <div className="flex flex-col h-full bg-black/90 rounded-2xl border border-primary/30 shadow-[0_0_20px_rgba(59,130,246,0.1)] overflow-hidden font-mono text-xs">
            {/* Terminal Title Bar */}
            <div className="bg-muted/30 px-4 py-2 flex items-center justify-between border-b border-white/5">
                <div className="flex items-center gap-2">
                    <TerminalIcon className="h-3.5 w-3.5 text-primary" />
                    <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-widest">Live Security Console</span>
                </div>
                {isExecuting && (
                    <div className="flex items-center gap-2">
                        <Loader2 className="h-3 w-3 text-primary animate-spin" />
                        <span className="text-[9px] text-primary/70 animate-pulse">STREAMING_ACTIVE</span>
                    </div>
                )}
                <div className="flex gap-1.5">
                    <div className="h-2 w-2 rounded-full bg-crimson/50" />
                    <div className="h-2 w-2 rounded-full bg-amber/50" />
                    <div className="h-2 w-2 rounded-full bg-emerald/50" />
                </div>
            </div>

            {/* Output Area */}
            <div
                ref={scrollRef}
                className="flex-1 p-4 space-y-1 overflow-y-auto scrollbar-hidden"
            >
                <AnimatePresence initial={false}>
                    {displayLogs.map((log, i) => (
                        <motion.div
                            initial={{ opacity: 0, x: -5 }}
                            animate={{ opacity: 1, x: 0 }}
                            key={`${log.timestamp}-${i}`}
                            className={cn(
                                "leading-relaxed break-all",
                                log.type === "output" ? "text-emerald/80" :
                                    log.type === "info" ? "text-primary/70" :
                                        log.type === "err" ? "text-crimson" :
                                            "text-foreground"
                            )}
                        >
                            {(() => {
                                // Handle case where log.text is an object (e.g., command result)
                                let displayText = log.text;
                                if (typeof log.text === "object" && log.text !== null) {
                                    const result = log.text as { success?: boolean; stdout?: string; stderr?: string; error?: string };
                                    displayText = result.stdout || result.stderr || result.error || JSON.stringify(result);
                                }

                                if (log.type === "output") {
                                    return (
                                        <span className="flex gap-2">
                                            <span className="opacity-30 shrink-0">[{mounted ? new Date(log.timestamp).toLocaleTimeString() : "--:--:--"}]</span>
                                            <span>{displayText}</span>
                                        </span>
                                    );
                                }
                                return displayText;
                            })()}
                        </motion.div>
                    ))}
                </AnimatePresence>
            </div>

            {/* Input Area */}
            <div className="p-4 bg-muted/10 border-t border-white/5 flex items-center gap-2">
                <span className="text-primary font-bold">tygr-ops$</span>
                <input
                    className="flex-1 bg-transparent border-none outline-none text-foreground placeholder-white/20"
                    placeholder="ENTER COMMAND (type 'help' for options)..."
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={handleCommand}
                />
                <Zap className={cn("h-3 w-3 text-primary/50", isExecuting && "animate-pulse text-primary")} />
            </div>
        </div>
    );
}
