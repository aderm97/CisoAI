"use client";

import { AlertTriangle, CheckCircle, FileSearch, Shield } from "lucide-react";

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
    <div className="rounded-lg border border-border bg-card">
      <div className="border-b border-border p-6">
        <h2 className="text-heading-3 text-foreground">Recent Activity</h2>
        <p className="text-sm text-muted-foreground">
          Real-time updates from all assessments
        </p>
      </div>

      <div className="divide-y divide-border">
        {activities.map((activity) => (
          <div key={activity.id} className="flex gap-4 p-6">
            <div className={`rounded-lg p-2 ${activity.bgColor}`}>
              <activity.icon className={`h-5 w-5 ${activity.color}`} />
            </div>
            <div className="flex-1">
              <p className="font-medium text-foreground">{activity.message}</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {activity.assessment}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {activity.timestamp}
              </p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}