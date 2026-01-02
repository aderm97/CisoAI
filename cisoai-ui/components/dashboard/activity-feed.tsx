"use client";

import { AlertTriangle, CheckCircle, FileSearch, Shield } from "lucide-react";
import { cn } from "@/lib/utils";

const activities = [
  {
    id: "1",
    type: "finding_discovered",
    message: "Critical SQL Injection found in login endpoint",
    assessment: "Web App Pentest - API Gateway",
    timestamp: "5 minutes ago",
    icon: AlertTriangle,
    color: "text-critical",
    bgColor: "bg-critical/10",
  },
  {
    id: "2",
    type: "assessment_completed",
    message: "External VAPT assessment completed successfully",
    assessment: "External VAPT - Production",
    timestamp: "2 hours ago",
    icon: CheckCircle,
    color: "text-success",
    bgColor: "bg-success/10",
  },
  {
    id: "3",
    type: "assessment_started",
    message: "Cloud security audit initiated",
    assessment: "Cloud Audit - AWS Infrastructure",
    timestamp: "3 hours ago",
    icon: FileSearch,
    color: "text-primary",
    bgColor: "bg-primary/10",
  },
  {
    id: "4",
    type: "approval_required",
    message: "High-risk action requires approval",
    assessment: "Red Team - Internal Network",
    timestamp: "4 hours ago",
    icon: Shield,
    color: "text-warning",
    bgColor: "bg-warning/10",
  },
];

export function ActivityFeed() {
  return (
    <div className="flex flex-col h-full glass rounded-2xl overflow-hidden shadow-2xl">
      <div className="p-6 border-b border-border/50 flex flex-col bg-muted/10">
        <h2 className="text-sm font-bold text-foreground leading-none uppercase tracking-widest">Recent Activity</h2>
        <p className="text-[10px] text-muted-foreground uppercase font-bold tracking-tighter mt-1">
          Live Operational Intelligence
        </p>
      </div>

      <div className="flex-1 overflow-y-auto scrollbar-hidden divide-y divide-border/30">
        {activities.map((activity) => (
          <div key={activity.id} className="flex gap-4 p-5 hover:bg-muted/5 transition-colors group">
            <div className={cn("rounded-xl p-2.5 h-10 w-10 flex items-center justify-center shrink-0 shadow-inner", activity.bgColor)}>
              <activity.icon className={cn("h-5 w-5", activity.color)} />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-bold text-foreground truncate group-hover:text-primary transition-colors">{activity.message}</p>
              <div className="flex items-center gap-3 mt-1">
                <span className="text-[10px] text-muted-foreground uppercase font-black">{activity.assessment.split(' - ')[0]}</span>
                <span className="h-1 w-1 rounded-full bg-border" />
                <span className="text-[10px] text-muted-foreground/60 font-bold">{activity.timestamp}</span>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}