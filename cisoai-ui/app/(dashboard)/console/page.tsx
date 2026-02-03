"use client";

import { useState, useEffect } from "react";
import { WebCLI } from "@/components/dashboard/web-cli";
import { Terminal, Cpu, Activity } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { cn } from "@/lib/utils";
import { ThreatTicker } from "@/components/ui/threat-ticker";

export default function ConsolePage() {
    const [mode, setMode] = useState<"intel" | "shell">("intel");
    const [isShellUp, setIsShellUp] = useState<boolean | null>(null);
    const [isTickerOpen, setIsTickerOpen] = useState(false);

    useEffect(() => {
        const checkShell = async () => {
            try {
                // Short timeout to check if port 8080 is reachable
                const res = await fetch("http://localhost:8888", { mode: 'no-cors' });
                setIsShellUp(true);
            } catch (e) {
                setIsShellUp(false);
            }
        };
        checkShell();
        const interval = setInterval(checkShell, 10000);
        return () => clearInterval(interval);
    }, []);

    return (
        <div className="h-full flex flex-col space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-1000 p-6 overflow-hidden">
            {/* War Room Header */}
            <div className="flex items-center justify-between shrink-0">
                <div>
                    <h1 className="text-[24px] font-bold text-foreground tracking-tight mb-3">
                        {mode === "intel" ? "AI Assistant" : "Terminal"}
                    </h1>
                </div>
                <div className="flex items-center gap-4">
                    {/* Ticker Toggle */}
                    <button
                        onClick={() => setIsTickerOpen(!isTickerOpen)}
                        className={cn(
                            "px-4 py-2.5 rounded-sm text-[10px] font-bold tracking-tight transition-all duration-500 flex items-center justify-center border",
                            isTickerOpen
                                ? "bg-siren/10 text-siren border-siren/40 siren-glow"
                                : "bg-card-surface border-card-border text-muted-foreground hover:text-foreground"
                        )}
                    >
                        Threat Feed
                    </button>

                    {/* Mode Toggles */}
                    <div className="flex items-center gap-2 bg-muted/5 border border-card-border p-1 rounded-sm">
                        <button
                            onClick={() => setMode("intel")}
                            className={cn(
                                "px-6 py-2.5 rounded-sm text-[10px] font-bold tracking-tight transition-all duration-500 flex items-center justify-center",
                                mode === "intel"
                                    ? "bg-primary/20 text-primary border border-primary/40 lilac-glow"
                                    : "text-muted-foreground/40 hover:text-muted-foreground"
                            )}
                        >
                            Assistant
                        </button>
                        <button
                            onClick={() => setMode("shell")}
                            className={cn(
                                "px-6 py-2.5 rounded-sm text-[10px] font-bold tracking-tight transition-all duration-500 flex items-center justify-center",
                                mode === "shell"
                                    ? "bg-amber-500/10 text-amber-500 border border-amber-500/40 amber-glow"
                                    : "text-muted-foreground/40 hover:text-muted-foreground"
                            )}
                        >
                            Shell
                        </button>
                    </div>
                </div>
            </div>

            {/* Split Pane Content */}
            <div className="flex-1 min-h-0 flex gap-6 overflow-hidden relative">
                {/* Main Terminal Pane */}
                <div className="flex-1 min-w-0 transition-all duration-500 ease-out">
                    {mode === "intel" ? (
                        <WebCLI />
                    ) : (
                        <div className="h-full rounded-sm overflow-hidden bg-card-surface border border-card-border relative group shadow-2xl">
                            {isShellUp === false ? (
                                <div className="w-full h-full flex flex-col items-center justify-center bg-black/80 p-12 text-center relative">
                                    <div className="absolute inset-0 bg-[url('/grain.png')] opacity-5 pointer-events-none" />
                                    <div className="relative mb-8">
                                        <div className="absolute inset-0 bg-siren/10 blur-xl rounded-full animate-pulse" />
                                        <Terminal className="h-20 w-20 text-siren relative z-10" />
                                    </div>
                                    <h2 className="text-3xl font-bold text-siren mb-4 tracking-tight">Terminal Unavailable</h2>
                                    <p className="text-muted-foreground/60 max-w-lg text-[13px] leading-relaxed mb-10">
                                        Unable to connect to terminal.
                                        Ensure the CisoAI container is running.
                                    </p>
                                    <div className="flex flex-col gap-4 w-full max-w-sm">
                                        <div className="p-6 bg-black/50 border border-card-border rounded-sm text-left font-mono text-[10px] text-muted-foreground/40 relative overflow-hidden">
                                            <div className="absolute left-0 top-0 w-1 h-full bg-siren/30" />
                                            $ npm run infra:up
                                            <span className="ml-2 animate-pulse">_</span>
                                        </div>
                                        <button
                                            onClick={() => setMode("intel")}
                                            className="py-4 bg-muted/10 hover:bg-muted/20 border border-card-border rounded-sm text-[10px] font-bold tracking-tight transition-all duration-500 text-muted-foreground hover:text-foreground"
                                        >
                                            Use AI Assistant
                                        </button>
                                    </div>
                                </div>
                            ) : (
                                <iframe
                                    src="http://localhost:8888"
                                    className="w-full h-full border-none bg-black"
                                    title="Terminal"
                                />
                            )}
                        </div>
                    )}
                </div>

                {/* ThreatTicker Side Pane */}
                <AnimatePresence>
                    {isTickerOpen && (
                        <motion.div
                            initial={{ width: 0, opacity: 0, x: 20 }}
                            animate={{ width: 400, opacity: 1, x: 0 }}
                            exit={{ width: 0, opacity: 0, x: 20 }}
                            transition={{ type: "spring", stiffness: 300, damping: 30 }}
                            className="h-full shrink-0"
                        >
                            <div className="h-full border border-card-border rounded-sm bg-card-surface p-1 relative overflow-hidden flex flex-col">
                                <div className="absolute top-0 left-0 w-1 h-full bg-primary/20" />
                                <div className="flex items-center gap-3 px-4 py-3 border-b border-card-border/50 bg-muted/5 mb-1 shrink-0">
                                    <Activity className="h-3 w-3 text-neon animate-pulse" />
                                    <span className="text-[10px] font-bold text-muted-foreground truncate">
                                        Live Threat Feed
                                    </span>
                                </div>
                                <div className="flex-1 overflow-hidden">
                                    <ThreatTicker maxVisible={10} className="border-0 shadow-none bg-transparent p-0 h-full" />
                                </div>
                            </div>
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>
        </div>
    );
}
