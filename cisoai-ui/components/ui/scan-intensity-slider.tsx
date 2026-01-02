"use client";

import { useId } from "react";
import { Zap, Turtle, Rocket, Shield } from "lucide-react";

export type ScanIntensity = "stealth" | "balanced" | "aggressive" | "extreme";

interface ScanIntensitySliderProps {
    value: ScanIntensity;
    onChange: (value: ScanIntensity) => void;
    disabled?: boolean;
}

export function ScanIntensitySlider({ value, onChange, disabled }: ScanIntensitySliderProps) {
    const id = useId();

    const intensities: { value: ScanIntensity; label: string; icon: any; color: string; desc: string }[] = [
        {
            value: "stealth",
            label: "Stealth",
            icon: Turtle,
            color: "text-blue-400 bg-blue-500/10 border-blue-500/20",
            desc: "Slow & careful. Max loops: 15. Timeout: 10m."
        },
        {
            value: "balanced",
            label: "Balanced",
            icon: Shield,
            color: "text-green-400 bg-green-500/10 border-green-500/20",
            desc: "Standard speed. Max loops: 10. Timeout: 5m."
        },
        {
            value: "aggressive",
            label: "Aggressive",
            icon: Zap,
            color: "text-orange-400 bg-orange-500/10 border-orange-500/20",
            desc: "Fast execution. Max loops: 6. Timeout: 3m."
        },
        {
            value: "extreme",
            label: "Extreme",
            icon: Rocket,
            color: "text-red-400 bg-red-500/10 border-red-500/20",
            desc: "Rapid fire. Max loops: 4. Timeout: 2m."
        },
    ];

    const currentIndex = intensities.findIndex(i => i.value === value);
    const activeDetails = intensities[currentIndex];

    return (
        <div className="space-y-4">
            <div className="flex items-center justify-between">
                <label htmlFor={id} className="text-sm font-medium text-gray-300">
                    Scan Intensity
                </label>
                <div className={`px-2 py-0.5 rounded text-xs font-bold uppercase tracking-wider border ${activeDetails.color}`}>
                    {activeDetails.label} Mode
                </div>
            </div>

            <div className="relative pt-6 pb-2">
                {/* Track */}
                <div className="absolute top-1/2 left-0 right-0 h-1 bg-gray-800 rounded-full -translate-y-1/2" />

                {/* Fill */}
                <div
                    className="absolute top-1/2 left-0 h-1 bg-gradient-to-r from-blue-500 via-orange-500 to-red-500 rounded-full -translate-y-1/2 transition-all duration-300"
                    style={{ width: `${(currentIndex / (intensities.length - 1)) * 100}%` }}
                />

                {/* Steps */}
                <div className="relative flex justify-between">
                    {intensities.map((intensity, idx) => {
                        const isActive = idx <= currentIndex;
                        const isSelected = idx === currentIndex;
                        const Icon = intensity.icon;

                        return (
                            <button
                                type="button"
                                key={intensity.value}
                                disabled={disabled}
                                onClick={() => onChange(intensity.value)}
                                className={`
                                    relative flex flex-col items-center gap-2 group outline-none
                                    ${disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer"}
                                `}
                            >
                                <div className={`
                                    w-8 h-8 rounded-full flex items-center justify-center border transition-all duration-300 z-10
                                    ${isActive
                                        ? "bg-gray-900 border-gray-600 scale-110 shadow-[0_0_10px_rgba(255,255,255,0.1)]"
                                        : "bg-gray-900 border-gray-800 text-gray-600"}
                                    ${isSelected ? "ring-2 ring-blue-500 ring-offset-2 ring-offset-gray-900 !border-blue-500" : ""}
                                `}>
                                    <Icon className={`w-4 h-4 ${isActive ? "text-white" : "text-gray-600"}`} />
                                </div>
                                <span className={`
                                    text-[10px] font-bold uppercase tracking-wider transition-colors
                                    ${isActive ? "text-gray-300" : "text-gray-600"}
                                `}>
                                    {intensity.label}
                                </span>
                            </button>
                        );
                    })}
                </div>
            </div>

            <p className="text-xs text-gray-500 text-center font-mono">
                {activeDetails.desc}
            </p>
        </div>
    );
}
