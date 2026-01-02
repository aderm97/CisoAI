"use client";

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
        <div className="p-6 glass rounded-2xl h-full flex flex-col">
            <div className="mb-6">
                <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-widest">Assessment Frequency</h3>
                <p className="text-lg font-bold text-foreground mt-1">Activity Heatmap</p>
            </div>

            <div className="flex-1 flex flex-col justify-center">
                <div className="flex gap-2 mb-2">
                    <div className="w-8 shrink-0" />
                    <div className="flex-1 flex justify-between px-2">
                        {weeks.map((w) => (
                            <span key={w} className="text-[9px] font-bold text-muted-foreground uppercase">W{w + 1}</span>
                        ))}
                    </div>
                </div>

                <div className="space-y-2">
                    {days.map((day, dIdx) => (
                        <div key={day} className="flex gap-2 items-center">
                            <span className="w-8 text-[10px] font-bold text-muted-foreground uppercase">{day}</span>
                            <div className="flex-1 flex justify-between">
                                {weeks.map((w, wIdx) => {
                                    const val = data[wIdx][dIdx];
                                    return (
                                        <div
                                            key={`${wIdx}-${dIdx}`}
                                            className={`h-4 w-4 rounded-[3px] transition-all hover:ring-2 hover:ring-primary/50 cursor-pointer ${colorScale[val]}`}
                                            title={`${val} assessments on ${day}`}
                                        />
                                    );
                                })}
                            </div>
                        </div>
                    ))}
                </div>
            </div>

            <div className="mt-6 flex items-center justify-end gap-2 px-1">
                <span className="text-[9px] font-bold text-muted-foreground uppercase">Less</span>
                {colorScale.map((c, i) => (
                    <div key={i} className={`h-2.5 w-2.5 rounded-[2px] ${c}`} />
                ))}
                <span className="text-[9px] font-bold text-muted-foreground uppercase">More</span>
            </div>
        </div>
    );
}
