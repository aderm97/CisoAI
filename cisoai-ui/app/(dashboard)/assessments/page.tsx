/**
 * Assessments Page - Create and view security assessments
 */

"use client";

import { useState, useEffect, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import AssessmentLive from "@/components/assessment-live";
import type { AssessmentType } from "@/types/assessment";
import {
    Zap,
    CheckCircle2,
    XCircle,
    AlertCircle,
    Clock,
    ChevronRight,
    FileText,
    Activity
} from "lucide-react";
import { ScanIntensitySlider, type ScanIntensity } from "@/components/ui/scan-intensity-slider";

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

    // Fetch history
    useEffect(() => {
        if (viewMode === "history") {
            fetch(`${API_URL}/api/assessments`)
                .then(res => res.json())
                .then(data => setHistory(data))
                .catch(err => console.error("Failed to fetch history:", err));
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

            // Create plan
            const planResponse = await fetch(`${API_URL}/api/assessment/plan`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    type: formData.type,
                    target: formData.target,
                    scope: formData.scope.split(",").map((s) => s.trim()).filter(Boolean),
                    constraints: formData.constraints.split(",").map((s) => s.trim()).filter(Boolean),
                }),
            });

            if (!planResponse.ok) {
                const err = await planResponse.json();
                throw new Error(err.error || "Failed to create plan");
            }

            const plan = await planResponse.json();
            setActivePlanId(plan.planId);
            setViewMode("executing");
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
        <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-1000">
            {/* War Room Header */}
            <div className="flex items-center justify-between">
                <div>
                    <h1 className="text-4xl font-black text-foreground tracking-tight">
                        ASSESSMENT CENTER
                    </h1>
                    <p className="text-gray-500 font-medium uppercase text-[10px] tracking-[0.2em] mt-2">
                        Initiate & Monitor Security Operations
                    </p>
                </div>
                <div className="flex gap-3">
                    <button
                        onClick={() => setViewMode("create")}
                        className={`px-6 py-3 text-sm font-semibold rounded-2xl transition-all duration-300 ${viewMode === "create"
                            ? "bg-[#B7E4C7]/10 text-[#B7E4C7] border border-[#B7E4C7]/30 mint-glow"
                            : "war-room-card hover:border-[#B7E4C7]/20"
                            }`}
                    >
                        + New Scan
                    </button>
                    <button
                        onClick={() => setViewMode("history")}
                        className={`px-6 py-3 text-sm font-semibold rounded-2xl transition-all duration-300 ${viewMode === "history"
                            ? "bg-[#C3C4FF]/10 text-[#C3C4FF] border border-[#C3C4FF]/30 lilac-glow"
                            : "war-room-card hover:border-[#C3C4FF]/20"
                            }`}
                    >
                        History
                    </button>
                </div>
            </div>

            {/* Content */}
            {viewMode === "create" && (
                <div className="max-w-3xl mx-auto">
                    <div className="war-room-card p-8">
                        <form onSubmit={handleCreateAssessment} className="space-y-8">
                            {/* Assessment Type */}
                            <div>
                                <label className="block text-sm font-semibold text-gray-300 mb-4 uppercase tracking-wider">
                                    Assessment Type
                                </label>
                                <div className="grid grid-cols-2 gap-4">
                                    {ASSESSMENT_TYPES.map((type) => (
                                        <label
                                            key={type.id}
                                            className={`group p-5 rounded-2xl border cursor-pointer transition-all duration-300 ${formData.type === type.id
                                                ? "border-[#C3C4FF] bg-[#C3C4FF]/5 lilac-glow"
                                                : "border-[#2A2B2E] hover:border-[#C3C4FF]/30 bg-[#0A0B0D]/40"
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
                                            <div className="font-semibold text-gray-200 group-hover:text-[#C3C4FF] transition-colors">
                                                {type.label}
                                            </div>
                                            <div className="text-xs text-gray-500 mt-1">{type.description}</div>
                                        </label>
                                    ))}
                                </div>
                            </div>

                            {/* Target */}
                            <div>
                                <label className="block text-sm font-semibold text-gray-300 mb-3 uppercase tracking-wider">
                                    Target URL
                                </label>
                                <input
                                    type="text"
                                    value={formData.target}
                                    onChange={(e) => setFormData({ ...formData, target: e.target.value })}
                                    placeholder="https://example.com"
                                    required
                                    className="w-full px-5 py-4 bg-[#0A0B0D] border border-[#2A2B2E] rounded-2xl focus:outline-none focus:border-[#B7E4C7] focus:ring-2 focus:ring-[#B7E4C7]/20 transition-all duration-300 text-gray-200 placeholder:text-gray-600"
                                />
                            </div>

                            {/* Scope */}
                            <div>
                                <label className="block text-sm font-semibold text-gray-300 mb-3 uppercase tracking-wider">
                                    Scope <span className="text-gray-600">(comma-separated)</span>
                                </label>
                                <input
                                    type="text"
                                    value={formData.scope}
                                    onChange={(e) => setFormData({ ...formData, scope: e.target.value })}
                                    placeholder="example.com, api.example.com, *.example.com"
                                    className="w-full px-5 py-4 bg-[#0A0B0D] border border-[#2A2B2E] rounded-2xl focus:outline-none focus:border-[#B7E4C7] focus:ring-2 focus:ring-[#B7E4C7]/20 transition-all duration-300 text-gray-200 placeholder:text-gray-600 font-mono text-sm"
                                />
                            </div>

                            {/* Constraints */}
                            <div>
                                <label className="block text-sm font-semibold text-gray-300 mb-3 uppercase tracking-wider">
                                    Constraints <span className="text-gray-600">(optional)</span>
                                </label>
                                <input
                                    type="text"
                                    value={formData.constraints}
                                    onChange={(e) => setFormData({ ...formData, constraints: e.target.value })}
                                    placeholder="No DoS attacks, Production system - be careful"
                                    className="w-full px-5 py-4 bg-[#0A0B0D] border border-[#2A2B2E] rounded-2xl focus:outline-none focus:border-[#f59e0b] focus:ring-2 focus:ring-[#f59e0b]/20 transition-all duration-300 text-gray-200 placeholder:text-gray-600"
                                />
                            </div>

                            {/* Error */}
                            {error && (
                                <div className="p-5 bg-[#FF8B8B]/10 border border-[#FF8B8B]/30 rounded-2xl text-[#FF8B8B] coral-glow">
                                    {error}
                                </div>
                            )}

                            {/* Scan Intensity Slider */}
                            <div>
                                <label className="block text-sm font-semibold text-gray-300 mb-4 uppercase tracking-wider">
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
                                className="w-full py-5 bg-[#B7E4C7]/10 border border-[#B7E4C7]/30 text-[#B7E4C7] font-bold uppercase tracking-widest rounded-2xl hover:bg-[#B7E4C7]/20 hover:border-[#B7E4C7]/50 hover:shadow-lg hover:shadow-[#B7E4C7]/20 transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-3 mint-glow"
                            >
                                {isCreating ? (
                                    <span className="flex items-center gap-3">
                                        <div className="w-5 h-5 border-2 border-[#B7E4C7] border-t-transparent rounded-full animate-spin" />
                                        Initializing Neural Engine...
                                    </span>
                                ) : (
                                    <>
                                        <Zap className="h-5 w-5" /> Initiate Assessment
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
                <div className="flex flex-col items-center justify-center py-12 text-center animate-in fade-in zoom-in duration-300">
                    <div className="w-16 h-16 bg-emerald/10 text-emerald rounded-full flex items-center justify-center mb-4 border border-emerald/20 shadow-[0_0_20px_rgba(16,185,129,0.2)]">
                        <CheckCircle2 className="h-8 w-8" />
                    </div>
                    <h2 className="text-2xl font-bold mb-2">Assessment Complete</h2>
                    <p className="text-gray-400 mb-6">The vulnerability scan has finished. You can now view the executive report.</p>
                    <div className="flex gap-4">
                        <a
                            href={`${API_URL}/api/assessment/${activePlanId}/report`}
                            target="_blank"
                            className="px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition font-medium"
                        >
                            📄 View Executive Report
                        </a>
                        <button
                            onClick={() => setViewMode("create")}
                            className="px-6 py-2 bg-gray-800 text-white rounded-lg hover:bg-gray-700 transition"
                        >
                            New Assessment
                        </button>
                    </div>
                </div>
            )}

            {viewMode === "history" && (
                <div className="space-y-6">
                    {/* Statistics Header */}
                    <div className="grid grid-cols-3 gap-6">
                        <div className="war-room-card p-6">
                            <h3 className="text-xs uppercase tracking-wider text-gray-500 mb-3">Total Assessments</h3>
                            <div className="text-4xl font-bold text-[#C3C4FF]">{history.length}</div>
                            <p className="text-xs text-gray-500 mt-2">All-time scans</p>
                        </div>
                        <div className="war-room-card p-6">
                            <h3 className="text-xs uppercase tracking-wider text-gray-500 mb-3">Completed</h3>
                            <div className="text-4xl font-bold text-[#B7E4C7]">
                                {history.filter(h => h.status === 'COMPLETED').length}
                            </div>
                            <p className="text-xs text-gray-500 mt-2">Successful scans</p>
                        </div>
                        <div className="war-room-card p-6">
                            <h3 className="text-xs uppercase tracking-wider text-gray-500 mb-3">In Progress</h3>
                            <div className="text-4xl font-bold text-[#f59e0b]">
                                {history.filter(h => h.status !== 'COMPLETED').length}
                            </div>
                            <p className="text-xs text-gray-500 mt-2">Running now</p>
                        </div>
                    </div>

                    {/* Assessment List */}
                    {history.length === 0 ? (
                        <div className="war-room-card p-12 text-center">
                            <div className="text-gray-500 mb-4">
                                <FileText className="h-16 w-16 mx-auto opacity-20" />
                            </div>
                            <p className="text-gray-400 text-lg">No assessments in history yet.</p>
                            <p className="text-sm text-gray-600 mt-2">Start an assessment to see results.</p>
                            <button
                                onClick={() => setViewMode("create")}
                                className="mt-6 px-6 py-3 bg-[#B7E4C7]/10 border border-[#B7E4C7]/30 text-[#B7E4C7] font-semibold rounded-2xl hover:bg-[#B7E4C7]/20 transition-all duration-300"
                            >
                                Create First Assessment
                            </button>
                        </div>
                    ) : (
                        <div className="space-y-3">
                            {history.map((item, index) => (
                                <div
                                    key={item.id}
                                    className="war-room-card p-5 flex items-center justify-between hover:border-[#C3C4FF]/30 transition-all duration-300 group"
                                    style={{
                                        animation: `slideIn 0.4s ease-out ${index * 0.05}s backwards`,
                                    }}
                                >
                                    <div className="flex items-center gap-6 flex-1">
                                        {/* Status Indicator */}
                                        <div className={`w-1.5 h-16 rounded-full ${item.status === 'COMPLETED' ? 'bg-[#B7E4C7]' :
                                            item.status === 'RUNNING' ? 'bg-[#C3C4FF] animate-pulse' :
                                                'bg-[#FF8B8B]'
                                            }`} />

                                        <div className="flex-1">
                                            <div className="flex items-center gap-3 mb-2">
                                                <span className="font-semibold text-gray-200 group-hover:text-[#C3C4FF] transition-colors">
                                                    {item.target}
                                                </span>
                                                <span className="text-xs px-2 py-1 rounded-full bg-[#0A0B0D]/60 border border-[#2A2B2E] text-gray-400 uppercase tracking-wider font-mono">
                                                    {item.type}
                                                </span>
                                            </div>
                                            <div className="flex items-center gap-4 text-xs text-gray-500">
                                                <span className="flex items-center gap-1.5">
                                                    <Clock className="h-3 w-3" />
                                                    {new Date(item.createdAt).toLocaleString()}
                                                </span>
                                                <span className={`flex items-center gap-1.5 font-medium ${item.status === 'COMPLETED' ? 'text-[#B7E4C7]' :
                                                    item.status === 'RUNNING' ? 'text-[#C3C4FF]' :
                                                        'text-[#FF8B8B]'
                                                    }`}>
                                                    {item.status === 'COMPLETED' && <CheckCircle2 className="h-3 w-3" />}
                                                    {item.status === 'RUNNING' && <Activity className="h-3 w-3 animate-pulse" />}
                                                    {item.status !== 'COMPLETED' && item.status !== 'RUNNING' && <AlertCircle className="h-3 w-3" />}
                                                    {item.status}
                                                </span>
                                            </div>
                                        </div>
                                    </div>

                                    <div className="flex gap-3">
                                        <button
                                            onClick={() => {
                                                setActivePlanId(item.id);
                                                setViewMode("report");
                                            }}
                                            className="px-4 py-2 text-xs font-semibold bg-[#0A0B0D]/60 hover:bg-[#16171A] border border-[#2A2B2E] hover:border-[#C3C4FF]/30 text-gray-300 hover:text-[#C3C4FF] rounded-xl transition-all duration-300"
                                        >
                                            <FileText className="h-3 w-3 inline mr-1.5" />
                                            Report
                                        </button>
                                        <button
                                            onClick={() => {
                                                setActivePlanId(item.id);
                                                setViewMode("executing");
                                            }}
                                            className="px-4 py-2 text-xs font-semibold bg-[#C3C4FF]/10 hover:bg-[#C3C4FF]/20 border border-[#C3C4FF]/30 text-[#C3C4FF] rounded-xl transition-all duration-300 flex items-center gap-1.5"
                                        >
                                            <Activity className="h-3 w-3" /> Live View
                                        </button>
                                    </div>
                                </div>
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

export default function AssessmentsPage() {
    return (
        <Suspense fallback={<div className="p-6">Loading Assessments...</div>}>
            <AssessmentsContent />
        </Suspense>
    );
}
