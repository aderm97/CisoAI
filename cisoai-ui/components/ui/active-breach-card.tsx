"use client";

import { useState, useEffect } from "react";
import { cn } from "@/lib/utils";
import { SeverityDots } from "./severity-dots";

export interface ActiveBreach {
  title: string;
  description: string;
  severity: number; // 0-5
  cve?: string;
  affectedAsset: string;
  discoveredAt: string;
}

interface ActiveBreachCardProps {
  breach?: ActiveBreach;
  className?: string;
}

const defaultBreach: ActiveBreach = {
  title: "SQL Injection Vulnerability",
  description: "Union-based SQL injection in user authentication endpoint allows database extraction",
  severity: 5,
  cve: "CVE-2024-XXXX",
  affectedAsset: "api.production.com/auth",
  discoveredAt: new Date().toISOString(),
};

export function ActiveBreachCard({ breach = defaultBreach, className }: ActiveBreachCardProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const getSeverityLabel = (severity: number) => {
    if (severity >= 4) return { label: "Critical Exposure", color: "text-siren" };
    if (severity >= 3) return { label: "High Priority", color: "text-amber-500" };
    if (severity >= 2) return { label: "Medium Risk", color: "text-electric" };
    return { label: "Low Severity", color: "text-neon" };
  };

  const { label, color } = getSeverityLabel(breach.severity);

  const timeAgo = (timestamp: string) => {
    if (!mounted) return "..."; // Match server-side initial render or placeholder
    const seconds = Math.floor((Date.now() - new Date(timestamp).getTime()) / 1000);
    if (seconds < 60) return `${seconds}s ago`;
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m ago`;
    const hours = Math.floor(minutes / 60);
    return `${hours}h ago`;
  };

  return (
    <div
      className={cn(
        "bg-card-surface border border-card-border p-6 rounded-sm relative overflow-hidden shadow-2xl transition-all",
        breach.severity >= 4 && "border-siren/50 siren-glow",
        className
      )}
    >
      {/* Precision Grid Overlay */}
      <div className="absolute inset-0 bg-[url('/grid.svg')] opacity-[0.03] pointer-events-none" />

      {/* Animated warning beam for critical */}
      {breach.severity >= 4 && (
        <div className="absolute top-0 left-0 w-full h-[1px] bg-siren animate-scan-fast pointer-events-none" />
      )}

      <div className="relative z-10">
        {/* Header */}
        <div className="flex items-start justify-between mb-6">
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <span className={cn("text-[11px] font-medium tracking-wide", color)}>{label}</span>
              {breach.cve && (
                <span className="text-[9px] text-muted-foreground font-mono font-bold bg-muted/20 px-2 py-0.5 rounded-[1px] border border-card-border">
                  {breach.cve}
                </span>
              )}
            </div>
            <h3 className="text-xl font-bold text-foreground tracking-tight leading-none italic">{breach.title}</h3>
          </div>
          <SeverityDots score={breach.severity} />
        </div>

        {/* Description */}
        <p className="text-sm text-gray-400 leading-relaxed mb-4">{breach.description}</p>

        {/* Details - High Density */}
        <div className="space-y-2 border-t border-card-border pt-4 mt-6">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-muted-foreground/80">Target Asset</span>
            <span className="text-[13px] text-electric font-medium">{breach.affectedAsset}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-muted-foreground/80">Discovered</span>
            <span className="text-[13px] text-foreground font-medium">{timeAgo(breach.discoveredAt)}</span>
          </div>
        </div>

        {/* Action Button */}
        <button
          className={cn(
            "mt-6 w-full py-3 rounded-[1px] font-bold text-[11px] transition-all duration-300",
            breach.severity >= 4
              ? "bg-siren/10 text-siren border border-siren/30 hover:bg-siren/20 hover:border-siren/60"
              : "bg-primary/10 text-primary border border-primary/30 hover:bg-primary/20 hover:border-primary/60"
          )}
        >
          Initialize Response Protocol
        </button>
      </div>
    </div>
  );
}
