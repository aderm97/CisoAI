"use client";

import { ResponsiveContainer, PieChart, Pie, Cell, Label } from "recharts";
import { ShieldAlert, ShieldCheck } from "lucide-react";

const data = [
    { name: "Risk", value: 72, color: "#ef4444" },
    { name: "Safety", value: 28, color: "#1e293b" },
];

export function GlobalRiskGauge() {
    const score = 72; // Out of 100

    return (
        <div className="flex flex-col items-center justify-center p-6 glass rounded-2xl h-full relative overflow-hidden group">
            {/* Background Glow */}
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-48 h-48 bg-primary/20 blur-[60px] rounded-full group-hover:bg-primary/30 transition-all duration-700" />

            <div className="text-center mb-4 z-10">
                <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-widest">Global Risk Score</h3>
                <p className="text-2xl font-black text-foreground mt-1">CRITICAL</p>
            </div>

            <div className="h-[240px] w-full z-10">
                <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                        <Pie
                            data={data}
                            cx="50%"
                            cy="50%"
                            innerRadius={70}
                            outerRadius={90}
                            startAngle={225}
                            endAngle={-45}
                            paddingAngle={0}
                            dataKey="value"
                            stroke="none"
                            cornerRadius={10}
                        >
                            <Cell fill="#ef4444" className="filter drop-shadow-[0_0_8px_rgba(239,68,68,0.5)]" />
                            <Cell fill="#1e293b" />
                            <Label
                                content={({ viewBox }) => {
                                    if (viewBox && "cx" in viewBox && "cy" in viewBox) {
                                        return (
                                            <text
                                                x={viewBox.cx}
                                                y={viewBox.cy}
                                                textAnchor="middle"
                                                dominantBaseline="middle"
                                            >
                                                <tspan
                                                    x={viewBox.cx}
                                                    y={viewBox.cy}
                                                    className="fill-foreground text-5xl font-black tracking-tighter"
                                                >
                                                    {score}
                                                </tspan>
                                                <tspan
                                                    x={viewBox.cx}
                                                    y={(viewBox.cy || 0) + 30}
                                                    className="fill-muted-foreground text-[10px] font-bold uppercase"
                                                >
                                                    Index High
                                                </tspan>
                                            </text>
                                        );
                                    }
                                }}
                            />
                        </Pie>
                    </PieChart>
                </ResponsiveContainer>
            </div>

            <div className="grid grid-cols-2 gap-4 w-full mt-4 z-10">
                <div className="flex flex-col items-center p-3 rounded-xl bg-muted/20 border border-border/50">
                    <ShieldAlert className="h-4 w-4 text-crimson mb-1" />
                    <span className="text-[10px] font-bold text-muted-foreground uppercase">Threats</span>
                    <span className="text-sm font-bold">14 Active</span>
                </div>
                <div className="flex flex-col items-center p-3 rounded-xl bg-muted/20 border border-border/50">
                    <ShieldCheck className="h-4 w-4 text-emerald mb-1" />
                    <span className="text-[10px] font-bold text-muted-foreground uppercase">Hardening</span>
                    <span className="text-sm font-bold">82% Verified</span>
                </div>
            </div>
        </div>
    );
}
