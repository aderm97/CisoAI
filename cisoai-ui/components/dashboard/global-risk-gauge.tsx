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
        <div className="flex flex-col items-center justify-center p-8 bg-card-surface border border-card-border rounded-sm h-full relative overflow-hidden group">
            {/* Prismatic Overlay */}
            <div className="absolute top-0 left-0 w-full h-[1px] bg-gradient-to-r from-transparent via-primary/30 to-transparent" />
            <div className="absolute inset-0 bg-[url('/grid.svg')] opacity-[0.02] pointer-events-none" />

            <div className="text-center mb-8 z-10">
                <h3 className="text-[13px] font-bold text-muted-foreground mb-2">Org Threat Index</h3>
                <p className="text-3xl font-bold text-siren tracking-tight siren-glow animate-pulse">Critical State</p>
            </div>

            <div className="h-[220px] w-full z-10 relative">
                <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                        <Pie
                            data={data}
                            cx="50%"
                            cy="50%"
                            innerRadius={75}
                            outerRadius={95}
                            startAngle={210}
                            endAngle={-30}
                            paddingAngle={0}
                            dataKey="value"
                            stroke="none"
                        >
                            <Cell fill="var(--siren)" className="opacity-80" />
                            <Cell fill="rgba(255,255,255,0.03)" />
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
                                                    className="fill-foreground text-6xl font-black tracking-tighter italic"
                                                >
                                                    {score}
                                                </tspan>
                                                <tspan
                                                    x={viewBox.cx}
                                                    y={(viewBox.cy || 0) + 35}
                                                    className="fill-muted-foreground/40 text-[9px] font-black uppercase tracking-widest font-mono"
                                                >
                                                    /100 Vector
                                                </tspan>
                                            </text>
                                        );
                                    }
                                }}
                            />
                        </Pie>
                    </PieChart>
                </ResponsiveContainer>

                {/* Visual Gauge Accents */}
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none opacity-20">
                    <div className="size-[170px] border border-dashed border-card-border rounded-full" />
                </div>
            </div>

            <div className="grid grid-cols-2 gap-6 w-full mt-8 z-10">
                <div className="flex flex-col items-center p-4 bg-muted/5 border border-card-border/50 rounded-sm group/item hover:border-siren/30 transition-colors">
                    <ShieldAlert className="h-5 w-5 text-siren mb-3 opacity-60 group-hover/item:opacity-100 transition-opacity" />
                    <span className="text-[11px] font-medium text-muted-foreground/80 mb-1">Active Vectors</span>
                    <span className="text-xl font-bold">14 Exp</span>
                </div>
                <div className="flex flex-col items-center p-4 bg-muted/5 border border-card-border/50 rounded-sm group/item hover:border-neon/30 transition-colors">
                    <ShieldCheck className="h-5 w-5 text-neon mb-3 opacity-60 group-hover/item:opacity-100 transition-opacity" />
                    <span className="text-[11px] font-medium text-muted-foreground/80 mb-1">Hardening Ratio</span>
                    <span className="text-xl font-bold">82% Def</span>
                </div>
            </div>
        </div>
    );
}
