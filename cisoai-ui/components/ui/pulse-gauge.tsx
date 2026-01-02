"use client";

import { cn } from "@/lib/utils";
import { useEffect, useState } from "react";

interface PulseGaugeProps {
  score: number; // 0-100
  label?: string;
  className?: string;
}

export function PulseGauge({ score, label = "Security Posture", className }: PulseGaugeProps) {
  const [animatedScore, setAnimatedScore] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setAnimatedScore(score);
    }, 300);
    return () => clearTimeout(timer);
  }, [score]);

  // Calculate gauge colors based on score
  const getGaugeColor = () => {
    if (score >= 80) return { color: "#B7E4C7", glow: "rgba(183, 228, 199, 0.3)" }; // Mint - Safe
    if (score >= 60) return { color: "#C3C4FF", glow: "rgba(195, 196, 255, 0.3)" }; // Lilac - OK
    if (score >= 40) return { color: "#f59e0b", glow: "rgba(245, 158, 11, 0.3)" }; // Amber - Warning
    return { color: "#FF8B8B", glow: "rgba(255, 139, 139, 0.3)" }; // Coral - Critical
  };

  const { color, glow } = getGaugeColor();
  const rotation = (animatedScore / 100) * 180 - 90; // -90 to 90 degrees

  return (
    <div className={cn("flex flex-col items-center", className)}>
      <div className="relative w-64 h-32">
        {/* Background Arc */}
        <svg className="w-full h-full" viewBox="0 0 200 100">
          <defs>
            <linearGradient id="gaugeGradient" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor={color} stopOpacity="0.1" />
              <stop offset="50%" stopColor={color} stopOpacity="0.3" />
              <stop offset="100%" stopColor={color} stopOpacity="0.1" />
            </linearGradient>
            <filter id="glow">
              <feGaussianBlur stdDeviation="3" result="coloredBlur" />
              <feMerge>
                <feMergeNode in="coloredBlur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Background track */}
          <path
            d="M 20 90 A 80 80 0 0 1 180 90"
            fill="none"
            stroke="rgba(42, 43, 46, 0.5)"
            strokeWidth="12"
            strokeLinecap="round"
          />

          {/* Active arc */}
          <path
            d="M 20 90 A 80 80 0 0 1 180 90"
            fill="none"
            stroke="url(#gaugeGradient)"
            strokeWidth="12"
            strokeLinecap="round"
            strokeDasharray="251.2"
            strokeDashoffset={251.2 - (251.2 * animatedScore) / 100}
            style={{
              transition: "stroke-dashoffset 1.5s cubic-bezier(0.4, 0, 0.2, 1)",
              filter: "url(#glow)",
            }}
          />

          {/* Center needle */}
          <g transform={`rotate(${rotation} 100 90)`}>
            <line
              x1="100"
              y1="90"
              x2="100"
              y2="30"
              stroke={color}
              strokeWidth="2"
              strokeLinecap="round"
              style={{
                transition: "transform 1.5s cubic-bezier(0.4, 0, 0.2, 1)",
                filter: "url(#glow)",
              }}
            />
            <circle cx="100" cy="90" r="6" fill={color} opacity="0.8" />
          </g>
        </svg>

        {/* Score display */}
        <div className="absolute inset-0 flex flex-col items-center justify-end pb-2">
          <div
            className="text-5xl font-bold tabular-nums tracking-tight"
            style={{
              color,
              textShadow: `0 0 20px ${glow}`,
              transition: "color 0.5s ease",
            }}
          >
            {Math.round(animatedScore)}
          </div>
          <div className="text-xs text-gray-400 mt-1 tracking-wide uppercase">{label}</div>
        </div>
      </div>
    </div>
  );
}
