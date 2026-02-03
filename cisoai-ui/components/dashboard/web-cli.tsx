"use client";

import { useState, useEffect, useRef } from "react";
import { Terminal as TerminalIcon, Zap, Loader2, List, Bug, Cpu, Clock } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { useConsoleStore } from "@/lib/stores/console-store";
import { cn } from "@/lib/utils";
import { authFetch } from "@/lib/api-client";

export function WebCLI() {
    const [view, setView] = useState<"log" | "findings">("log");
    const [input, setInput] = useState("");
    const [history, setHistory] = useState<string[]>([]);
    const [historyIndex, setHistoryIndex] = useState(-1);
    const [mounted, setMounted] = useState(false);
    const {
        consoleLogs,
        findings,
        isExecuting,
        handleConsoleLog,
        sessionId,
        currentTask,
    } = useConsoleStore();
    const scrollRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        setMounted(true);
    }, []);

    useEffect(() => {
        if (scrollRef.current && view === "log") {
            scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
        }
    }, [consoleLogs, view]);

    const handleCommand = async (e: React.KeyboardEvent) => {
        if (e.key === "Enter" && input.trim()) {
            const cmd = input.trim();
            setInput("");
            setHistory(prev => [cmd, ...prev].slice(0, 50));
            setHistoryIndex(-1);

            // Local clear command
            if (cmd.toLowerCase() === "clear") {
                useConsoleStore.getState().clearLogs();
                return;
            }

            try {
                const res = await authFetch(`/api/assessment/${sessionId || "global"}/command`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        command: cmd,
                        type: "shell"
                    })
                });

                if (!res.ok) throw new Error("Command failed");

                // Note: The UI update will come via SSE "agent:thinking" or confirmation event
            } catch (err) {
                handleConsoleLog({ type: "err", text: "CONNECTION ERROR: Failed to send command" });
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
        { type: "info", text: "CisoAI Security Platform v2.5.0", timestamp: new Date().toISOString() },
        { type: "info", text: "Command center ready: Encrypted tunnel established", timestamp: new Date().toISOString() },
    ];

    const displayLogs = consoleLogs.length > 0 ? consoleLogs : initialLogs;

    return (
        <div className="flex flex-col h-full bg-card-surface rounded-sm border border-card-border shadow-2xl overflow-hidden font-mono text-[11px]">
            {/* Terminal Title Bar */}
            <div className="bg-muted/5 px-6 py-3 flex items-center justify-between border-b border-card-border">
                <div className="flex items-center gap-6">
                    <div className="flex items-center gap-3">
                        <TerminalIcon className="h-4 w-4 text-primary" />
                        <span className="text-xs font-bold text-foreground font-mono italic">
                            Core Ops :: Command Node
                        </span>
                    </div>

                    {/* View Toggles */}
                    <div className="flex bg-black/30 rounded-sm p-1 border border-card-border">
                        <button
                            onClick={() => setView("log")}
                            className={cn("px-4 py-1.5 rounded-sm text-xs font-bold transition-all duration-500 flex items-center gap-2",
                                view === "log" ? "bg-primary/20 text-primary border border-primary/30" : "text-muted-foreground/40 hover:text-muted-foreground")}
                        >
                            <List className="h-3 w-3" /> Exec Log
                        </button>
                        <button
                            onClick={() => setView("findings")}
                            className={cn("px-4 py-1.5 rounded-sm text-xs font-bold transition-all duration-500 flex items-center gap-2",
                                view === "findings" ? "bg-siren/10 text-siren border border-siren/40" : "text-muted-foreground/40 hover:text-muted-foreground")}
                        >
                            <Bug className="h-3 w-3" /> Findings: {findings.length}
                        </button>
                    </div>
                </div>

                <div className="flex items-center gap-6">
                    {isExecuting && (
                        <div className="flex items-center gap-3 px-3 py-1 bg-primary/5 rounded-sm border border-primary/20">
                            <Loader2 className="h-3 w-3 text-primary animate-spin" />
                            <span className="text-[10px] text-primary/70 font-bold">
                                {currentTask || "Processing Nodes"}
                            </span>
                        </div>
                    )}
                    <div className="flex gap-1">
                        <div className="h-1.5 w-4 bg-muted/20 rounded-sm" />
                        <div className="h-1.5 w-4 bg-muted/20 rounded-sm" />
                        <div className="h-1.5 w-4 bg-primary/40 rounded-sm" />
                    </div>
                </div>
            </div>

            {/* Output Area */}
            <div
                ref={scrollRef}
                className="flex-1 p-6 space-y-2 overflow-y-auto scrollbar-thin scrollbar-thumb-card-border"
            >
                <AnimatePresence mode="wait">
                    {view === "log" ? (
                        <div key="log-view" className="space-y-1.5">
                            {displayLogs.map((log, i) => (
                                <motion.div
                                    initial={{ opacity: 0, x: -10 }}
                                    animate={{ opacity: 1, x: 0 }}
                                    key={`${log.timestamp}-${i}`}
                                    className={cn(
                                        "leading-relaxed break-all font-medium",
                                        log.type === "output" ? "text-emerald-400/80" :
                                            log.type === "info" ? "text-primary/70" :
                                                log.type === "err" ? "text-siren" :
                                                    "text-foreground/80"
                                    )}
                                >
                                    {(() => {
                                        let displayText = log.text;
                                        if (typeof log.text === "object" && log.text !== null) {
                                            const result = log.text as any;
                                            displayText = result.stdout || result.stderr || result.error || JSON.stringify(result);
                                        }

                                        return (
                                            <span className="flex gap-4">
                                                <span className="opacity-20 shrink-0 select-none">[{mounted ? new Date(log.timestamp).toLocaleTimeString() : "--:--:--"}]</span>
                                                <span className="opacity-40 shrink-0 select-none">{log.type === 'err' ? '!!' : '>>'}</span>
                                                <span className="flex-1">{displayText}</span>
                                            </span>
                                        );
                                    })()}
                                </motion.div>
                            ))}
                        </div>
                    ) : (
                        <div key="findings-view" className="space-y-4">
                            {findings.length === 0 ? (
                                <div className="flex flex-col items-center justify-center py-20 text-center space-y-4 opacity-20">
                                    <Bug className="h-12 w-12" />
                                    <span className="text-[10px] font-bold tracking-tight">No vulnerabilities identified</span>
                                </div>
                            ) : (
                                findings.map((f, i) => (
                                    <motion.div
                                        initial={{ opacity: 0, y: 10 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        key={f.id}
                                        className="p-5 bg-muted/5 border border-card-border rounded-sm hover:border-primary/40 transition-all duration-500 relative overflow-hidden group"
                                    >
                                        <div className="absolute top-0 right-0 w-16 h-16 bg-gradient-to-bl from-primary/5 to-transparent pointer-events-none" />
                                        <div className="flex justify-between items-start mb-3">
                                            <div className="flex items-center gap-3">
                                                <div className={cn(
                                                    "w-1 h-4",
                                                    f.severity === "CRITICAL" ? "bg-siren shadow-[0_0_10px_var(--siren)]" :
                                                        f.severity === "HIGH" ? "bg-amber-500" : "bg-primary"
                                                )} />
                                                <h4 className="font-bold text-sm text-foreground italic">{f.title}</h4>
                                            </div>
                                            <span className={cn("text-[10px] px-3 py-1 rounded-[1px] font-bold border shadow-sm transition-all duration-500",
                                                f.severity === "CRITICAL" ? "bg-siren/10 border-siren/40 text-siren siren-glow" :
                                                    f.severity === "HIGH" ? "bg-amber-500/10 border-amber-500/40 text-amber-500" :
                                                        "bg-primary/10 border-primary/40 text-primary"
                                            )}>{f.severity}</span>
                                        </div>
                                        <p className="text-muted-foreground/60 text-[11px] leading-relaxed mb-4 max-w-2xl">{f.description}</p>
                                        <div className="flex items-center justify-between border-t border-card-border/50 pt-4">
                                            <div className="flex gap-4 text-[10px] font-medium text-muted-foreground/60 font-mono">
                                                <span className="flex items-center gap-2">
                                                    <Cpu className="h-3 w-3" /> Tool: {f.tool}
                                                </span>
                                                <span className="flex items-center gap-2">
                                                    <Clock className="h-3 w-3" /> {mounted ? new Date(f.createdAt || Date.now()).toLocaleTimeString() : ""}
                                                </span>
                                            </div>
                                            <button
                                                onClick={async (e) => {
                                                    e.stopPropagation();
                                                    try {
                                                        const res = await authFetch(`/api/findings/${f.id}/export`, { method: "POST" });
                                                        if (res.ok) alert("Export successful: Integration synced");
                                                    } catch (err) { console.error(err); }
                                                }}
                                                className="px-6 py-1.5 bg-primary/10 border border-primary/30 text-primary text-xs font-bold rounded-sm hover:bg-primary/20 transition-all duration-500"
                                            >
                                                Export Finding
                                            </button>
                                        </div>
                                    </motion.div>
                                ))
                            )}
                        </div>
                    )}
                </AnimatePresence>
            </div>

            {/* Input Area */}
            <div className="px-6 py-4 bg-muted/5 border-t border-card-border flex items-center gap-4">
                <div className="flex items-center gap-2 px-3 py-1 bg-primary/10 border border-primary/30 rounded-[1px]">
                    <span className="text-[11px] font-bold text-primary italic">Console {">"}</span>
                </div>
                <input
                    className="flex-1 bg-transparent border-none outline-none text-foreground placeholder-muted-foreground/20 font-mono font-bold text-[11px] focus:ring-0"
                    placeholder="Enter command sequence (type 'help' for all protocols)..."
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={handleCommand}
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck="false"
                />
                <Zap className={cn("h-4 w-4 text-muted-foreground/20 transition-all duration-700", isExecuting && "animate-prism-glow text-neon")} />
            </div>
        </div>
    );
}
