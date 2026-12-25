import { Info, Moon, RefreshCw, Sun } from "lucide-react";
import OverlayPopover from "@/components/OverlayPopover";
import SettingsPopover from "@/components/SettingsPopover";
import type { DashboardSettings, NumericMetricKey } from "@/types/market";

interface HeaderBarProps {
    isDark: boolean;
    onToggleTheme: () => void;
    refreshing: boolean;
    onRefresh: () => void;
    selectedOverlays: NumericMetricKey[];
    onOverlayChange: (next: NumericMetricKey[]) => void;
    settings: DashboardSettings;
    onSettingsChange: (next: DashboardSettings) => void;
    onSettingsReset: () => void;
    onOpenAbout: () => void;
    dataSource: "local" | "remote";
    latestDate: string | null;
}

export default function HeaderBar({
    isDark,
    onToggleTheme,
    refreshing,
    onRefresh,
    selectedOverlays,
    onOverlayChange,
    settings,
    onSettingsChange,
    onSettingsReset,
    onOpenAbout,
    dataSource,
    latestDate,
}: HeaderBarProps) {
    return (
        <header className="sticky top-0 z-30 border-b border-slate-200/70 dark:border-slate-800/80 bg-white/80 dark:bg-[#070b14]/80 backdrop-blur-xl">
            <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
                {/* Brand */}
                <div className="flex items-center gap-3 min-w-0">
                    <div className="relative w-9 h-9 rounded-xl bg-gradient-to-br from-teal-500 to-rose-500 p-[1.5px] shrink-0 shadow-sm">
                        <div className="w-full h-full rounded-[10.5px] bg-white dark:bg-[#0b1120] flex items-center justify-center">
                            <svg
                                viewBox="0 0 24 24"
                                className="w-5 h-5"
                                fill="none"
                                aria-hidden="true">
                                <path
                                    d="M3 16.5L8 11.5L11.5 14L17 7L21 9.5"
                                    stroke="url(#brand-grad)"
                                    strokeWidth="2.2"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                />
                                <circle cx="17" cy="7" r="2.2" fill="#f43f5e" />
                                <defs>
                                    <linearGradient
                                        id="brand-grad"
                                        x1="3"
                                        y1="16"
                                        x2="21"
                                        y2="7"
                                        gradientUnits="userSpaceOnUse">
                                        <stop stopColor="#14b8a6" />
                                        <stop offset="0.65" stopColor="#f59e0b" />
                                        <stop offset="1" stopColor="#f43f5e" />
                                    </linearGradient>
                                </defs>
                            </svg>
                        </div>
                    </div>

                    <div className="min-w-0">
                        <div className="flex items-center gap-2">
                            <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-white truncate">
                                A股逃顶指数终端
                            </h1>
                            <span className="hidden md:inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-500/25">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-live-dot" />
                                {dataSource === "remote" ? "已同步实时源" : "本地快照"}
                            </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate hidden sm:block">
                            多因子情绪 · 交易 · 趋势 · 估值量化合成（0–100）
                            {latestDate ? ` · 最新交易日 ${latestDate}` : ""}
                        </p>
                    </div>
                </div>

                {/* Actions */}
                <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                    <button
                        type="button"
                        onClick={onRefresh}
                        disabled={refreshing}
                        className="p-2 rounded-xl border border-slate-200/80 dark:border-slate-700/80 bg-white dark:bg-slate-900/70 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-50"
                        title="同步最新数据"
                        aria-label="同步最新数据">
                        <RefreshCw
                            className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`}
                        />
                    </button>

                    <OverlayPopover
                        selectedOverlays={selectedOverlays}
                        onOverlayChange={onOverlayChange}
                    />

                    <SettingsPopover
                        settings={settings}
                        onSettingsChange={onSettingsChange}
                        onReset={onSettingsReset}
                    />

                    <button
                        type="button"
                        onClick={onToggleTheme}
                        className="p-2 rounded-xl border border-slate-200/80 dark:border-slate-700/80 bg-white dark:bg-slate-900/70 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                        title={isDark ? "切换为浅色模式" : "切换为深色模式"}
                        aria-label={isDark ? "切换为浅色模式" : "切换为深色模式"}>
                        {isDark ? (
                            <Sun className="w-4 h-4 text-amber-400" />
                        ) : (
                            <Moon className="w-4 h-4" />
                        )}
                    </button>

                    <button
                        type="button"
                        onClick={onOpenAbout}
                        className="p-2 rounded-xl border border-slate-200/80 dark:border-slate-700/80 bg-white dark:bg-slate-900/70 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                        title="关于与模型说明"
                        aria-label="关于与模型说明">
                        <Info className="w-4 h-4" />
                    </button>
                </div>
            </div>
        </header>
    );
}
