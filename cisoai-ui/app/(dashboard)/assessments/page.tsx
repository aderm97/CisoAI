/**
 * Assessments Page - Create and view security assessments
 */

"use client";

import { useState, useEffect } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import AssessmentLive from "@/components/assessment-live";
import type { AssessmentType } from "@/types/assessment";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";

const ASSESSMENT_TYPES: { id: AssessmentType; label: string; description: string }[] = [
    { id: "web-app-pentest", label: "Web Application Pentest", description: "OWASP-based web security testing" },
    { id: "api-pentest", label: "API Security Testing", description: "REST/GraphQL security assessment" },
    { id: "external-vapt", label: "External VAPT", description: "External vulnerability assessment" },
    { id: "internal-vapt", label: "Internal VAPT", description: "Internal network assessment" },
    { id: "cloud-audit", label: "Cloud Security Audit", description: "AWS/Azure/GCP configuration review" },
    { id: "code-review", label: "Security Code Review", description: "Static code analysis" },
];

type ViewMode = "create" | "executing" | "history";

export default function AssessmentsPage() {
    const searchParams = useSearchParams();
    const router = useRouter();

    // Get planId from URL if present
    const urlPlanId = searchParams.get("planId");

    const [viewMode, setViewMode] = useState<ViewMode>(urlPlanId ? "executing" : "create");
    const [activePlanId, setActivePlanId] = useState<string | null>(urlPlanId);
    const [isCreating, setIsCreating] = useState(false);
    const [error, setError] = useState<string | null>(null);

    // Sync URL with state
    useEffect(() => {
        if (activePlanId && viewMode === "executing") {
            router.replace(`/assessments?planId=${activePlanId}`, { scroll: false });
        } else if (viewMode === "create" && urlPlanId) {
            router.replace("/assessments", { scroll: false });
        }
    }, [activePlanId, viewMode, router, urlPlanId]);

    // Form state
    const [formData, setFormData] = useState({
        type: "web-app-pentest" as AssessmentType,
        target: "",
        scope: "",
        constraints: "",
    });

    // Create and start assessment
    const handleCreateAssessment = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsCreating(true);
        setError(null);

        try {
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
        setViewMode("create");
        setActivePlanId(null);
    };

    return (
        <div className="p-6 h-full">
            {/* Header */}
            <div className="flex items-center justify-between mb-6">
                <div>
                    <h1 className="text-2xl font-bold">🎯 Assessments</h1>
                    <p className="text-gray-400 text-sm mt-1">
                        Create and execute security assessments
                    </p>
                </div>
                <div className="flex gap-2">
                    <button
                        onClick={() => setViewMode("create")}
                        className={`px-4 py-2 text-sm rounded-lg transition ${viewMode === "create"
                            ? "bg-blue-600 text-white"
                            : "bg-gray-800 text-gray-300 hover:bg-gray-700"
                            }`}
                    >
                        New Assessment
                    </button>
                    <button
                        onClick={() => setViewMode("history")}
                        className={`px-4 py-2 text-sm rounded-lg transition ${viewMode === "history"
                            ? "bg-blue-600 text-white"
                            : "bg-gray-800 text-gray-300 hover:bg-gray-700"
                            }`}
                    >
                        History
                    </button>
                </div>
            </div>

            {/* Content */}
            {viewMode === "create" && (
                <div className="max-w-2xl">
                    <form onSubmit={handleCreateAssessment} className="space-y-6">
                        {/* Assessment Type */}
                        <div>
                            <label className="block text-sm font-medium mb-2">Assessment Type</label>
                            <div className="grid grid-cols-2 gap-3">
                                {ASSESSMENT_TYPES.map((type) => (
                                    <label
                                        key={type.id}
                                        className={`p-4 rounded-lg border cursor-pointer transition ${formData.type === type.id
                                            ? "border-blue-500 bg-blue-500/10"
                                            : "border-gray-700 hover:border-gray-600"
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
                                        <div className="font-medium">{type.label}</div>
                                        <div className="text-sm text-gray-400">{type.description}</div>
                                    </label>
                                ))}
                            </div>
                        </div>

                        {/* Target */}
                        <div>
                            <label className="block text-sm font-medium mb-2">Target URL</label>
                            <input
                                type="text"
                                value={formData.target}
                                onChange={(e) => setFormData({ ...formData, target: e.target.value })}
                                placeholder="https://example.com"
                                required
                                className="w-full px-4 py-3 bg-gray-900 border border-gray-700 rounded-lg focus:outline-none focus:border-blue-500"
                            />
                        </div>

                        {/* Scope */}
                        <div>
                            <label className="block text-sm font-medium mb-2">Scope (comma-separated)</label>
                            <input
                                type="text"
                                value={formData.scope}
                                onChange={(e) => setFormData({ ...formData, scope: e.target.value })}
                                placeholder="example.com, api.example.com, *.example.com"
                                className="w-full px-4 py-3 bg-gray-900 border border-gray-700 rounded-lg focus:outline-none focus:border-blue-500"
                            />
                        </div>

                        {/* Constraints */}
                        <div>
                            <label className="block text-sm font-medium mb-2">Constraints (optional)</label>
                            <input
                                type="text"
                                value={formData.constraints}
                                onChange={(e) => setFormData({ ...formData, constraints: e.target.value })}
                                placeholder="No DoS attacks, Production system - be careful"
                                className="w-full px-4 py-3 bg-gray-900 border border-gray-700 rounded-lg focus:outline-none focus:border-blue-500"
                            />
                        </div>

                        {/* Error */}
                        {error && (
                            <div className="p-4 bg-red-500/10 border border-red-500/20 rounded-lg text-red-400">
                                {error}
                            </div>
                        )}

                        {/* Submit */}
                        <button
                            type="submit"
                            disabled={isCreating || !formData.target}
                            className="w-full py-3 bg-gradient-to-r from-blue-600 to-purple-600 text-white font-semibold rounded-lg hover:opacity-90 transition disabled:opacity-50"
                        >
                            {isCreating ? "Creating Plan..." : "🚀 Start Assessment"}
                        </button>
                    </form>
                </div>
            )}

            {viewMode === "executing" && activePlanId && (
                <AssessmentLive planId={activePlanId} onComplete={handleComplete} />
            )}

            {viewMode === "history" && (
                <div className="text-gray-400 text-center py-12">
                    <p>Assessment history will appear here.</p>
                    <p className="text-sm mt-2">Start an assessment to see results.</p>
                </div>
            )}
        </div>
    );
}
