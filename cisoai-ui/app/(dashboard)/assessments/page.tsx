/**
 * Assessments Page - Create and view security assessments
 */

"use client";

import { useState, useEffect, Suspense, useRef } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import AssessmentLive from "@/components/assessment-live";
import { AssessmentType, AssessmentStatus, Assessment } from "@/types/assessment";
import { cn } from "@/lib/utils";
import { authFetch } from "@/lib/api-client";
import { ReportCustomizer } from "@/components/reports/report-customizer";
import {
    Clock,
    ChevronRight,
    Activity,
    Loader2,
    Shield
} from "lucide-react";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { ScanIntensitySlider, type ScanIntensity } from "@/components/ui/scan-intensity-slider";

// Animated Icons
import FlameIcon from "@/components/ui/animated-icons/flame-icon";
import CheckedIcon from "@/components/ui/animated-icons/checked-icon";
import ChartHistogramIcon from "@/components/ui/animated-icons/chart-histogram-icon";
import BookIcon from "@/components/ui/animated-icons/book-icon";
import { AnimatedIconHandle } from "@/components/ui/animated-icons/types";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";

const ASSESSMENT_TYPES: { id: AssessmentType; label: string; description: string }[] = [
    { id: "web-app-pentest", label: "Web Application Pentest", description: "OWASP-based web security testing" },
    { id: "api-pentest", label: "API Security Testing", description: "REST/GraphQL security assessment" },
    { id: "external-vapt", label: "External VAPT", description: "External vulnerability assessment" },
    { id: "internal-vapt", label: "Internal VAPT", description: "Internal network assessment" },
    { id: "cloud-audit", label: "Cloud Security Audit", description: "AWS/Azure/GCP configuration review" },
    { id: "code-review", label: "Security Code Review", description: "Static code analysis" },
];


type ViewMode = "create" | "executing" | "history" | "report";

function AssessmentsContent() {
    const searchParams = useSearchParams();
    const router = useRouter();

    // Get planId from URL if present
    const urlPlanId = searchParams.get("planId");

    const [viewMode, setViewMode] = useState<ViewMode>((searchParams.get("view") as ViewMode) || (urlPlanId ? "executing" : "history"));
    const [activePlanId, setActivePlanId] = useState<string | null>(urlPlanId);
    const [isCreating, setIsCreating] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [history, setHistory] = useState<any[]>([]);
    const [historyError, setHistoryError] = useState<string | null>(null);

    // Refs for animated buttons
    const flameRef = useRef<AnimatedIconHandle>(null);
    const bookRef = useRef<AnimatedIconHandle>(null);
    // Use a map for list items if we wanted individual hover, but for now we'll specific ones

    // Sync URL with state
    useEffect(() => {
        const params = new URLSearchParams();
        params.set("view", viewMode);
        if (activePlanId && (viewMode === "executing" || viewMode === "report")) {
            params.set("planId", activePlanId);
        }

        const newUrl = `/assessments?${params.toString()}`;
        if (window.location.search !== `?${params.toString()}`) {
            router.replace(newUrl, { scroll: false });
        }
    }, [activePlanId, viewMode, router]);

    // Fetch history using authFetch with proper error handling
    useEffect(() => {
        if (viewMode === "history") {
            setHistoryError(null);
            authFetch('/api/assessments')
                .then(res => {
                    if (!res.ok) {
                        if (res.status === 401) {
                            setHistoryError("Please log in to view assessments");
                            return null;
                        }
                        throw new Error(`Failed to fetch: ${res.status}`);
                    }
                    return res.json();
                })
                .then(data => {
                    if (data && Array.isArray(data)) {
                        setHistory(data);
                    } else {
                        setHistory([]);
                    }
                })
                .catch(err => {
                    console.error("Failed to fetch history:", err);
                    setHistoryError("Failed to load assessments");
                    setHistory([]);
                });
        }
    }, [viewMode]);

    // Form state
    const [formData, setFormData] = useState({
        type: "web-app-pentest" as AssessmentType,
        target: "",
        scope: "",
        constraints: "",
    });
    const [scanIntensity, setScanIntensity] = useState<ScanIntensity>("balanced");

    // Create and start assessment
    const [isScheduled, setIsScheduled] = useState(false);
    const [scheduleCron, setScheduleCron] = useState("0 0 * * 0"); // Default weekly Sunday midnight

    const handleCreateAssessment = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsCreating(true);
        setError(null);

        try {
            // Pre-execution health check
            try {
                const healthResponse = await fetch(`${API_URL}/api/health`);
                if (!healthResponse.ok) throw new Error("Backend service unavailable");
            } catch (err) {
                throw new Error("❌ Backend Unreachable. Please ensure the backend server is running on port 3001.");
            }

            // Create plan - use authFetch to include Authorization header
            const planResponse = await authFetch('/api/assessment/plan', {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    type: formData.type,
                    target: formData.target,
                    scope: formData.scope.split(",").map((s) => s.trim()).filter(Boolean),
                    constraints: formData.constraints.split(",").map((s) => s.trim()).filter(Boolean),
                    intensity: scanIntensity, // Add intensity to the payload
                }),
            });

            if (!planResponse.ok) {
                // ... (existing error handling)
                const err = await planResponse.json();
                throw new Error(err.error || "Failed to create plan");
            }

            const plan = await planResponse.json();

            if (isScheduled) {
                const scheduleRes = await authFetch('/api/assessment/schedule', {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        planId: plan.planId,
                        cron: scheduleCron
                    })
                });
                if (!scheduleRes.ok) {
                    const err = await scheduleRes.json();
                    throw new Error(`Schedule failed: ${err.error}`);
                }
                alert("Assessment scheduled successfully!");
                setViewMode("history");
            } else {
                setActivePlanId(plan.planId);
                setViewMode("executing");
            }
        } catch (err) {
            setError(err instanceof Error ? err.message : "Unknown error");
        } finally {
            setIsCreating(false);
        }
    };

    // Handle assessment completion
    const handleComplete = () => {
        setViewMode("report");
    };

    return (
        <div className="space-y-10 animate-in fade-in slide-in-from-bottom-4 duration-1000">
            {/* Titanium Prism Header */}
            <div className="flex items-center justify-between border-b border-card-border pb-8">
                <div>
                    <h1 className="text-3xl font-bold text-foreground tracking-tight">
                        Assessments
                    </h1>
                    <p className="text-muted-foreground font-medium text-sm mt-2">
                        Create and monitor security assessments
                    </p>
                </div>
                <div className="flex gap-4">
                    <button
                        onClick={() => setViewMode("create")}
                        className={`px-6 py-2 text-xs font-bold rounded-sm transition-all duration-300 border ${viewMode === "create"
                            ? "bg-neon/10 text-neon border-neon/40"
                            : "bg-card-surface border-card-border text-muted-foreground hover:border-neon/30 hover:text-neon"
                            }`}
                    >
                        New Assessment
                    </button>
                    <button
                        onClick={() => setViewMode("history")}
                        className={`px-6 py-2 text-xs font-bold rounded-sm transition-all duration-300 border ${viewMode === "history"
                            ? "bg-electric/10 text-electric border-electric/40"
                            : "bg-card-surface border-card-border text-muted-foreground hover:border-electric/30 hover:text-electric"
                            }`}
                    >
                        History
                    </button>
                </div>
            </div>

            {/* Content */}
            {viewMode === "create" && (
                <div className="max-w-4xl mx-auto">
                    <div className="bg-card-surface border border-card-border p-10 rounded-sm shadow-2xl relative overflow-hidden">
                        <div className="absolute top-0 left-0 w-full h-[1px] bg-gradient-to-r from-transparent via-primary/30 to-transparent" />

                        <form onSubmit={handleCreateAssessment} className="space-y-10">
                            {/* Assessment Type */}
                            <div>
                                <label className="block text-[13px] font-medium text-muted-foreground mb-4">
                                    Assessment Type
                                </label>
                                <div className="grid grid-cols-2 gap-4">
                                    {ASSESSMENT_TYPES.map((type) => (
                                        <label
                                            key={type.id}
                                            className={`group p-5 rounded-sm border cursor-pointer transition-all duration-300 relative overflow-hidden ${formData.type === type.id
                                                ? "border-primary bg-primary/5 shadow-md"
                                                : "border-card-border hover:border-primary/40 bg-muted/10"
                                                }`}
                                        >
                                            <input
                                                type="radio"
                                                name="type"
                                                value={type.id}
                                                checked={formData.type === type.id}
                                                onChange={(e) =>
                                                    setFormData({ ...formData, type: e.target.value as AssessmentType })
                                                }
                                                className="hidden"
                                            />
                                            {formData.type === type.id && (
                                                <div className="absolute top-0 right-0 w-8 h-8 bg-primary/20 rotate-45 translate-x-4 -translate-y-4" />
                                            )}
                                            <div className="font-bold text-[13px] text-foreground/90 group-hover:text-primary transition-colors">
                                                {type.label}
                                            </div>
                                            <div className="text-[11px] font-medium text-muted-foreground/60 mt-2 leading-relaxed">{type.description}</div>
                                        </label>
                                    ))}
                                </div>
                            </div>

                            {/* Target & Scope in Grid */}
                            <div className="grid grid-cols-2 gap-8">
                                <div>
                                    <label className="block text-[13px] font-medium text-muted-foreground mb-3">
                                        Target URL
                                    </label>
                                    <input
                                        type="text"
                                        value={formData.target}
                                        onChange={(e) => setFormData({ ...formData, target: e.target.value })}
                                        placeholder="https://example.com"
                                        required
                                        className="w-full px-5 py-3 bg-muted/20 border border-card-border rounded-sm focus:outline-none focus:border-neon focus:bg-muted/30 transition-all text-[13px] font-medium text-foreground placeholder:text-muted-foreground/40"
                                    />
                                </div>

                                <div>
                                    <label className="block text-[13px] font-medium text-muted-foreground mb-3">
                                        Scope
                                    </label>
                                    <input
                                        type="text"
                                        value={formData.scope}
                                        onChange={(e) => setFormData({ ...formData, scope: e.target.value })}
                                        placeholder="/api/*, /admin/* (comma-separated)"
                                        className="w-full px-5 py-3 bg-muted/20 border border-card-border rounded-sm focus:outline-none focus:border-neon focus:bg-muted/30 transition-all text-[13px] font-medium text-foreground placeholder:text-muted-foreground/40"
                                    />
                                </div>
                            </div>

                            {/* Constraints */}
                            <div>
                                <label className="block text-[13px] font-medium text-muted-foreground mb-3">
                                    Constraints
                                </label>
                                <input
                                    type="text"
                                    value={formData.constraints}
                                    onChange={(e) => setFormData({ ...formData, constraints: e.target.value })}
                                    placeholder="No DoS attacks, production hours only"
                                    className="w-full px-5 py-3 bg-muted/20 border border-card-border rounded-sm focus:outline-none focus:border-amber-500 focus:bg-muted/30 transition-all text-[13px] font-medium text-foreground placeholder:text-muted-foreground/40"
                                />
                            </div>

                            {/* Error */}
                            {error && (
                                <div className="p-4 bg-siren/10 border border-siren/30 rounded-sm text-siren text-[12px] font-medium">
                                    Critical Error: {error}
                                </div>
                            )}

                            {/* Execution Strategy */}
                            <div className="space-y-6">
                                <label className="block text-[13px] font-medium text-muted-foreground">
                                    Execution Strategy
                                </label>
                                <div className="grid grid-cols-2 gap-8">
                                    <div className="bg-muted/10 border border-card-border p-5 rounded-sm flex items-center justify-between">
                                        <div>
                                            <div className="text-[13px] font-bold text-foreground mb-1">Schedule Recurring Assessment</div>
                                            <div className="text-[10px] text-muted-foreground">Automate this assessment on a schedule</div>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => setIsScheduled(!isScheduled)}
                                            className={cn(
                                                "w-12 h-6 rounded-full transition-all relative",
                                                isScheduled ? "bg-neon" : "bg-muted-foreground/20"
                                            )}
                                        >
                                            <div className={cn(
                                                "absolute top-1 w-4 h-4 bg-white rounded-full transition-all",
                                                isScheduled ? "left-7" : "left-1"
                                            )} />
                                        </button>
                                    </div>

                                    {isScheduled && (
                                        <div className="bg-muted/10 border border-card-border p-5 rounded-sm">
                                            <div className="text-[10px] font-bold text-muted-foreground uppercase mb-2">Interval Pattern</div>
                                            <Select
                                                value={scheduleCron}
                                                onValueChange={setScheduleCron}
                                            >
                                                <SelectTrigger className="w-full h-8 px-0 bg-transparent border-none text-xs font-bold text-primary focus:ring-0 focus:outline-none shadow-none">
                                                    <SelectValue placeholder="Select Interval" />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="0 0 * * *">Daily at Midnight</SelectItem>
                                                    <SelectItem value="0 0 * * 0">Weekly (Sunday)</SelectItem>
                                                    <SelectItem value="0 0 1 * *">Monthly (1st)</SelectItem>
                                                    <SelectItem value="*/15 * * * *">Turbo (Every 15m - Admin Only)</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* Scan Intensity Slider */}
                            <div>
                                <label className="block text-[13px] font-medium text-muted-foreground mb-4">
                                    Scan Intensity
                                </label>
                                <ScanIntensitySlider
                                    value={scanIntensity}
                                    onChange={setScanIntensity}
                                    disabled={isCreating}
                                />
                            </div>

                            {/* Submit */}
                            <button
                                type="submit"
                                disabled={isCreating || !formData.target}
                                className="w-full py-4 bg-neon/10 border border-neon/30 text-neon font-bold text-sm rounded-sm hover:bg-neon/20 hover:border-neon/60 hover:shadow-lg transition-all duration-300 disabled:opacity-20 disabled:cursor-not-allowed flex items-center justify-center gap-3 shadow-md group"
                                onMouseEnter={() => flameRef.current?.startAnimation()}
                                onMouseLeave={() => flameRef.current?.stopAnimation()}
                            >
                                {isCreating ? (
                                    <span className="flex items-center gap-4">
                                        <Loader2 className="w-5 h-5 animate-spin" />
                                        Creating assessment...
                                    </span>
                                ) : (
                                    <>
                                        <FlameIcon
                                            ref={flameRef}
                                            size={16}
                                            className="group-hover:scale-110 transition-transform"
                                        />
                                        Start Assessment
                                    </>
                                )}
                            </button>
                        </form>
                    </div>
                </div>
            )}

            {viewMode === "executing" && activePlanId && (
                <AssessmentLive
                    planId={activePlanId}
                    isNew={formData.target !== "" && !history.some(h => h.id === activePlanId)}
                    isPlayback={history.some(h => h.id === activePlanId && h.status === "COMPLETED")}
                    scanIntensity={scanIntensity}
                    onComplete={handleComplete}
                />
            )}

            {viewMode === "report" && activePlanId && (
                <div className="flex flex-col items-center justify-center py-20 text-center animate-in fade-in zoom-in-95 duration-700 relative overflow-hidden">
                    <div className="absolute inset-0 bg-[url('/grid.svg')] opacity-[0.02] pointer-events-none" />

                    <div className="relative mb-12 group">
                        <div className="absolute inset-0 bg-neon/20 blur-3xl rounded-full group-hover:bg-neon/30 transition-all duration-1000" />
                        <div className="w-24 h-24 bg-card-surface border-2 border-neon text-neon rounded-sm flex items-center justify-center relative z-10 neon-glow animate-prism-glow">
                            {/* Auto-animating Checked Icon */}
                            <CheckedIcon size={48} />
                        </div>
                        {/* Industrial Accents */}
                        <div className="absolute -top-2 -left-2 w-4 h-4 border-t-2 border-l-2 border-neon/50" />
                        <div className="absolute -bottom-2 -right-2 w-4 h-4 border-b-2 border-r-2 border-neon/50" />
                    </div>

                    <h2 className="text-3xl font-bold mb-4 text-foreground">
                        Assessment Complete
                    </h2>
                    <p className="text-sm font-medium text-muted-foreground mb-12 max-w-md">
                        Your security assessment has completed successfully.
                        View the report for detailed findings and recommendations.
                    </p>

                    <div className="flex flex-wrap justify-center gap-6 relative z-10">
                        <button
                            onClick={async () => {
                                try {
                                    // Use HTML format which doesn't require puppeteer
                                    // User can print to PDF from the browser
                                    const response = await fetch(`/api/proxy/assessment/${activePlanId}/report?format=html`, {
                                        method: 'GET',
                                        credentials: 'include',
                                    });
                                    if (!response.ok) {
                                        const errorData = await response.json().catch(() => null);
                                        console.error("Report error:", errorData);
                                        throw new Error(errorData?.error?.message || "Failed to generate report");
                                    }
                                    // Get HTML and open in new window for printing
                                    const html = await response.text();
                                    const win = window.open('', '_blank');
                                    if (win) {
                                        win.document.write(html);
                                        win.document.close();
                                    } else {
                                        // Fallback: download as HTML file
                                        const blob = new Blob([html], { type: 'text/html' });
                                        const url = window.URL.createObjectURL(blob);
                                        const a = document.createElement("a");
                                        a.href = url;
                                        a.download = `assessment-${activePlanId}-report.html`;
                                        document.body.appendChild(a);
                                        a.click();
                                        document.body.removeChild(a);
                                        window.URL.revokeObjectURL(url);
                                    }
                                } catch (err: any) {
                                    console.error("Download failed:", err);
                                    alert(err.message || "Failed to generate report. Please try again.");
                                }
                            }}
                            className="px-8 py-3 bg-neon/10 border border-neon/40 text-neon text-xs font-bold rounded-sm hover:bg-neon/20 transition-all duration-300 flex items-center gap-3"
                            onMouseEnter={() => bookRef.current?.startAnimation()}
                            onMouseLeave={() => bookRef.current?.stopAnimation()}
                        >
                            <BookIcon ref={bookRef} size={16} /> View Report
                        </button>
                        <ReportCustomizer planId={activePlanId} />
                        <button
                            onClick={() => setViewMode("create")}
                            className="px-8 py-3 bg-background/50 border border-card-border text-muted-foreground text-xs font-bold rounded-sm hover:border-primary/40 hover:text-primary transition-all duration-300"
                        >
                            New Assessment
                        </button>
                    </div>

                    {/* Background Data Decoy */}
                    <div className="absolute bottom-10 left-1/2 -translate-x-1/2 w-full max-w-2xl flex justify-between px-10 opacity-10 pointer-events-none">
                        <div className="text-[10px] font-medium text-muted-foreground">Encryption: AES-256-GCM</div>
                        <div className="text-[10px] font-medium text-muted-foreground">Integrity Signature: Verified</div>
                        <div className="text-[10px] font-medium text-muted-foreground">Clearance: Level 5</div>
                    </div>
                </div>
            )}

            {viewMode === "history" && (
                <div className="space-y-10">
                    {/* Statistics Header - High Density */}
                    <div className="grid grid-cols-3 gap-6">
                        <div className="bg-card-surface border border-card-border p-6 rounded-sm relative overflow-hidden group">
                            <div className="absolute top-0 right-0 w-16 h-16 bg-gradient-to-bl from-electric/10 to-transparent" />
                            <h3 className="text-xs font-bold text-muted-foreground mb-4">Total Assessments</h3>
                            <div className="text-4xl font-bold text-electric tracking-tight leading-none">{history.length}</div>
                            <p className="text-[10px] font-medium text-muted-foreground/60 mt-4">Historical record count</p>
                        </div>
                        <div className="bg-card-surface border border-card-border p-6 rounded-sm relative overflow-hidden group">
                            <div className="absolute top-0 right-0 w-16 h-16 bg-gradient-to-bl from-neon/10 to-transparent" />
                            <h3 className="text-xs font-bold text-muted-foreground mb-4">Completed</h3>
                            <div className="text-4xl font-bold text-neon tracking-tight leading-none">
                                {history.filter(h => h.status === 'COMPLETED').length}
                            </div>
                            <p className="text-[10px] font-medium text-muted-foreground/60 mt-4">Integrity verified</p>
                        </div>
                        <div className="bg-card-surface border border-card-border p-6 rounded-sm relative overflow-hidden group">
                            <div className="absolute top-0 right-0 w-16 h-16 bg-gradient-to-bl from-amber-500/10 to-transparent" />
                            <h3 className="text-xs font-bold text-muted-foreground mb-4">In Progress</h3>
                            <div className="text-4xl font-bold text-amber-500 tracking-tight leading-none">
                                {history.filter(h => h.status !== 'COMPLETED').length}
                            </div>
                            <p className="text-[10px] font-medium text-muted-foreground/60 mt-4">Currently executing</p>
                        </div>
                    </div>

                    {/* Assessment List */}
                    {history.length === 0 ? (
                        <div className="bg-card-surface border border-card-border p-20 text-center rounded-sm relative overflow-hidden">
                            <div className="absolute inset-0 bg-[url('/grid.svg')] opacity-[0.02] pointer-events-none" />
                            <div className="text-muted-foreground/20 mb-6 flex justify-center">
                                <BookIcon size={96} />
                            </div>
                            <p className="text-foreground/60 text-lg font-bold">No assessment history</p>
                            <p className="text-sm font-medium text-muted-foreground mt-2">Start your first assessment to generate history</p>
                            <button
                                onClick={() => setViewMode("create")}
                                className="mt-8 px-8 py-3 bg-neon/10 border border-neon/30 text-neon font-bold text-xs rounded-sm hover:bg-neon/20 transition-all duration-300"
                            >
                                Start Assessment
                            </button>
                        </div>
                    ) : (
                        <div className="space-y-4">
                            {history.map((item, index) => (
                                <HistoryItemWrapper key={item.id} item={item} index={index} setActivePlanId={setActivePlanId} setViewMode={setViewMode} />
                            ))}
                        </div>
                    )}
                </div>
            )}

            <style jsx>{`
                @keyframes slideIn {
                    from {
                        opacity: 0;
                        transform: translateY(-10px);
                    }
                    to {
                        opacity: 1;
                        transform: translateY(0);
                    }
                }
            `}</style>
        </div>
    );
}

function HistoryItemWrapper({ item, index, setActivePlanId, setViewMode }: { item: any, index: number, setActivePlanId: any, setViewMode: any }) {
    // We can use hover to animate the status icon
    const iconRef = useRef<AnimatedIconHandle>(null);
    const viewRef = useRef<AnimatedIconHandle>(null);

    // Determine which animated icon to use for status
    // Running -> Histogram (Activity)
    // Completed -> Checked
    // Default (Failed) -> Maybe just static alert for now or Checked (hidden)

    // Actually, for the list, we want subtle integration.
    // Let's use ChartHistogram for Running/In Progress and Checked for Completed.

    return (
        <div
            className="bg-card-surface border border-card-border p-5 flex items-center justify-between hover:border-primary/40 transition-all duration-500 group rounded-sm relative overflow-hidden"
            style={{
                animation: `slideIn 0.4s ease-out ${index * 0.05}s backwards`,
            }}
            onMouseEnter={() => {
                iconRef.current?.startAnimation();
                viewRef.current?.startAnimation();
            }}
            onMouseLeave={() => {
                iconRef.current?.stopAnimation();
                viewRef.current?.stopAnimation();
            }}
        >
            <div className="flex items-center gap-8 flex-1">
                {/* Status Indicator Bar */}
                <div className={cn(
                    "w-1.5 h-16 transition-all duration-700",
                    item.status === 'COMPLETED' ? 'bg-neon shadow-[0_0_10px_var(--neon)]' :
                        item.status === 'RUNNING' ? 'bg-electric animate-pulse shadow-[0_0_10px_var(--electric)]' :
                            'bg-siren shadow-[0_0_10px_var(--siren)]'
                )} />

                <div className="flex-1">
                    <div className="flex items-center gap-4 mb-3">
                        <span className="text-base font-bold text-foreground group-hover:text-primary transition-colors">
                            {item.target}
                        </span>
                        <span className="text-[10px] px-2 py-0.5 rounded-[1px] bg-muted/20 border border-card-border text-muted-foreground font-medium">
                            {item.type}
                        </span>
                        {item.sourceType === "mitre" && (
                            <span className="text-[10px] px-2 py-0.5 rounded-[1px] bg-indigo-950 border border-indigo-800 text-indigo-400 font-bold flex items-center gap-1">
                                <Shield className="h-3 w-3" />
                                MITRE
                            </span>
                        )}
                    </div>
                    <div className="flex items-center gap-8 text-[10px]">
                        <span className="flex items-center gap-2 font-mono font-bold text-muted-foreground">
                            <Clock className="h-3 w-3 text-primary/40" />
                            {new Date(item.createdAt).toLocaleString('en-GB', {
                                year: 'numeric', month: '2-digit', day: '2-digit',
                                hour: '2-digit', minute: '2-digit', second: '2-digit'
                            })}
                        </span>
                        <span className={cn(
                            "flex items-center gap-2 font-bold",
                            item.status === 'COMPLETED' ? 'text-neon' :
                                item.status === 'RUNNING' ? 'text-electric' :
                                    'text-siren'
                        )}>
                            {item.status === 'COMPLETED' && <CheckedIcon ref={iconRef} size={14} />}
                            {item.status === 'RUNNING' && <ChartHistogramIcon ref={iconRef} size={14} />}
                            {item.status !== 'COMPLETED' && item.status !== 'RUNNING' && <Activity className="h-3 w-3" />}
                            {item.status}
                        </span>
                    </div>
                </div>
            </div>

            <div className="flex gap-4">
                <button
                    onClick={() => {
                        setActivePlanId(item.id);
                        setViewMode("report");
                    }}
                    className="px-4 py-2 text-xs font-bold bg-background/50 border border-card-border hover:border-primary/40 text-muted-foreground hover:text-primary rounded-sm transition-all"
                >
                    View Report
                </button>
                <button
                    onClick={() => {
                        setActivePlanId(item.id);
                        setViewMode("executing");
                    }}
                    className="px-4 py-2 text-xs font-bold bg-primary/10 border border-primary/30 text-primary hover:bg-primary/20 rounded-sm transition-all flex items-center gap-2"
                >
                    <ChartHistogramIcon ref={viewRef} size={14} /> View Details
                </button>
            </div>
        </div>
    );
}

export default function AssessmentsPage() {
    return (
        <Suspense fallback={<div className="p-6">Loading Assessments...</div>}>
            <AssessmentsContent />
        </Suspense>
    );
}
