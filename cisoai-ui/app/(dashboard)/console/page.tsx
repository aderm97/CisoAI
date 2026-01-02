"use client";

import { useState, useEffect } from "react";
import { WebCLI } from "@/components/dashboard/web-cli";
import { Terminal, Cpu } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { cn } from "@/lib/utils";

export default function ConsolePage() {
    const [mode, setMode] = useState<"intel" | "shell">("intel");
    const [isShellUp, setIsShellUp] = useState<boolean | null>(null);

    useEffect(() => {
        const checkShell = async () => {
            try {
                // Short timeout to check if port 8080 is reachable
                const res = await fetch("http://localhost:8080", { mode: 'no-cors' });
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
        <div className="h-full flex flex-col space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-1000">
            {/* War Room Header */}
            <div className="flex items-center justify-between">
                <div>
                    <h1 className="text-4xl font-black text-foreground tracking-tight">
                        {mode === "intel" ? "INTELLIGENCE CORE" : "NEURAL LINK SHELL"}
                    </h1>
                    <p className="text-gray-500 font-medium uppercase text-[10px] tracking-[0.2em] mt-2 flex items-center gap-2">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#B7E4C7] animate-pulse" />
                        {mode === "intel" ? "Direct Access to Security Orchestrator" : "Real-time System Terminal"}
                    </p>
                </div>
                <div className="flex items-center gap-3 war-room-card p-1.5">
                    <button
                        onClick={() => setMode("intel")}
                        className={`px-5 py-2.5 rounded-xl text-xs font-bold uppercase tracking-widest transition-all duration-300 flex items-center gap-2 ${mode === "intel"
                            ? "bg-[#C3C4FF]/10 text-[#C3C4FF] border border-[#C3C4FF]/30 lilac-glow"
                            : "text-gray-500 hover:text-gray-300"
                            }`}
                    >
                        <Cpu className="h-3.5 w-3.5" />
                        Intel
                    </button>
                    <button
                        onClick={() => setMode("shell")}
                        className={`px-5 py-2.5 rounded-xl text-xs font-bold uppercase tracking-widest transition-all duration-300 flex items-center gap-2 ${mode === "shell"
                            ? "bg-[#FF8B8B]/10 text-[#FF8B8B] border border-[#FF8B8B]/30 coral-glow"
                            : "text-gray-500 hover:text-gray-300"
                            }`}
                    >
                        <Terminal className="h-3.5 w-3.5" />
                        Shell
                    </button>
                </div>
            </div>

            {/* Terminal Display */}
            <div className="flex-1 min-h-0">
                {mode === "intel" ? (
                    <WebCLI />
                ) : (
                    <div className="h-full rounded-2xl overflow-hidden war-room-card relative group">
                        {isShellUp === false ? (
                            <div className="w-full h-full flex flex-col items-center justify-center bg-black/80 p-8 text-center">
                                <Terminal className="h-16 w-16 text-[#FF8B8B] mb-6 animate-pulse" />
                                <h2 className="text-2xl font-bold text-[#FF8B8B] mb-2 uppercase tracking-tighter">Neural Link Offline</h2>
                                <p className="text-gray-400 max-w-md text-sm leading-relaxed mb-6">
                                    The secure Ubuntu shell requires the TYGR Docker stack to be running. Docker appears to be unreachable or unavailable.
                                </p>
                                <div className="flex flex-col gap-3 w-full max-w-xs">
                                    <div className="p-4 bg-muted/20 border border-white/5 rounded-xl text-left font-mono text-[10px] text-gray-500">
                                        $ npm run infra:up
                                    </div>
                                    <button
                                        onClick={() => setMode("intel")}
                                        className="py-3 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl text-xs font-bold uppercase transition-all"
                                    >
                                        Use Intelligence Core (Resilient)
                                    </button>
                                </div>
                            </div>
                        ) : (
                            <iframe
                                src="http://localhost:8080"
                                className="w-full h-full border-none bg-black"
                                title="War Room Neural Link Shell"
                            />
                        )}
                        <AnimatePresence>
                            {isShellUp && (
                                <motion.div
                                    initial={{ opacity: 0 }}
                                    animate={{ opacity: 1 }}
                                    exit={{ opacity: 0 }}
                                    className="absolute top-5 right-5 pointer-events-none group-hover:opacity-100 transition-opacity"
                                >
                                    <div className="war-room-card px-3 py-1.5 backdrop-blur-xl border-[#B7E4C7]/30">
                                        <span className="text-[9px] font-bold text-[#B7E4C7] uppercase tracking-wider flex items-center gap-1.5">
                                            <span className="w-1.5 h-1.5 rounded-full bg-[#B7E4C7] animate-pulse" />
                                            Neural Tunnel Operational
                                        </span>
                                    </div>
                                </motion.div>
                            )}
                        </AnimatePresence>
                    </div>
                )}
            </div>

            {/* System Status Cards */}
            <div className="grid grid-cols-4 gap-4">
                <div className="war-room-card p-5 border-[#B7E4C7]/20 hover:border-[#B7E4C7]/40 transition-all duration-300 group">
                    <p className="text-[10px] font-black text-[#B7E4C7] uppercase tracking-widest mb-2 group-hover:animate-pulse">
                        Neural Link
                    </p>
                    <p className={cn(
                        "text-xl font-bold tracking-tight",
                        isShellUp ? "text-[#B7E4C7]" : "text-[#FF8B8B]"
                    )}>
                        {isShellUp === null ? "CHECKING..." : isShellUp ? "ONLINE" : "OFFLINE"}
                    </p>
                </div>
                <div className="war-room-card p-5 border-[#C3C4FF]/20 hover:border-[#C3C4FF]/40 transition-all duration-300 group">
                    <p className="text-[10px] font-black text-[#C3C4FF] uppercase tracking-widest mb-2 group-hover:animate-pulse">
                        PubSub Broker
                    </p>
                    <p className="text-xl font-bold tracking-tight text-gray-200">CONNECTED</p>
                </div>
                <div className="war-room-card p-5 border-[#f59e0b]/20 hover:border-[#f59e0b]/40 transition-all duration-300 group">
                    <p className="text-[10px] font-black text-[#f59e0b] uppercase tracking-widest mb-2 group-hover:animate-pulse">
                        Stream Buffer
                    </p>
                    <p className="text-xl font-bold tracking-tight text-gray-200">OPTIMAL</p>
                </div>
                <div className="war-room-card p-5 border-[#FF8B8B]/20 hover:border-[#FF8B8B]/40 transition-all duration-300 group">
                    <p className="text-[10px] font-black text-[#FF8B8B] uppercase tracking-widest mb-2 group-hover:animate-pulse">
                        Threat Intel
                    </p>
                    <p className="text-xl font-bold tracking-tight text-gray-200">SYNC OK</p>
                </div>
            </div>
        </div>
    );
}
