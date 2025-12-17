import { StatsCards } from "@/components/dashboard/stats-cards";
import { RecentAssessments } from "@/components/dashboard/recent-assessments";
import { SeverityChart } from "@/components/dashboard/severity-chart";
import { ActivityFeed } from "@/components/dashboard/activity-feed";

export default function DashboardPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-heading-1 text-foreground">Dashboard</h1>
        <p className="text-muted-foreground">
          Overview of your security operations
        </p>
      </div>

      <StatsCards />

      <div className="grid gap-6 lg:grid-cols-2">
        <RecentAssessments />
        <SeverityChart />
      </div>

      <ActivityFeed />
    </div>
  );
}