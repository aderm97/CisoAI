"use client";

import { AlertTriangle, FileSearch, Shield } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAssessmentStore } from "@/lib/stores/assessment-store";

export function ActivityFeed() {
  const { feedItems } = useAssessmentStore();

  return (
    <div className="flex flex-col h-full bg-card-surface border border-card-border rounded-sm overflow-hidden shadow-2xl relative group">
      {/* Prismatic Top Edge */}
      <div className="absolute top-0 left-0 w-full h-[1px] bg-gradient-to-r from-transparent via-primary/30 to-transparent" />

      <div className="p-6 border-b border-card-border/50 flex flex-col bg-muted/20 relative">
        <h2 className="text-xs font-bold text-foreground leading-none">Live Security Feed</h2>
        <p className="text-[10px] text-muted-foreground/60 font-medium mt-2 flex items-center gap-2">
          <span className="h-1.5 w-1.5 bg-neon animate-pulse rounded-full" />
          Realtime Operational Intel
        </p>
      </div>

      <div className="flex-1 overflow-y-auto scrollbar-titanium divide-y divide-card-border/30">
        {feedItems.length === 0 ? (
          <div className="p-8 text-center text-muted-foreground/40 text-xs font-medium italic">
            No signal detected. Awaiting input.
          </div>
        ) : (
          feedItems.map((activity) => (
            <div key={activity.id} className="flex gap-5 p-5 hover:bg-muted/5 transition-all group overflow-hidden relative">
              <div className={cn("rounded-sm border p-2.5 h-10 w-10 flex items-center justify-center shrink-0 transition-transform group-hover:scale-105 duration-500",
                activity.type === "CRITICAL" ? "bg-siren/10 border-siren/40 text-siren siren-glow" :
                  activity.type === "SCAN" ? "bg-primary/10 border-primary/40 text-primary" :
                    "bg-neon/10 border-neon/40 text-neon"
              )}>
                {activity.type === "CRITICAL" ? <AlertTriangle className="h-5 w-5" /> :
                  activity.type === "SCAN" ? <FileSearch className="h-5 w-5" /> :
                    <Shield className="h-5 w-5" />}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex justify-between items-start mb-1.5">
                  <p className="text-xs font-bold text-foreground truncate group-hover:text-primary transition-colors">
                    {activity.title}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-[9px] text-muted-foreground/30 uppercase font-black font-mono tracking-widest">{activity.department || "SYS INT"}</span>
                  <div className="h-0.5 w-0.5 rounded-full bg-card-border" />
                  <span className="text-[8px] text-muted-foreground/20 font-black font-mono uppercase tracking-tighter">
                    [{new Date(activity.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}]
                  </span>
                </div>
              </div>

              {/* Scanline overlay for active feed items */}
              <div className="absolute inset-0 bg-[url('/scanline.png')] opacity-[0.01] pointer-events-none" />
            </div>
          ))
        )}
      </div>
    </div>
  );
}