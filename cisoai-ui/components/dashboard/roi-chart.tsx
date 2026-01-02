"use client";

import {
    AreaChart,
    Area,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    ResponsiveContainer,
    Legend
} from "recharts";

const data = [
    { month: "Jul", found: 45, remediated: 32 },
    { month: "Aug", found: 52, remediated: 38 },
    { month: "Sep", found: 48, remediated: 41 },
    { month: "Oct", found: 70, remediated: 55 },
    { month: "Nov", found: 65, remediated: 62 },
    { month: "Dec", found: 85, remediated: 74 },
];

export function ROIChart() {
    return (
        <div className="p-6 glass rounded-2xl h-full flex flex-col">
            <div className="flex items-center justify-between mb-6">
                <div>
                    <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-widest">Executive ROI Analysis</h3>
                    <p className="text-lg font-bold text-foreground mt-1">Remediated vs Discovered</p>
                </div>
                <div className="flex items-center gap-2">
                    <div className="flex items-center gap-1.5">
                        <div className="h-2 w-2 rounded-full bg-primary shadow-[0_0_5px_rgba(59,130,246,0.5)]" />
                        <span className="text-[10px] text-muted-foreground uppercase font-bold tracking-tight">Found</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                        <div className="h-2 w-2 rounded-full bg-emerald shadow-[0_0_5px_rgba(16,185,129,0.5)]" />
                        <span className="text-[10px] text-muted-foreground uppercase font-bold tracking-tight">Fixed</span>
                    </div>
                </div>
            </div>

            <div className="flex-1 min-h-[250px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                        data={data}
                        margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
                    >
                        <defs>
                            <linearGradient id="colorFound" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.3} />
                                <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                            </linearGradient>
                            <linearGradient id="colorFixed" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="5%" stopColor="#10b981" stopOpacity={0.3} />
                                <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                            </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#1e293b" opacity={0.5} />
                        <XAxis
                            dataKey="month"
                            axisLine={false}
                            tickLine={false}
                            tick={{ fill: "#94a3b8", fontSize: 10, fontWeight: "bold" }}
                            dy={10}
                        />
                        <YAxis
                            axisLine={false}
                            tickLine={false}
                            tick={{ fill: "#94a3b8", fontSize: 10, fontWeight: "bold" }}
                        />
                        <Tooltip
                            contentStyle={{
                                backgroundColor: "#0f172a",
                                borderColor: "#334155",
                                borderRadius: "12px",
                                fontSize: "12px",
                                fontWeight: "bold",
                                color: "#f8fafc"
                            }}
                            itemStyle={{ padding: "2px 0" }}
                        />
                        <Area
                            type="monotone"
                            dataKey="found"
                            stroke="#3b82f6"
                            strokeWidth={3}
                            fillOpacity={1}
                            fill="url(#colorFound)"
                        />
                        <Area
                            type="monotone"
                            dataKey="remediated"
                            stroke="#10b981"
                            strokeWidth={3}
                            fillOpacity={1}
                            fill="url(#colorFixed)"
                        />
                    </AreaChart>
                </ResponsiveContainer>
            </div>

            <div className="mt-4 pt-4 border-t border-border/50 flex items-center gap-4">
                <div className="flex-1">
                    <p className="text-[10px] text-muted-foreground uppercase font-bold leading-none">Security Efficiency</p>
                    <div className="flex items-center gap-2 mt-1">
                        <span className="text-xl font-bold text-emerald">87.1%</span>
                        <span className="text-[10px] text-emerald bg-emerald/10 px-1.5 py-0.5 rounded font-bold">+2.4%</span>
                    </div>
                </div>
                <div className="flex-1">
                    <p className="text-[10px] text-muted-foreground uppercase font-bold leading-none">Mean Time to Fix</p>
                    <div className="flex items-center gap-2 mt-1">
                        <span className="text-xl font-bold text-foreground">4.2d</span>
                        <span className="text-[10px] text-emerald bg-emerald/10 px-1.5 py-0.5 rounded font-bold">-0.8d</span>
                    </div>
                </div>
            </div>
        </div>
    );
}
