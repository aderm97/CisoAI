"use client";

import { cn } from "@/lib/utils";
import { useEffect, useState } from "react";

interface PulseGaugeProps {
  score: number; // 0-100
  label?: string;
  className?: string;
}

export function PulseGauge({ score, label = "POSTURE INDEX", className }: PulseGaugeProps) {
  const [animatedScore, setAnimatedScore] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setAnimatedScore(score);
    }, 300);
    return () => clearTimeout(timer);
  }, [score]);

  // Calculate colors based on score using industrial tokens
  const getIndustrialColor = () => {
    if (score >= 80) return "text-neon";
    if (score >= 60) return "text-electric";
    if (score >= 40) return "text-amber-500";
    return "text-siren";
  };

  const statusColor = getIndustrialColor();
  const segments = 20; // Number of segments in the gauge
  const activeSegments = Math.floor((animatedScore / 100) * segments);

  return (
    <div className={cn("flex flex-col items-center", className)} role="region" aria-label={label}>
      <div className="relative w-72 h-40 flex flex-col items-center justify-center">
        {/* Industrial Segmented Gauge */}
        <div className="flex items-end gap-1.5 h-16 mb-4">
          {[...Array(segments)].map((_, i) => {
            const isActive = i < activeSegments;
            const segmentScore = (i / segments) * 100;
            const segmentColor =
              segmentScore >= 80 ? "bg-neon" :
                segmentScore >= 60 ? "bg-electric" :
                  segmentScore >= 40 ? "bg-amber-500" : "bg-siren";

            return (
              <div
                key={i}
                className={cn(
                  "w-1.5 transition-all duration-700 ease-out",
                  isActive ? cn(segmentColor, i % 2 === 0 ? "h-12" : "h-8", "opacity-100") : "bg-card-border h-4 opacity-30"
                )}
                style={{
                  boxShadow: isActive ? `0 0 15px var(--${segmentColor.split('-')[1]})` : 'none',
                  transitionDelay: `${i * 30}ms`
                }}
              />
            );
          })}
        </div>

        {/* Floating Readout Plate */}
        <div className="flex flex-col items-center justify-center p-4 min-w-[140px] border-t border-card-border bg-background/50 backdrop-blur-md">
          <div className={cn(
            "text-6xl font-black font-mono tracking-tighter tabular-nums leading-none",
            statusColor
          )}>
            {Math.round(animatedScore)}
          </div>
          <div className="mt-2 flex items-center gap-2">
            <span className="w-2 h-2 rounded-full animate-prism-glow bg-current" />
            <div className="text-[11px] text-muted-foreground font-medium">{label}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
