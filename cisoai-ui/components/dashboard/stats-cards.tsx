"use client";

import { Activity, AlertTriangle, CheckCircle, TrendingUp, ShieldAlert, Cpu } from "lucide-react";
import { cn } from "@/lib/utils";

const stats = [
  {
    name: "Active Scans",
    value: "12",
    change: "+2",
    icon: Activity,
    color: "text-primary",
    bgColor: "bg-primary/20",
  },
  {
    name: "Vulnerabilities",
    value: "247",
    change: "+18%",
    icon: ShieldAlert,
    color: "text-amber",
    bgColor: "bg-amber/20",
  },
  {
    name: "Critical Findings",
    value: "08",
    change: "-3",
    icon: AlertTriangle,
    color: "text-crimson",
    bgColor: "bg-crimson/20",
  },
  {
    name: "Automation ROI",
    value: "94%",
    change: "+5%",
    icon: Cpu,
    color: "text-emerald",
    bgColor: "bg-emerald/20",
  },
];

export function StatsCards() {
  return (
    <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
      {stats.map((stat) => (
        <div
          key={stat.name}
          className="glass group p-6 rounded-2xl transition-all hover:bg-muted/10 relative overflow-hidden"
        >
          {/* Accent Line */}
          <div className={cn("absolute top-0 left-0 w-full h-[2px] opacity-0 group-hover:opacity-100 transition-opacity", stat.bgColor.replace("/20", ""))} />

          <div className="flex items-center justify-between">
            <div className="space-y-1">
              <p className="text-[10px] font-black text-muted-foreground uppercase tracking-widest">
                {stat.name}
              </p>
              <div className="flex items-baseline gap-2">
                <p className="text-3xl font-black text-foreground tabular-nums">
                  {stat.value}
                </p>
                <p className={cn("text-[10px] font-bold px-1.5 py-0.5 rounded-md",
                  stat.change.startsWith("+") ? "text-emerald bg-emerald/10" : "text-primary bg-primary/10"
                )}>
                  {stat.change}
                </p>
              </div>
            </div>
            <div className={cn("rounded-xl p-3 shadow-inner transition-transform group-hover:scale-110 duration-300", stat.bgColor)}>
              <stat.icon className={cn("h-6 w-6", stat.color)} />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}