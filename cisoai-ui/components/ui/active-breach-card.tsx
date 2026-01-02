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
    if (severity >= 4) return { label: "CRITICAL", color: "text-[#FF8B8B]" };
    if (severity >= 3) return { label: "HIGH", color: "text-[#f59e0b]" };
    if (severity >= 2) return { label: "MEDIUM", color: "text-[#C3C4FF]" };
    return { label: "LOW", color: "text-[#B7E4C7]" };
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
        "war-room-card p-6 relative overflow-hidden",
        breach.severity >= 4 && "coral-glow",
        className
      )}
    >
      {/* Animated background effect for critical */}
      {breach.severity >= 4 && (
        <div className="absolute inset-0 bg-gradient-to-br from-[#FF8B8B]/5 to-transparent pointer-events-none animate-pulse" />
      )}

      <div className="relative z-10">
        {/* Header */}
        <div className="flex items-start justify-between mb-4">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <span className={cn("text-xs font-bold tracking-wider", color)}>{label}</span>
              {breach.cve && (
                <span className="text-xs text-gray-500 font-mono bg-[#0A0B0D]/60 px-2 py-0.5 rounded-full">
                  {breach.cve}
                </span>
              )}
            </div>
            <h3 className="text-xl font-bold text-gray-100 leading-tight">{breach.title}</h3>
          </div>
          <SeverityDots score={breach.severity} />
        </div>

        {/* Description */}
        <p className="text-sm text-gray-400 leading-relaxed mb-4">{breach.description}</p>

        {/* Details */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-gray-500">Affected Asset</span>
            <span className="text-gray-300 font-mono">{breach.affectedAsset}</span>
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className="text-gray-500">Discovered</span>
            <span className="text-gray-300">{timeAgo(breach.discoveredAt)}</span>
          </div>
        </div>

        {/* Action Button */}
        <button
          className={cn(
            "mt-5 w-full py-3 rounded-2xl font-medium text-sm transition-all duration-300",
            "bg-[#FF8B8B]/10 text-[#FF8B8B] border border-[#FF8B8B]/30",
            "hover:bg-[#FF8B8B]/20 hover:border-[#FF8B8B]/50 hover:shadow-lg hover:shadow-[#FF8B8B]/20"
          )}
        >
          Investigate Breach
        </button>
      </div>
    </div>
  );
}
