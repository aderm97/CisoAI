"use client";

import { cn } from "@/lib/utils";
import { useEffect, useState } from "react";
import { authFetch } from "@/lib/api-client";

export interface ThreatEvent {
  id: string;
  timestamp: string;
  severity: "critical" | "high" | "medium" | "low" | "info";
  message: string;
  source?: string;
}

interface ThreatTickerProps {
  maxVisible?: number;
  className?: string;
}

const severityConfig = {
  critical: { color: "text-siren", dot: "bg-siren siren-glow" },
  high: { color: "text-amber-500", dot: "bg-amber-500 amber-glow" },
  medium: { color: "text-electric", dot: "bg-electric electric-glow" },
  low: { color: "text-neon", dot: "bg-neon neon-glow" },
  info: { color: "text-muted-foreground", dot: "bg-card-border" },
};

export function ThreatTicker({ maxVisible = 5, className }: ThreatTickerProps) {
  const [events, setEvents] = useState<ThreatEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const fetchEvents = async () => {
    try {
      const res = await authFetch(`/api/events/threats?limit=${maxVisible * 2}`);
      if (!res.ok) {
        console.error("Failed to fetch threat events:", res.status);
        return;
      }
      const data = await res.json();

      // Deduplicate and merge with existing events
      setEvents(prevEvents => {
        const newEvents = data as ThreatEvent[];
        const eventMap = new Map<string, ThreatEvent>();

        // Add existing events first
        prevEvents.forEach(e => eventMap.set(e.id, e));

        // Then add/overwrite with new events
        newEvents.forEach(e => eventMap.set(e.id, e));

        // Convert back to array, sort by timestamp, and limit
        return Array.from(eventMap.values())
          .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
          .slice(0, maxVisible * 2);
      });
    } catch (err) {
      console.error("Error fetching threat events:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchEvents();

    // Poll every 10 seconds
    const interval = setInterval(fetchEvents, 10000);
    return () => clearInterval(interval);
  }, [maxVisible]);

  const visibleEvents = events.slice(0, maxVisible);

  const formatTime = (timestamp: string) => {
    if (!mounted) return "00:00:00";
    const date = new Date(timestamp);
    return date.toLocaleTimeString("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false
    });
  };

  return (
    <section className={cn("bg-card-surface border border-card-border p-5 space-y-5 rounded-sm shadow-2xl relative overflow-hidden", className)} aria-label="Threat Feed" role="region">
      {/* Decorative Scanline */}
      <div className="absolute top-0 left-0 w-full h-[1px] bg-primary/20 animate-scan-fast pointer-events-none" />

      <div className="flex items-center justify-between border-b border-card-border pb-3">
        <h3 className="text-[13px] font-bold text-foreground/80">Threat Feed</h3>
      </div>

      <ul className="space-y-1.5 scrollbar-thin max-h-[400px] overflow-y-auto pr-2" aria-live="polite" role="list">
        {loading && visibleEvents.length === 0 ? (
          <li className="text-center py-6 text-[13px] text-muted-foreground">
            Loading events...
          </li>
        ) : visibleEvents.length === 0 ? (
          <li className="text-center py-6 border border-dashed border-card-border rounded-sm">
            <div className="text-[13px] text-muted-foreground">
              No recent events
            </div>
          </li>
        ) : (
          visibleEvents.map((event, index) => (
            <li
              key={event.id}
              className="flex items-start gap-4 p-3 rounded-sm bg-muted/10 border border-card-border hover:border-primary/30 transition-all group relative overflow-hidden"
              style={{
                animation: `slideIn 0.3s ease-out ${index * 0.05}s backwards`,
              }}
            >
              {/* Active Indicator Bar */}
              <div className={cn("absolute left-0 top-0 bottom-0 w-1", severityConfig[event.severity].dot)} />

              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between mb-1.5">
                  <span className={cn("text-[11px] font-medium", severityConfig[event.severity].color)}>
                    {event.severity}
                  </span>
                  <span className="text-[9px] text-muted-foreground/50 font-mono tracking-tighter">[{formatTime(event.timestamp)}]</span>
                </div>
                <p className="text-[13px] font-medium text-foreground/80 leading-normal group-hover:text-foreground transition-colors">
                  {event.message}
                </p>
                {event.source && (
                  <p className="text-[9px] text-muted-foreground/60 font-mono mt-1">
                    {event.source}
                  </p>
                )}
              </div>
            </li>
          ))
        )}
      </ul>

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
    </section>
  );
}
