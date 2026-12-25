import { useEffect, useRef, useState } from "react";
import { Check, Layers, X } from "lucide-react";
import { MAX_OVERLAYS, OVERLAY_OPTIONS } from "@/config/indicators";
import type { NumericMetricKey } from "@/types/market";

interface OverlayPopoverProps {
    selectedOverlays: NumericMetricKey[];
    onOverlayChange: (next: NumericMetricKey[]) => void;
}

export default function OverlayPopover({
    selectedOverlays,
    onOverlayChange,
}: OverlayPopoverProps) {
    const [isOpen, setIsOpen] = useState(false);
    const containerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!isOpen) return;
        const onPointerDown = (e: PointerEvent) => {
            if (!containerRef.current?.contains(e.target as Node)) {
                setIsOpen(false);
            }
        };
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape") setIsOpen(false);
        };
        document.addEventListener("pointerdown", onPointerDown);
        document.addEventListener("keydown", onKeyDown);
        return () => {
            document.removeEventListener("pointerdown", onPointerDown);
            document.removeEventListener("keydown", onKeyDown);
        };
    }, [isOpen]);

    const toggleOverlay = (key: NumericMetricKey) => {
        const next = selectedOverlays.includes(key)
            ? selectedOverlays.filter(k => k !== key)
            : [...selectedOverlays, key];
        onOverlayChange(next);
    };

    return (
        <div ref={containerRef} className="relative">
            <button
                type="button"
                onClick={() => setIsOpen(prev => !prev)}
                aria-expanded={isOpen}
                aria-haspopup="menu"
                className={`relative p-2 rounded-xl border transition-colors ${
                    selectedOverlays.length > 0
                        ? "border-teal-500/60 bg-teal-50 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300 dark:border-teal-500/40"
                        : "border-slate-200/80 dark:border-slate-700/80 bg-white dark:bg-slate-900/70 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                }`}
                title="叠加指标"
                aria-label="叠加指标">
                <Layers className="w-4 h-4" />
                {selectedOverlays.length > 0 && (
                    <span className="absolute -top-1.5 -right-1.5 bg-teal-500 text-white text-[10px] font-bold font-mono rounded-full w-4 h-4 flex items-center justify-center shadow">
                        {selectedOverlays.length}
                    </span>
                )}
            </button>

            {isOpen && (
                <div className="absolute right-0 top-12 w-72 sm:w-80 max-h-[75vh] overflow-y-auto terminal-card p-4 z-50 shadow-xl">
                    <div className="flex items-center justify-between mb-3">
                        <div>
                            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                                图表叠加指标
                            </h3>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                最多同时叠加 {MAX_OVERLAYS} 条曲线（已选{" "}
                                {selectedOverlays.length}/{MAX_OVERLAYS}）
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={() => setIsOpen(false)}
                            className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                            aria-label="关闭叠加面板">
                            <X className="w-4 h-4" />
                        </button>
                    </div>

                    <div className="space-y-1.5">
                        {OVERLAY_OPTIONS.map(option => {
                            const active = selectedOverlays.includes(option.key);
                            return (
                                <button
                                    key={option.key}
                                    type="button"
                                    onClick={() => toggleOverlay(option.key)}
                                    className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-left transition-colors border ${
                                        active
                                            ? "bg-slate-100/90 dark:bg-slate-800/90 border-slate-300/70 dark:border-slate-700"
                                            : "border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/50"
                                    }`}>
                                    <div className="flex items-center gap-2.5 min-w-0">
                                        <span
                                            className="w-2.5 h-2.5 rounded-full shrink-0"
                                            style={{ backgroundColor: option.color }}
                                        />
                                        <span className="text-sm font-medium text-slate-800 dark:text-slate-100 truncate">
                                            {option.label}
                                        </span>
                                        {option.scale === "log" && (
                                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
                                                对数
                                            </span>
                                        )}
                                    </div>
                                    <div className="flex items-center gap-2 shrink-0">
                                        {option.unit && (
                                            <span className="text-[11px] text-slate-400">
                                                {option.unit}
                                            </span>
                                        )}
                                        <span
                                            className={`w-4 h-4 rounded-md flex items-center justify-center border ${
                                                active
                                                    ? "bg-teal-500 border-teal-500 text-white"
                                                    : "border-slate-300 dark:border-slate-600"
                                            }`}>
                                            {active && <Check className="w-3 h-3" />}
                                        </span>
                                    </div>
                                </button>
                            );
                        })}
                    </div>
                </div>
            )}
        </div>
    );
}
