"use client";

import { PulseGauge } from "@/components/ui/pulse-gauge";
import { ThreatTicker } from "@/components/ui/threat-ticker";
import { ActiveBreachCard } from "@/components/ui/active-breach-card";
import { StatsCards } from "@/components/dashboard/stats-cards";
import { RecentAssessments } from "@/components/dashboard/recent-assessments";
import { useDashboardData } from "@/lib/hooks/use-dashboard-data";
import { Loader2, RotateCw, Beaker } from "lucide-react";
import { cn } from "@/lib/utils";
import { useDemoModeStore } from "@/lib/stores/demo-store";

export default function DashboardPage() {
  const { stats, topVulnerabilities, loading, error, refetch } = useDashboardData();
  const { isDemoMode, toggleDemoMode } = useDemoModeStore();

  // Skeleton loader for stat cards
  const StatSkeleton = () => (
    <div className="titanium-surface p-6 animate-pulse">
      <div className="h-3 w-20 bg-gray-700 rounded mb-4" />
      <div className="h-12 w-16 bg-gray-700 rounded mb-2" />
      <div className="h-3 w-24 bg-gray-700 rounded" />
    </div>
  );

  // Severity to color mapping
  const getSeverityColor = (score: number) => {
    if (score >= 4) return "bg-[#FF8B8B]";
    if (score >= 3) return "bg-[#f59e0b]";
    return "bg-[#C3C4FF]";
  };

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-1000">
      {/* Titanium Prism Header */}
      <div className="flex items-center justify-between border-b border-card-border pb-6">
        <div>
          <h1 className="text-3xl font-bold text-foreground tracking-tight leading-none">
            Security Dashboard
          </h1>
          <p className="text-muted-foreground font-medium text-sm mt-3">
            Security posture overview and key metrics
          </p>
        </div>
        <div className="flex items-center gap-3">
          {/* Demo Mode Indicator */}
          {isDemoMode && (
            <div className="px-2 py-1 bg-amber-500/10 border border-amber-500/30 rounded-sm">
              <span className="text-xs font-bold text-amber-500">
                Demo Mode
              </span>
            </div>
          )}

          {/* Demo Mode Toggle */}
          <button
            onClick={() => toggleDemoMode()}
            className={cn(
              "p-2 rounded-sm border transition-all group",
              isDemoMode
                ? "bg-amber-500/10 border-amber-500/50 hover:border-amber-500"
                : "bg-card-surface border-card-border hover:border-primary/50"
            )}
            title={isDemoMode ? "Disable demo mode" : "Enable demo mode"}
          >
            <Beaker className={cn(
              "h-3.5 w-3.5 transition-all",
              isDemoMode ? "text-amber-500" : "text-muted-foreground group-hover:text-primary"
            )} />
          </button>

          {/* Refresh Button */}
          <button
            onClick={() => refetch()}
            disabled={loading}
            className="flex items-center gap-2 px-3 py-2 bg-card-surface border border-card-border rounded-sm hover:border-primary/50 transition-all disabled:opacity-50 disabled:cursor-not-allowed group"
            title="Refresh dashboard data"
          >
            <RotateCw className={cn(
              "h-3.5 w-3.5 text-muted-foreground group-hover:text-primary transition-all",
              loading && "animate-spin text-neon"
            )} />
            {loading && (
              <span className="text-xs font-bold text-neon">
                Syncing...
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Main 3-Column Layout */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left Column: Quick Stats */}
        <div className="lg:col-span-3 space-y-6">
          {loading ? (
            <>
              <StatSkeleton />
              <StatSkeleton />
              <StatSkeleton />
            </>
          ) : (
            <>
              <div className="bg-card-surface border border-card-border p-6 rounded-sm relative overflow-hidden group hover:border-primary/50 transition-all">
                <div className="absolute top-0 right-0 w-16 h-16 bg-gradient-to-bl from-primary/10 to-transparent" />
                <h3 className="text-xs font-medium text-muted-foreground mb-4">
                  Assets Monitored
                </h3>
                <div className="text-4xl font-bold text-neon tracking-tight leading-none neon-glow">
                  {stats.totalAssets}
                </div>
                <p className="text-xs text-muted-foreground mt-4">
                  Coverage: <span className="text-neon font-bold">Active</span>
                </p>
              </div>

              <div className="bg-card-surface border border-card-border p-6 rounded-sm relative overflow-hidden group hover:border-amber-500/50 transition-all">
                <h3 className="text-xs font-medium text-muted-foreground mb-4">
                  Mean Time to Resolve
                </h3>
                <div className="text-4xl font-bold text-amber-500 tracking-tight leading-none amber-glow">
                  {stats.mttr?.toFixed(1) || "0.0"}
                </div>
                <p className="text-xs text-muted-foreground mt-4">
                  Days: <span className="text-amber-500 font-bold">{(stats.mttr ?? 0) > 0 ? "Active" : "N/A"}</span>
                </p>
              </div>

              <div className="bg-card-surface border border-card-border p-6 rounded-sm relative overflow-hidden group hover:border-siren/50 transition-all">
                <h3 className="text-xs font-medium text-muted-foreground mb-4">
                  Threat Alerts
                </h3>
                <div className="text-4xl font-bold text-siren tracking-tight leading-none siren-glow">
                  {stats.criticalAlerts}
                </div>
                <p className="text-xs text-muted-foreground mt-4">
                  Priority: <span className="text-siren font-bold">{stats.criticalAlerts > 0 ? "Critical" : "Nominal"}</span>
                </p>
              </div>
            </>
          )}
        </div>

        {/* Center Column: The Pulse & Stats */}
        <div className="lg:col-span-6 space-y-6">
          {/* The Pulse Gauge - Industrial Geometry */}
          <div className="bg-card-surface border border-card-border p-10 rounded-sm flex items-center justify-center relative overflow-hidden shadow-2xl">
            <div className="absolute top-0 left-0 w-full h-[1px] bg-gradient-to-r from-transparent via-primary/20 to-transparent" />
            <PulseGauge
              score={loading ? 0 : stats.securityScore}
              label="Security Score"
            />
          </div>

          {/* Top Vulnerabilities - Precision Grid */}
          <div className="bg-card-surface border border-card-border p-6 rounded-sm">
            <h3 className="text-sm font-bold text-foreground/80 mb-6 flex items-center gap-2">
              <span className="w-1.5 h-1.5 bg-primary rounded-full animate-prism-glow" />
              High Priority Findings
            </h3>
            <div className="space-y-2">
              {loading ? (
                // Loading skeleton
                [...Array(5)].map((_, i) => (
                  <div
                    key={i}
                    className="flex items-center justify-between p-3 rounded-sm bg-muted/20 border border-card-border animate-pulse"
                  >
                    <div className="flex-1">
                      <div className="h-2.5 w-32 bg-muted rounded mb-2" />
                      <div className="h-2 w-24 bg-muted rounded" />
                    </div>
                  </div>
                ))
              ) : topVulnerabilities.length === 0 ? (
                <div className="text-center py-10 border border-dashed border-card-border rounded-sm">
                  <p className="text-sm font-medium text-muted-foreground italic">No critical exposures</p>
                </div>
              ) : (
                topVulnerabilities.map((vuln) => (
                  <div
                    key={vuln.id}
                    className="flex items-center justify-between p-3 rounded-sm bg-muted/10 border border-card-border hover:border-primary/40 transition-all group"
                  >
                    <div className="flex-1">
                      <div className="text-sm font-medium text-foreground/90 truncate">{vuln.title}</div>
                      <div className="text-[9px] text-muted-foreground font-mono mt-1 opacity-60">{vuln.asset}</div>
                    </div>
                    <div className="flex gap-0.5">
                      {[...Array(5)].map((_, i) => (
                        <div
                          key={i}
                          className={cn(
                            "w-2.5 h-1.5 rounded-[1px] transition-all duration-500",
                            i < vuln.severityScore
                              ? vuln.severityScore >= 4 ? "bg-siren siren-glow" : "bg-primary indigo-glow"
                              : "bg-muted"
                          )}
                        />
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Right Column: Active Breach & Threat Feed */}
        <div className="lg:col-span-3 space-y-6">
          <ActiveBreachCard />
          <ThreatTicker maxVisible={4} />
        </div>
      </div>

      {/* Bottom Section: Recent Activity */}
      <div className="grid gap-6 lg:grid-cols-2">
        <StatsCards />
        <RecentAssessments />
      </div>
    </div>
  );
}