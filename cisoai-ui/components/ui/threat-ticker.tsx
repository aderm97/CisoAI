"use client";

import { cn } from "@/lib/utils";
import { useEffect, useState } from "react";

export interface ThreatEvent {
  id: string;
  timestamp: string;
  severity: "critical" | "high" | "medium" | "low" | "info";
  message: string;
}

interface ThreatTickerProps {
  events?: ThreatEvent[];
  maxVisible?: number;
  className?: string;
}

const severityConfig = {
  critical: { color: "text-[#FF8B8B]", dot: "bg-[#FF8B8B]" },
  high: { color: "text-[#f59e0b]", dot: "bg-[#f59e0b]" },
  medium: { color: "text-[#C3C4FF]", dot: "bg-[#C3C4FF]" },
  low: { color: "text-[#B7E4C7]", dot: "bg-[#B7E4C7]" },
  info: { color: "text-gray-400", dot: "bg-gray-500" },
};

const defaultEvents: ThreatEvent[] = [
  {
    id: "1",
    timestamp: new Date().toISOString(),
    severity: "critical",
    message: "SQL Injection vulnerability detected on /api/users",
  },
  {
    id: "2",
    timestamp: new Date().toISOString(),
    severity: "high",
    message: "Unauthorized access attempt from 192.168.1.100",
  },
  {
    id: "3",
    timestamp: new Date().toISOString(),
    severity: "medium",
    message: "SSL certificate expiring in 7 days",
  },
  {
    id: "4",
    timestamp: new Date().toISOString(),
    severity: "info",
    message: "Security scan completed for api.example.com",
  },
];

export function ThreatTicker({ events = defaultEvents, maxVisible = 5, className }: ThreatTickerProps) {
  const [mounted, setMounted] = useState(false);
  const [visibleEvents, setVisibleEvents] = useState(events.slice(0, maxVisible));

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    setVisibleEvents(events.slice(0, maxVisible));
  }, [events, maxVisible]);

  const formatTime = (timestamp: string) => {
    if (!mounted) return "--:--:--";
    const date = new Date(timestamp);
    return date.toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  };

  return (
    <div className={cn("war-room-card p-6 space-y-4", className)}>
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-semibold text-gray-100">Threat Feed</h3>
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 bg-[#B7E4C7] rounded-full animate-pulse" />
          <span className="text-xs text-gray-400">LIVE</span>
        </div>
      </div>

      <div className="space-y-2 scrollbar-thin max-h-80 overflow-y-auto pr-2">
        {visibleEvents.map((event, index) => (
          <div
            key={event.id}
            className="flex items-start gap-3 p-3 rounded-2xl bg-[#0A0B0D]/40 border border-[#2A2B2E]/50 hover:border-[#2A2B2E] transition-all duration-300"
            style={{
              animation: `slideIn 0.4s ease-out ${index * 0.1}s backwards`,
            }}
          >
            <div className={cn("w-2 h-2 rounded-full mt-1.5", severityConfig[event.severity].dot)} />
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <span className="text-xs text-gray-500 font-mono">{formatTime(event.timestamp)}</span>
                <span className={cn("text-xs font-medium uppercase", severityConfig[event.severity].color)}>
                  {event.severity}
                </span>
              </div>
              <p className="text-sm text-gray-300 leading-relaxed">{event.message}</p>
            </div>
          </div>
        ))}
      </div>

      <style jsx>{`
        @keyframes slideIn {
          from {
            opacity: 0;
            transform: translateY(-10px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }
      `}</style>
    </div>
  );
}
