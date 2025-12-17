"use client";

import { Activity, AlertTriangle, CheckCircle, TrendingUp } from "lucide-react";

const stats = [
  {
    name: "Active Assessments",
    value: "12",
    change: "+2 from last week",
    icon: Activity,
    color: "text-primary",
    bgColor: "bg-primary/10",
  },
  {
    name: "Total Findings",
    value: "247",
    change: "+18% from last month",
    icon: AlertTriangle,
    color: "text-warning",
    bgColor: "bg-warning/10",
  },
  {
    name: "Critical Issues",
    value: "8",
    change: "-3 from last week",
    icon: AlertTriangle,
    color: "text-critical",
    bgColor: "bg-critical/10",
  },
  {
    name: "Completion Rate",
    value: "94%",
    change: "+5% improvement",
    icon: TrendingUp,
    color: "text-success",
    bgColor: "bg-success/10",
  },
];

export function StatsCards() {
  return (
    <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
      {stats.map((stat) => (
        <div
          key={stat.name}
          className="rounded-lg border border-border bg-card p-6 transition-all hover:shadow-lg"
        >
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-muted-foreground">
                {stat.name}
              </p>
              <p className="mt-2 text-3xl font-bold text-foreground">
                {stat.value}
              </p>
            </div>
            <div className={`rounded-lg p-3 ${stat.bgColor}`}>
              <stat.icon className={`h-6 w-6 ${stat.color}`} />
            </div>
          </div>
          <p className="mt-4 text-xs text-muted-foreground">{stat.change}</p>
        </div>
      ))}
    </div>
  );
}