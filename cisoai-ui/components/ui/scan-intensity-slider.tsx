"use client";

import { cn } from "@/lib/utils";

export type ScanIntensity = "stealth" | "balanced" | "aggressive" | "extreme";

interface IntensityConfig {
    id: ScanIntensity;
    label: string;
    color: string;
    desc: string;
}

const intensityLevels: IntensityConfig[] = [
    {
        id: "stealth",
        label: "Stealth Scan",
        color: "bg-neon",
        desc: "Low-rate requests to bypass WAF detection"
    },
    {
        id: "balanced",
        label: "Balanced Ops",
        color: "bg-electric",
        desc: "Heuristics enabled with standard rate limiting"
    },
    {
        id: "aggressive",
        label: "ADHD Scan",
        color: "bg-amber-500",
        desc: "Hyper-threaded probing: Rapid context switching"
    },
    {
        id: "extreme",
        label: "Extreme Scan",
        color: "bg-siren",
        desc: "Unthrottled stress testing with full payload set"
    },
];

interface ScanIntensitySliderProps {
    value: ScanIntensity;
    onChange: (value: ScanIntensity) => void;
    disabled?: boolean;
}

export function ScanIntensitySlider({ value, onChange, disabled }: ScanIntensitySliderProps) {
    const currentIndex = intensityLevels.findIndex(l => l.id === value);

    return (
        <div className="space-y-6">
            <div className="flex gap-4">
                {intensityLevels.map((level) => {
                    const isActive = value === level.id;
                    return (
                        <button
                            key={level.id}
                            type="button"
                            disabled={disabled}
                            onClick={() => onChange(level.id)}
                            className={cn(
                                "flex-1 p-5 rounded-sm border transition-all duration-500 relative overflow-hidden group",
                                isActive
                                    ? cn("bg-card-surface border-primary/50 shadow-2xl", level.color.replace('bg-', 'text-'))
                                    : "bg-muted/5 border-card-border text-muted-foreground hover:border-primary/30"
                            )}
                        >
                            {/* Active Marker Bar */}
                            <div className={cn(
                                "absolute top-0 left-0 w-full h-[2px] transition-all duration-700",
                                isActive ? level.color : "bg-transparent"
                            )} />

                            <div className="flex flex-col items-start gap-4">
                                <div className="flex items-center justify-between w-full">
                                    <span className={cn(
                                        "text-xs font-bold transition-colors",
                                        isActive ? "text-foreground" : "text-muted-foreground"
                                    )}>
                                        {level.label}
                                    </span>
                                    <div className={cn(
                                        "w-2 h-2 rounded-full transition-all duration-500",
                                        isActive ? cn(level.color, "animate-prism-glow scale-110") : "bg-muted scale-75"
                                    )} />
                                </div>

                                <p className="text-[10px] font-medium text-muted-foreground/60 group-hover:text-muted-foreground transition-colors">
                                    {level.desc}
                                </p>
                            </div>

                            {/* Selection Glitch Overlay */}
                            {isActive && (
                                <div className="absolute inset-0 bg-primary/5 pointer-events-none animate-pulse" />
                            )}
                        </button>
                    );
                })}
            </div>

            {/* Industrial Progress Bar Background */}
            <div className="relative h-1.5 w-full bg-card-border rounded-sm overflow-hidden flex">
                {intensityLevels.map((level, idx) => (
                    <div
                        key={level.id}
                        className={cn(
                            "h-full flex-1 transition-all duration-1000",
                            currentIndex >= idx ? level.color : "bg-transparent"
                        )}
                    />
                ))}
                <div className="absolute inset-0 bg-[url('/scanline.png')] opacity-10 animate-scan-fast pointer-events-none" />
            </div>


        </div>
    );
}
