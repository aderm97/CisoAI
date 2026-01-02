"use client";

import { PulseGauge } from "@/components/ui/pulse-gauge";
import { ThreatTicker } from "@/components/ui/threat-ticker";
import { ActiveBreachCard } from "@/components/ui/active-breach-card";
import { StatsCards } from "@/components/dashboard/stats-cards";
import { RecentAssessments } from "@/components/dashboard/recent-assessments";

export default function DashboardPage() {
  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-1000">
      {/* War Room Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-4xl font-black text-foreground tracking-tight">
            WAR ROOM
          </h1>
          <p className="text-gray-500 font-medium uppercase text-[10px] tracking-[0.2em] mt-2">
            Cyber-Organic Command Center
          </p>
        </div>
        <div className="flex items-center gap-3 war-room-card px-4 py-2">
          <div className="w-2 h-2 rounded-full bg-[#B7E4C7] animate-pulse mint-glow" />
          <span className="text-xs font-semibold text-[#B7E4C7] uppercase tracking-wider">
            System Operational
          </span>
        </div>
      </div>

      {/* Main 3-Column Layout */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left Column: Quick Stats */}
        <div className="lg:col-span-3 space-y-6">
          <div className="war-room-card p-6">
            <h3 className="text-xs uppercase tracking-wider text-gray-500 mb-4">
              Security Score
            </h3>
            <div className="text-5xl font-bold text-[#B7E4C7]">87</div>
            <p className="text-xs text-gray-400 mt-2">+5 from last week</p>
          </div>

          <div className="war-room-card p-6">
            <h3 className="text-xs uppercase tracking-wider text-gray-500 mb-4">
              Active Agents
            </h3>
            <div className="text-5xl font-bold text-[#C3C4FF]">12</div>
            <p className="text-xs text-gray-400 mt-2">Scanning in progress</p>
          </div>

          <div className="war-room-card p-6">
            <h3 className="text-xs uppercase tracking-wider text-gray-500 mb-4">
              Critical Alerts
            </h3>
            <div className="text-5xl font-bold text-[#FF8B8B]">3</div>
            <p className="text-xs text-gray-400 mt-2">Requires attention</p>
          </div>
        </div>

        {/* Center Column: The Pulse & Stats */}
        <div className="lg:col-span-6 space-y-6">
          {/* The Pulse Gauge */}
          <div className="war-room-card p-8 flex items-center justify-center">
            <PulseGauge score={87} label="Global Security Posture" />
          </div>

          {/* Top Vulnerabilities */}
          <div className="war-room-card p-6">
            <h3 className="text-lg font-semibold text-gray-100 mb-4">
              Top 5 Vulnerabilities by Severity
            </h3>
            <div className="space-y-3">
              {[
                { name: "SQL Injection", severity: 5, asset: "api.prod/auth" },
                { name: "XSS Reflected", severity: 4, asset: "web.app/search" },
                { name: "CSRF Token Missing", severity: 3, asset: "dashboard/settings" },
                { name: "Weak TLS Config", severity: 3, asset: "api.staging" },
                { name: "Directory Listing", severity: 2, asset: "static.cdn" },
              ].map((vuln, index) => (
                <div
                  key={index}
                  className="flex items-center justify-between p-3 rounded-2xl bg-[#0A0B0D]/40 border border-[#2A2B2E]/50 hover:border-[#2A2B2E] transition-all duration-300"
                >
                  <div className="flex-1">
                    <div className="text-sm font-medium text-gray-200">{vuln.name}</div>
                    <div className="text-xs text-gray-500 font-mono mt-1">{vuln.asset}</div>
                  </div>
                  <div className="flex gap-1">
                    {[...Array(5)].map((_, i) => (
                      <div
                        key={i}
                        className={`w-2 h-2 rounded-full ${
                          i < vuln.severity
                            ? vuln.severity >= 4
                              ? "bg-[#FF8B8B]"
                              : vuln.severity >= 3
                              ? "bg-[#f59e0b]"
                              : "bg-[#C3C4FF]"
                            : "bg-gray-700"
                        }`}
                      />
                    ))}
                  </div>
                </div>
              ))}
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