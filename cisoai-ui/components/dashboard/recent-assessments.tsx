"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Clock, FileText } from "lucide-react";
import { authFetch } from "@/lib/api-client";
import { cn } from "@/lib/utils";

// TypeScript interface for type safety
interface Assessment {
  id: string;
  name: string;
  target: string;
  type: string;
  status: string;
  createdAt: string;
}

export function RecentAssessments() {
  const [assessments, setAssessments] = useState<Assessment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchAssessments = async () => {
      try {
        // Use authFetch to include JWT token via proxy
        const res = await authFetch('/api/assessments');

        if (!res.ok) {
          if (res.status === 401) {
            setError("Please log in to view assessments");
            return;
          }
          throw new Error(`Failed to fetch: ${res.status}`);
        }

        const data = await res.json();
        // Handle both array and error object responses
        if (Array.isArray(data)) {
          setAssessments(data);
        } else {
          setAssessments([]);
        }
      } catch (err) {
        console.error("Failed to fetch assessments", err);
        setError("Failed to load assessments");
      } finally {
        setLoading(false);
      }
    };
    fetchAssessments();
  }, []);

  const statusColors: Record<string, string> = {
    IN_PROGRESS: "bg-warning/10 text-warning border-warning/20",
    COMPLETED: "bg-neon/10 text-neon border-neon/20",
    FAILED: "bg-siren/10 text-siren border-siren/20",
    PENDING: "bg-muted/10 text-muted-foreground border-card-border",
  };

  if (loading) {
    return (
      <div className="rounded-sm border border-card-border bg-card-surface/50" aria-busy="true" aria-label="Loading assessments">
        <div className="flex items-center justify-between border-b border-card-border p-6">
          <div className="space-y-3">
            <div className="h-4 w-48 bg-muted rounded-sm animate-pulse" />
            <div className="h-2 w-32 bg-muted rounded-sm animate-pulse" />
          </div>
        </div>
        <div className="divide-y divide-card-border">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="p-6 animate-pulse">
              <div className="space-y-4">
                <div className="h-3 w-64 bg-muted rounded-sm" />
                <div className="h-2 w-48 bg-muted rounded-sm" />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }
  if (error) return <div className="p-8 text-center text-red-400">{error}</div>;

  return (
    <div className="rounded-sm border border-card-border bg-card-surface group/container relative overflow-hidden shadow-2xl">
      <div className="absolute top-0 right-0 w-32 h-32 bg-primary/5 -rotate-45 translate-x-16 -translate-y-16 pointer-events-none" />

      <div className="flex items-center justify-between border-b border-card-border p-6 bg-muted/20">
        <div>
          <h2 className="text-[13px] font-bold text-foreground">Recent Assessments</h2>
          <p className="text-[10px] font-medium text-muted-foreground mt-1">
            Sec Scan Stream: Active
          </p>
        </div>
        <Link
          href="/assessments"
          className="flex items-center gap-2 text-xs font-bold text-primary hover:text-foreground transition-all group/link"
        >
          View All Logs
          <ArrowRight className="h-3 w-3 group-hover/link:translate-x-1 transition-transform" />
        </Link>
      </div>

      <div className="divide-y divide-card-border/50">
        {assessments.length === 0 && <div className="p-16 text-center text-sm font-medium text-muted-foreground opacity-60">No data records found</div>}
        {assessments.map((assessment) => (
          <div
            key={assessment.id}
            className="group relative block p-5 transition-all hover:bg-muted/10"
          >
            <div className="flex items-start justify-between">
              <div className="flex-1 space-y-3">
                <div className="flex items-center gap-4">
                  <h3 className="text-sm font-bold text-foreground">
                    {assessment.name}
                  </h3>
                  <span
                    className={cn(
                      "rounded-[1px] px-2 py-0.5 text-[10px] font-bold border",
                      statusColors[assessment.status as keyof typeof statusColors] || statusColors.PENDING
                    )}
                  >
                    {assessment.status.replace("_", "_")}
                  </span>
                </div>
                <div className="flex items-center gap-4 text-xs font-medium text-muted-foreground whitespace-nowrap overflow-hidden">
                  <span className="text-electric">{assessment.target}</span>
                  <span className="opacity-20">|</span>
                  <span className="tracking-tighter">{assessment.type}</span>
                  <span className="opacity-20">|</span>
                  <div className="flex items-center gap-1.5">
                    <Clock className="h-2.5 w-2.5 opacity-50" />
                    {new Date(assessment.createdAt).toLocaleDateString()}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-4 ml-4">
                {assessment.status === 'COMPLETED' && (
                  <a
                    href={`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001'}/api/assessment/${assessment.id}/report`}
                    target="_blank"
                    className="flex items-center h-8 gap-2 px-3 rounded-sm bg-primary/10 border border-primary/20 text-primary hover:bg-primary/20 transition-all text-xs font-bold indigo-glow"
                  >
                    <FileText className="h-3.5 w-3.5" />
                    Export Report
                  </a>
                )}
                <Link
                  href={`/assessments/${assessment.id}`}
                  className="flex items-center justify-center w-8 h-8 rounded-sm border border-card-border bg-muted/20 hover:border-primary/50 transition-all text-muted-foreground hover:text-primary"
                >
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
