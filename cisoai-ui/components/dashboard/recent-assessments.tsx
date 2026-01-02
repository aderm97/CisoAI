"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Clock, FileText } from "lucide-react";

export function RecentAssessments() {
  const [assessments, setAssessments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchAssessments = async () => {
      try {
        const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001'}/api/assessments`);
        const data = await res.json();
        setAssessments(data);
      } catch (err) {
        console.error("Failed to fetch assessments", err);
      } finally {
        setLoading(false);
      }
    };
    fetchAssessments();
  }, []);

  const statusColors: Record<string, string> = {
    IN_PROGRESS: "bg-warning text-warning-foreground",
    COMPLETED: "bg-success text-success-foreground",
    FAILED: "bg-danger text-danger-foreground",
    PENDING: "bg-muted text-muted-foreground",
  };

  if (loading) return <div className="p-8 text-center text-muted-foreground">Initializing Data Stream...</div>;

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
        {assessments.length === 0 && <div className="p-12 text-center text-muted-foreground">No assessments found.</div>}
        {assessments.map((assessment) => (
          <div
            key={assessment.id}
            className="group relative block p-6 transition-colors hover:bg-accent/50"
          >
            <div className="flex items-start justify-between">
              <div className="flex-1">
                <div className="flex items-center gap-3">
                  <h3 className="font-semibold text-foreground">
                    {assessment.name}
                  </h3>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${statusColors[assessment.status as keyof typeof statusColors] || statusColors.PENDING
                      }`}
                  >
                    {assessment.status.replace("_", " ")}
                  </span>
                </div>
                <div className="mt-2 flex items-center gap-4 text-sm text-muted-foreground">
                  <span className="font-medium text-accent">{assessment.target}</span>
                  <span>•</span>
                  <span>{assessment.type}</span>
                  <span>•</span>
                  <div className="flex items-center gap-1">
                    <Clock className="h-3 w-3" />
                    {new Date(assessment.createdAt).toLocaleDateString()}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-6">
                {assessment.status === 'COMPLETED' && (
                  <a
                    href={`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001'}/api/assessment/${assessment.id}/report`}
                    target="_blank"
                    className="flex items-center gap-2 px-3 py-1.5 rounded bg-accent/10 border border-accent/20 text-accent hover:bg-accent/20 transition-all text-xs font-bold"
                  >
                    <FileText className="h-3.5 w-3.5" />
                    EXECUTIVE REPORT
                  </a>
                )}
                <Link href={`/assessments/${assessment.id}`} className="p-2 hover:text-primary transition-colors">
                  <ArrowRight className="h-5 w-5" />
                </Link>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
