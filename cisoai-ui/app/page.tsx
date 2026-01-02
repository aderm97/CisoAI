import Link from "next/link";
import { Shield, Activity, FileSearch, Settings } from "lucide-react";

export default function Home() {
  return (
    <div suppressHydrationWarning className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-br from-background via-background to-muted p-8">
      <div className="w-full max-w-4xl space-y-8 text-center">
        {/* Logo & Title */}
        <div className="space-y-4">
          <div className="flex justify-center">
            <div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-primary">
              <Shield className="h-12 w-12 text-primary-foreground" />
            </div>
          </div>
          <h1 className="text-heading-1 text-foreground">
            TYGR Security
          </h1>
          <p className="text-xl text-muted-foreground">
            AI-First Security Operations Platform
          </p>
        </div>

        {/* Features Grid */}
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          <FeatureCard
            icon={<Activity className="h-6 w-6" />}
            title="11 Assessment Types"
            description="From VAPT to cloud audits, red team operations to compliance checks"
          />
          <FeatureCard
            icon={<FileSearch className="h-6 w-6" />}
            title="14+ Security Skills"
            description="AI-powered skill selection with prompt caching for efficiency"
          />
          <FeatureCard
            icon={<Settings className="h-6 w-6" />}
            title="Agent-in-the-Loop"
            description="Human approval workflow for high-risk security actions"
          />
        </div>

        {/* CTA Buttons */}
        <div className="flex flex-col gap-4 sm:flex-row sm:justify-center">
          <Link
            href="/dashboard"
            className="inline-flex h-12 items-center justify-center rounded-lg bg-primary px-8 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go to Dashboard
          </Link>
          <Link
            href="/assessments"
            className="inline-flex h-12 items-center justify-center rounded-lg border border-border bg-background px-8 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Create Assessment
          </Link>
        </div>

        {/* Status */}
        <div className="pt-8 text-sm text-muted-foreground">
          <p>Powered by Claude Sonnet 4 • Real-time SSE Streaming • 90% Cost Reduction with Prompt Caching</p>
        </div>
      </div>
    </div>
  );
}

function FeatureCard({
  icon,
  title,
  description,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
}) {
  return (
    <div className="rounded-lg border border-border bg-card p-6 text-left transition-all hover:shadow-lg">
      <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
        {icon}
      </div>
      <h3 className="text-heading-4 mb-2 text-card-foreground">{title}</h3>
      <p className="text-body text-muted-foreground">{description}</p>
    </div>
  );
}