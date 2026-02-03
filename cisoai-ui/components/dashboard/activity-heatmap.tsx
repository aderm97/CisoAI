"use client";

import { Activity } from "lucide-react";
import { cn } from "@/lib/utils";

const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const weeks = Array.from({ length: 12 }, (_, i) => i);

// Mock data: value represents scan intensity (0-4)
const generateMockData = () => {
    return weeks.map(() => days.map(() => Math.floor(Math.random() * 5)));
};

const data = generateMockData();

const colorScale = [
    "bg-muted/10",      // 0
    "bg-primary/20",    // 1
    "bg-primary/40",    // 2
    "bg-primary/70",    // 3
    "bg-primary",       // 4
];

export function ActivityHeatmap() {
    return (
        <div className="p-8 bg-card-surface border border-card-border rounded-sm h-full flex flex-col relative overflow-hidden group">
            <div className="absolute top-0 right-0 p-4 opacity-10">
                <Activity className="h-6 w-6 text-primary" />
            </div>

            <div className="mb-8">
                <h3 className="text-[10px] font-black text-muted-foreground uppercase tracking-[0.3em] italic font-mono mb-2">ENGAGEMENT_TEMPORAL_MATRIX</h3>
                <p className="text-2xl font-black text-foreground tracking-tighter uppercase italic leading-none">ACTIVITY_HEATMAP</p>
            </div>

            <div className="flex-1 flex flex-col justify-center">
                <div className="flex gap-3 mb-4">
                    <div className="w-10 shrink-0" />
                    <div className="flex-1 flex justify-between px-1">
                        {weeks.map((w) => (
                            <span key={w} className="text-[8px] font-black text-muted-foreground/40 uppercase tracking-tighter">W_{w + 1}</span>
                        ))}
                    </div>
                </div>

                <div className="space-y-3">
                    {days.map((day, dIdx) => (
                        <div key={day} className="flex gap-3 items-center">
                            <span className="w-10 text-[9px] font-black text-muted-foreground/60 uppercase italic">{day}</span>
                            <div className="flex-1 flex justify-between">
                                {weeks.map((w, wIdx) => {
                                    const val = data[wIdx][dIdx];
                                    return (
                                        <div
                                            key={`${wIdx}-${dIdx}`}
                                            className={cn(
                                                "h-5 w-5 rounded-[1px] transition-all cursor-pointer border border-transparent hover:border-white/20",
                                                colorScale[val]
                                            )}
                                            title={`${val} assessments on ${day}`}
                                        />
                                    );
                                })}
                            </div>
                        </div>
                    ))}
                </div>
            </div>

            <div className="mt-8 flex items-center justify-end gap-3 px-1">
                <span className="text-[8px] font-black text-muted-foreground/30 uppercase tracking-[0.2em]">LOW_INTENSITY</span>
                <div className="flex gap-1">
                    {colorScale.map((c, i) => (
                        <div key={i} className={cn("h-3 w-3 rounded-[1px] border border-white/5", c)} />
                    ))}
                </div>
                <span className="text-[8px] font-black text-muted-foreground/30 uppercase tracking-[0.2em]">MAX_CAPACITY</span>
            </div>
        </div>
    );
}
