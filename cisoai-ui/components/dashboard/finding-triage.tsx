"use client";

import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, Clock, ShieldAlert, Tag, MessageSquare } from "lucide-react";
import { cn } from "@/lib/utils";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";

export function FindingTriage() {
    const [findings, setFindings] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [selectedFinding, setSelectedFinding] = useState<any>(null);
    const [triageNote, setTriageNote] = useState("");

    const fetchFindings = async () => {
        try {
            const res = await fetch(`${API_URL}/api/findings`);
            const data = await res.json();
            setFindings(data);
        } catch (err) {
            console.error("Failed to fetch findings", err);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchFindings();
    }, []);

    const handleTriage = async (id: string, status: string) => {
        try {
            await fetch(`${API_URL}/api/finding/${id}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ status, triageNote })
            });
            setSelectedFinding(null);
            setTriageNote("");
            fetchFindings();
        } catch (err) {
            console.error("Failed to triage finding", err);
        }
    };

    if (loading) return <div className="p-8 text-center opacity-50">Initializing Triage Stream...</div>;

    return (
        <div className="flex flex-col h-full glass rounded-2xl overflow-hidden">
            <div className="p-6 border-b border-border/50 flex items-center justify-between bg-muted/10">
                <div className="flex items-center gap-3">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber/20 text-amber">
                        <ShieldAlert className="h-4 w-4" />
                    </div>
                    <div>
                        <h3 className="text-sm font-bold text-foreground leading-none">Vulnerability Triage</h3>
                        <p className="text-[10px] text-muted-foreground uppercase font-bold tracking-tighter mt-1">Actionable Intelligence Flow</p>
                    </div>
                </div>
                <div className="text-[10px] bg-amber/10 text-amber px-2 py-0.5 rounded border border-amber/30 font-bold">
                    {findings.filter(f => f.status === 'OPEN').length} ACTION REQUIRED
                </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {findings.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-center p-8 opacity-50">
                        <CheckCircle2 className="h-8 w-8 text-emerald mb-2" />
                        <p className="text-xs font-bold text-muted-foreground uppercase tracking-widest">Environment Secure</p>
                    </div>
                ) : (
                    findings.map((finding) => (
                        <div
                            key={finding.id}
                            className={cn(
                                "p-4 rounded-xl border border-border/50 bg-muted/5 hover:bg-muted/10 transition-all cursor-pointer group",
                                selectedFinding?.id === finding.id && "border-amber/50 bg-amber/5"
                            )}
                            onClick={() => setSelectedFinding(finding)}
                        >
                            <div className="flex items-start justify-between">
                                <div className="space-y-1">
                                    <div className="flex items-center gap-2">
                                        <span className={cn(
                                            "text-[9px] font-black px-1.5 py-0.5 rounded",
                                            finding.severity === "CRITICAL" ? "bg-crimson text-white" :
                                                finding.severity === "HIGH" ? "bg-amber text-black" :
                                                    "bg-blue-600 text-white"
                                        )}>
                                            {finding.severity}
                                        </span>
                                        <span className="text-[10px] text-muted-foreground font-bold uppercase tracking-tighter">
                                            {finding.assessment?.target || "Unknown"}
                                        </span>
                                    </div>
                                    <h4 className="text-sm font-bold text-foreground group-hover:text-primary transition-colors">{finding.title}</h4>
                                    <p className="text-xs text-muted-foreground line-clamp-1">{finding.description}</p>
                                </div>
                                <div className={cn(
                                    "text-[9px] font-bold px-1.5 py-0.5 rounded border",
                                    finding.status === "OPEN" ? "border-amber/30 text-amber bg-amber/5" : "border-emerald/30 text-emerald bg-emerald/5"
                                )}>
                                    {finding.status}
                                </div>
                            </div>

                            {selectedFinding?.id === finding.id && (
                                <div className="mt-4 pt-4 border-t border-border/50 space-y-4 animate-in fade-in slide-in-from-top-2">
                                    <div className="space-y-2">
                                        <label className="text-[10px] font-bold text-muted-foreground uppercase">Triage Note</label>
                                        <textarea
                                            className="w-full bg-black/40 border border-border/50 rounded-lg p-3 text-xs focus:outline-none focus:border-amber/50"
                                            placeholder="Add technical notes, remediation assignment, or triage decision..."
                                            value={triageNote}
                                            onChange={(e) => setTriageNote(e.target.value)}
                                            onClick={(e) => e.stopPropagation()}
                                        />
                                    </div>
                                    <div className="flex gap-2">
                                        <button
                                            onClick={(e) => { e.stopPropagation(); handleTriage(finding.id, "TRIAGED"); }}
                                            className="flex-1 py-1.5 bg-amber/20 border border-amber/30 text-amber text-[10px] font-bold rounded-lg hover:bg-amber/30 transition-all uppercase"
                                        >
                                            Mark as Triaged
                                        </button>
                                        <button
                                            onClick={(e) => { e.stopPropagation(); handleTriage(finding.id, "REMEDIATED"); }}
                                            className="flex-1 py-1.5 bg-emerald/20 border border-emerald/30 text-emerald text-[10px] font-bold rounded-lg hover:bg-emerald/30 transition-all uppercase"
                                        >
                                            Remediated
                                        </button>
                                        <button
                                            onClick={(e) => { e.stopPropagation(); setSelectedFinding(null); }}
                                            className="px-3 py-1.5 bg-muted/20 border border-border text-muted-foreground text-[10px] font-bold rounded-lg hover:bg-muted/30 transition-all uppercase"
                                        >
                                            Cancel
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                    ))
                )}
            </div>
        </div>
    );
}
