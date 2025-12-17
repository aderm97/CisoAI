"use client";

import Link from "next/link";
import { ArrowRight, Clock } from "lucide-react";

const assessments = [
  {
    id: "1",
    name: "External VAPT - Production",
    type: "external-vapt",
    status: "in_progress",
    progress: 65,
    findings: 12,
    updatedAt: "2 hours ago",
  },
  {
    id: "2",
    name: "Web App Pentest - API Gateway",
    type: "web-app-pentest",
    status: "completed",
    progress: 100,
    findings: 8,
    updatedAt: "1 day ago",
  },
  {
    id: "3",
    name: "Cloud Audit - AWS Infrastructure",
    type: "cloud-audit",
    status: "in_progress",
    progress: 40,
    findings: 5,
    updatedAt: "3 hours ago",
  },
];

const statusColors = {
  in_progress: "bg-warning text-warning-foreground",
  completed: "bg-success text-success-foreground",
  failed: "bg-danger text-danger-foreground",
  draft: "bg-muted text-muted-foreground",
};

export function RecentAssessments() {
  return (
    <div className="rounded-lg border border-border bg-card">
      <div className="flex items-center justify-between border-b border-border p-6">
        <div>
          <h2 className="text-heading-3 text-foreground">Recent Assessments</h2>
          <p className="text-sm text-muted-foreground">
            Latest security assessments
          </p>
        </div>
        <Link
          href="/assessments"
          className="flex items-center gap-2 text-sm font-medium text-primary hover:underline"
        >
          View all
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>

      <div className="divide-y divide-border">
        {assessments.map((assessment) => (
          <Link
            key={assessment.id}
            href={`/assessments/${assessment.id}`}
            className="block p-6 transition-colors hover:bg-accent"
          >
            <div className="flex items-start justify-between">
              <div className="flex-1">
                <div className="flex items-center gap-3">
                  <h3 className="font-semibold text-foreground">
                    {assessment.name}
                  </h3>
                  <span
                    className={`rounded-full px-2 py-1 text-xs font-medium ${
                      statusColors[assessment.status as keyof typeof statusColors]
                    }`}
                  >
                    {assessment.status.replace("_", " ")}
                  </span>
                </div>
                <div className="mt-2 flex items-center gap-4 text-sm text-muted-foreground">
                  <span>{assessment.type}</span>
                  <span>•</span>
                  <span>{assessment.findings} findings</span>
                  <span>•</span>
                  <div className="flex items-center gap-1">
                    <Clock className="h-3 w-3" />
                    {assessment.updatedAt}
                  </div>
                </div>
              </div>
              <div className="text-right">
                <p className="text-sm font-medium text-foreground">
                  {assessment.progress}%
                </p>
                <div className="mt-2 h-2 w-24 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full bg-primary"
                    style={{ width: `${assessment.progress}%` }}
                  />
                </div>
              </div>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}