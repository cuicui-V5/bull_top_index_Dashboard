import { useEffect, useRef, useState } from "react";
import { RotateCcw, Save, Settings, X } from "lucide-react";
import type { DashboardSettings } from "@/types/market";

interface SettingsPopoverProps {
    settings: DashboardSettings;
    onSettingsChange: (next: DashboardSettings) => void;
    onReset: () => void;
}

export default function SettingsPopover({
    settings,
    onSettingsChange,
    onReset,
}: SettingsPopoverProps) {
    const [isOpen, setIsOpen] = useState(false);
    const [draft, setDraft] = useState<DashboardSettings>(settings);
    const containerRef = useRef<HTMLDivElement>(null);

    // Sync local draft whenever popover opens or external settings change
    useEffect(() => {
        if (isOpen) {
            setDraft(settings);
        }
    }, [isOpen, settings]);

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

    const handleSave = () => {
        // Ensure sane ordering: safe < warning < danger
        const safe = Math.max(0, Math.min(98, draft.safeThreshold));
        const warning = Math.max(safe + 1, Math.min(99, draft.warningThreshold));
        const danger = Math.max(warning + 1, Math.min(100, draft.dangerThreshold));
        onSettingsChange({
            ...draft,
            safeThreshold: safe,
            warningThreshold: warning,
            dangerThreshold: danger,
        });
        setIsOpen(false);
    };

    const handleReset = () => {
        onReset();
        setIsOpen(false);
    };

    return (
        <div ref={containerRef} className="relative">
            <button
                type="button"
                onClick={() => setIsOpen(prev => !prev)}
                aria-expanded={isOpen}
                className="p-2 rounded-xl border border-slate-200/80 dark:border-slate-700/80 bg-white dark:bg-slate-900/70 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                title="风险阈值与显示设置"
                aria-label="风险阈值与显示设置">
                <Settings className="w-4 h-4" />
            </button>

            {isOpen && (
                <div className="absolute right-0 top-12 w-80 terminal-card p-4 z-50 shadow-xl">
                    <div className="flex items-center justify-between mb-3">
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                            阈值与显示设置
                        </h3>
                        <button
                            type="button"
                            onClick={() => setIsOpen(false)}
                            className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                            aria-label="关闭设置面板">
                            <X className="w-4 h-4" />
                        </button>
                    </div>

                    <div className="space-y-4">
                        <div className="space-y-2.5">
                            <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                全站统一风险阈值
                            </h4>

                            <label className="block">
                                <div className="flex justify-between text-xs mb-1">
                                    <span className="text-rose-600 dark:text-rose-400 font-medium">
                                        极度警戒线
                                    </span>
                                    <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                                        {draft.dangerThreshold}
                                    </span>
                                </div>
                                <input
                                    type="range"
                                    min={65}
                                    max={98}
                                    value={draft.dangerThreshold}
                                    onChange={e =>
                                        setDraft(prev => ({
                                            ...prev,
                                            dangerThreshold: Number(e.target.value),
                                        }))
                                    }
                                    className="w-full"
                                />
                            </label>

                            <label className="block">
                                <div className="flex justify-between text-xs mb-1">
                                    <span className="text-orange-600 dark:text-orange-400 font-medium">
                                        强警戒线
                                    </span>
                                    <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                                        {draft.warningThreshold}
                                    </span>
                                </div>
                                <input
                                    type="range"
                                    min={50}
                                    max={95}
                                    value={draft.warningThreshold}
                                    onChange={e =>
                                        setDraft(prev => ({
                                            ...prev,
                                            warningThreshold: Number(e.target.value),
                                        }))
                                    }
                                    className="w-full"
                                />
                            </label>

                            <label className="block">
                                <div className="flex justify-between text-xs mb-1">
                                    <span className="text-amber-600 dark:text-amber-400 font-medium">
                                        警惕 / 安全分界线
                                    </span>
                                    <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                                        {draft.safeThreshold}
                                    </span>
                                </div>
                                <input
                                    type="range"
                                    min={30}
                                    max={80}
                                    value={draft.safeThreshold}
                                    onChange={e =>
                                        setDraft(prev => ({
                                            ...prev,
                                            safeThreshold: Number(e.target.value),
                                        }))
                                    }
                                    className="w-full"
                                />
                            </label>
                        </div>

                        <div className="space-y-2 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                            <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                图表显示
                            </h4>
                            <label className="flex items-center justify-between text-xs text-slate-700 dark:text-slate-200 cursor-pointer py-1">
                                <span>显示阈值参考线</span>
                                <input
                                    type="checkbox"
                                    checked={draft.showThresholds}
                                    onChange={e =>
                                        setDraft(prev => ({
                                            ...prev,
                                            showThresholds: e.target.checked,
                                        }))
                                    }
                                    className="rounded w-4 h-4"
                                />
                            </label>
                            <label className="flex items-center justify-between text-xs text-slate-700 dark:text-slate-200 cursor-pointer py-1">
                                <span>显示风险区间背景色带</span>
                                <input
                                    type="checkbox"
                                    checked={draft.showRiskZones}
                                    onChange={e =>
                                        setDraft(prev => ({
                                            ...prev,
                                            showRiskZones: e.target.checked,
                                        }))
                                    }
                                    className="rounded w-4 h-4"
                                />
                            </label>
                            <label className="flex items-center justify-between text-xs text-slate-700 dark:text-slate-200 cursor-pointer py-1">
                                <span>显示底部缩放滑块</span>
                                <input
                                    type="checkbox"
                                    checked={draft.showDataZoom}
                                    onChange={e =>
                                        setDraft(prev => ({
                                            ...prev,
                                            showDataZoom: e.target.checked,
                                        }))
                                    }
                                    className="rounded w-4 h-4"
                                />
                            </label>
                        </div>

                        <div className="flex gap-2 pt-3 border-t border-slate-200/70 dark:border-slate-800">
                            <button
                                type="button"
                                onClick={handleSave}
                                className="flex-1 py-2 px-3 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors">
                                <Save className="w-3.5 h-3.5" />
                                保存并应用
                            </button>
                            <button
                                type="button"
                                onClick={handleReset}
                                className="py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium flex items-center justify-center gap-1 transition-colors">
                                <RotateCcw className="w-3.5 h-3.5" />
                                重置
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
