"use client";

import {
    Rss,
    MessageSquare,
    Share2,
    Zap,
    Globe,
    Cpu,
    ShieldCheck,
    Search,
    AlertCircle
} from "lucide-react";
import { cn } from "@/lib/utils";
import { motion, AnimatePresence } from "framer-motion";
import { useAssessmentStore } from "@/lib/stores/assessment-store";
import { formatDistanceToNow } from "date-fns";
import { useEffect, useState } from "react";
import { authFetch } from "@/lib/api-client";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";

// TypeScript interface for type safety
interface FeedItem {
    id: string;
    type: string;
    title: string;
    description: string;
    department?: string;
    impact: string;
    createdAt: string;
}

const getFeedIcon = (type: string) => {
    switch (type.toUpperCase()) {
        case "DISCOVERY": return Globe;
        case "INTELLIGENCE": return Search;
        case "REMEDIATION": return ShieldCheck;
        case "SCAN": return Zap;
        default: return AlertCircle;
    }
};

const getFeedColor = (type: string) => {
    switch (type.toUpperCase()) {
        case "DISCOVERY": return "text-primary";
        case "INTELLIGENCE": return "text-amber";
        case "REMEDIATION": return "text-emerald";
        case "SCAN": return "text-blue-400";
        default: return "text-muted-foreground";
    }
};

const getFeedBg = (type: string) => {
    switch (type.toUpperCase()) {
        case "DISCOVERY": return "bg-primary/10";
        case "INTELLIGENCE": return "bg-amber/10";
        case "REMEDIATION": return "bg-emerald/10";
        case "SCAN": return "bg-blue-400/10";
        default: return "bg-muted/10";
    }
};

export function SecurityFeed() {
    const { feedItems, setFeedItems } = useAssessmentStore();
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        setLoading(true);
        authFetch('/api/feed', { waitForSession: false })
            .then(res => res.json())
            .then(data => setFeedItems(data))
            .catch(err => console.error("Failed to fetch feed:", err))
            .finally(() => setLoading(false));
    }, [setFeedItems]);

    // If no items, show a placeholder or the last few mocked ones for aesthetics
    const displayItems = feedItems.length > 0 ? feedItems : [];

    return (
        <div className="flex flex-col h-full glass rounded-2xl overflow-hidden">
            <div className="p-6 border-b border-border/50 flex items-center justify-between bg-muted/10">
                <div className="flex items-center gap-3">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/20 text-primary shadow-inner">
                        <Rss className="h-4 w-4" />
                    </div>
                    <div>
                        <h3 className="text-sm font-bold text-foreground leading-none">Global Security Feed</h3>
                        <p className="text-[11px] text-muted-foreground font-medium mt-1">Inter-departmental live logic</p>
                    </div>
                </div>
                <div className="flex h-2 w-2 rounded-full bg-emerald animate-pulse shadow-[0_0_8px_rgba(16,185,129,0.5)]" />
            </div>

            <div className="flex-1 overflow-y-auto scrollbar-hidden p-4 space-y-4" aria-busy={loading} aria-label="Security feed">
                <AnimatePresence initial={false}>
                    {loading ? (
                        // Skeleton loading state
                        [...Array(4)].map((_, i) => (
                            <div key={i} className="p-4 rounded-xl border border-border/50 bg-muted/5 animate-pulse">
                                <div className="flex gap-4">
                                    <div className="flex h-10 w-10 shrink-0 rounded-lg bg-muted" />
                                    <div className="flex-1 space-y-2">
                                        <div className="flex items-center justify-between">
                                            <div className="h-3 w-16 bg-muted rounded" />
                                            <div className="h-3 w-12 bg-muted rounded" />
                                        </div>
                                        <div className="h-4 w-3/4 bg-muted rounded" />
                                        <div className="h-3 w-full bg-muted rounded" />
                                        <div className="flex items-center gap-4 pt-2">
                                            <div className="h-3 w-8 bg-muted rounded" />
                                            <div className="h-3 w-12 bg-muted rounded" />
                                            <div className="ml-auto h-4 w-16 bg-muted rounded" />
                                        </div>
                                    </div>
                                </div>
                            </div>
                        ))
                    ) : displayItems.length === 0 ? (
                        <div className="h-full flex flex-col items-center justify-center text-center p-8 opacity-50">
                            <AlertCircle className="h-8 w-8 text-muted-foreground mb-2" />
                            <p className="text-xs font-bold text-muted-foreground">Waiting for Live Feed...</p>
                            <p className="text-[10px] text-muted-foreground mt-1">Start an assessment to see activity</p>
                        </div>
                    ) : (
                        displayItems.map((item) => {
                            const Icon = getFeedIcon(item.type);
                            const color = getFeedColor(item.type);
                            const bgColor = getFeedBg(item.type);

                            return (
                                <motion.div
                                    key={item.id}
                                    initial={{ opacity: 0, scale: 0.95, y: -10 }}
                                    animate={{ opacity: 1, scale: 1, y: 0 }}
                                    exit={{ opacity: 0, scale: 0.95 }}
                                    className="p-4 rounded-xl border border-border/50 bg-muted/5 hover:bg-muted/10 transition-all cursor-pointer group"
                                >
                                    <div className="flex gap-4">
                                        <div className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-lg shadow-inner", bgColor, color)}>
                                            <Icon className="h-5 w-5" />
                                        </div>
                                        <div className="flex-1 space-y-1">
                                            <div className="flex items-center justify-between">
                                                <span className={cn("text-[11px] font-bold", color)}>
                                                    {item.department || "System"}
                                                </span>
                                                <span className="text-[10px] text-muted-foreground font-medium">
                                                    {formatDistanceToNow(new Date(item.createdAt), { addSuffix: true })}
                                                </span>
                                            </div>
                                            <h4 className="text-sm font-bold text-foreground group-hover:text-primary transition-colors">{item.title}</h4>
                                            <p className="text-xs text-muted-foreground leading-relaxed line-clamp-2">
                                                {item.description}
                                            </p>

                                            <div className="flex items-center gap-4 pt-2">
                                                <div className="flex items-center gap-1 text-[10px] text-muted-foreground font-bold hover:text-foreground transition-colors">
                                                    <MessageSquare className="h-3 w-3" />
                                                    <span>0</span>
                                                </div>
                                                <div className="flex items-center gap-1 text-[10px] text-muted-foreground font-bold hover:text-foreground transition-colors">
                                                    <Share2 className="h-3 w-3" />
                                                    <span>Pivot</span>
                                                </div>
                                                <div className={cn(
                                                    "ml-auto text-[9px] font-black px-1.5 py-0.5 rounded border",
                                                    item.impact === "CRITICAL" ? "border-crimson/30 bg-crimson/10 text-crimson" :
                                                        item.impact === "HIGH" ? "border-amber/30 bg-amber/10 text-amber" :
                                                            "border-primary/30 bg-primary/10 text-primary"
                                                )}>
                                                    {item.impact}
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                </motion.div>
                            );
                        })
                    )}
                </AnimatePresence>
            </div>

            <div className="p-3 bg-muted/10 border-t border-border/50">
                <button className="w-full py-2 rounded-lg bg-primary/10 border border-primary/30 text-[10px] font-bold text-primary hover:bg-primary/20 transition-all">
                    View All Intelligence
                </button>
            </div>
        </div>
    );
}
