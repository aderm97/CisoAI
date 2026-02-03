"use client";

import { Activity, AlertTriangle, ShieldAlert, Cpu, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { useDashboardData } from "@/lib/hooks/use-dashboard-data";

export function StatsCards() {
  const { stats, loading } = useDashboardData();

  const statItems = [
    {
      name: "Active Scans",
      value: stats.inProgressAssessments.toString(),
      change: stats.inProgressAssessments > 0 ? `+${stats.inProgressAssessments}` : "0",
      icon: Activity,
      color: "text-electric",
      bgColor: "bg-electric/10",
    },
    {
      name: "Total Findings",
      value: stats.totalFindings.toString(),
      change: stats.totalFindings > 0 ? `${stats.totalFindings}` : "0",
      icon: ShieldAlert,
      color: "text-amber-500",
      bgColor: "bg-amber-500/10",
    },
    {
      name: "Critical Issues",
      value: stats.criticalFindings.toString().padStart(2, "0"),
      change: stats.criticalFindings > 0 ? `-${stats.criticalFindings}` : "0",
      icon: AlertTriangle,
      color: "text-siren",
      bgColor: "bg-siren/10",
    },
    {
      name: "Rej. Rate",
      value: `${stats.totalFindings > 0 ? Math.round((stats.totalRejections / (stats.totalFindings + stats.totalRejections)) * 100) : 0}%`,
      change: stats.totalRejections > 0 ? `${stats.totalRejections} rejected` : "0",
      icon: ShieldAlert,
      color: "text-neon",
      bgColor: "bg-neon/10",
    },
  ];

  if (loading) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-busy="true" aria-label="Loading statistics">
        {[...Array(4)].map((_, i) => (
          <div
            key={i}
            className="bg-card-surface border border-card-border p-4 rounded-sm animate-pulse"
          >
            <div className="h-2 w-16 bg-muted rounded-sm mb-6" />
            <div className="h-8 w-12 bg-muted rounded-sm" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="Security statistics">
      {statItems.map((stat) => (
        <article
          key={stat.name}
          className="bg-card-surface border border-card-border p-4 rounded-sm transition-all hover:bg-muted/10 relative overflow-hidden group"
        >
          {/* Edge Glow Accent */}
          <div className={cn("absolute left-0 top-0 bottom-0 w-[2px] opacity-0 group-hover:opacity-100 transition-opacity", stat.bgColor.replace("/10", ""))} />

          <div className="flex flex-col space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-[12px] font-medium text-muted-foreground/80 font-mono">
                {stat.name}
              </p>
              <stat.icon className={cn("h-4 w-4 opacity-50 group-hover:opacity-100 group-hover:scale-110 transition-all", stat.color)} />
            </div>

            <div className="flex items-baseline gap-2">
              <p className="text-4xl font-black text-foreground tabular-nums tracking-tighter italic">
                {stat.value}
              </p>
              <p className={cn("text-[9px] font-bold px-1 py-0.5 rounded-[1px] font-mono tracking-wide",
                stat.change.startsWith("+") || stat.change === "0" ? "text-neon bg-neon/10" : "text-siren bg-siren/10"
              )}>
                {stat.change}
              </p>
            </div>
          </div>
        </article>
      ))}
    </section>
  );
}