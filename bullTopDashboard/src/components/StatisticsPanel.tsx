import { useMemo } from "react";
import { AlertTriangle, BarChart3 } from "lucide-react";
import { getRiskTier } from "@/config/indicators";
import type { DashboardSettings, MarketDataPoint } from "@/types/market";
import { computeStatistics } from "@/utils/dataTransform";

interface StatisticsPanelProps {
    data: MarketDataPoint[] | null;
    latestData: MarketDataPoint | null;
    settings: DashboardSettings;
}

export default function StatisticsPanel({
    data,
    latestData,
    settings,
}: StatisticsPanelProps) {
    // Hooks always called unconditionally before any early return
    const stats = useMemo(
        () => computeStatistics(data, latestData?.escape_index_0_100 ?? null),
        [data, latestData],
    );

    if (!stats) return null;

    const currentRisk = getRiskTier(stats.current, settings);
    const span = Math.max(0.01, stats.max - stats.min);
    const markerLeft = Math.max(
        0,
        Math.min(100, ((stats.current - stats.min) / span) * 100),
    );

    return (
        <div className="terminal-card p-5 space-y-4">
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                    <BarChart3 className="w-4 h-4 text-teal-500" />
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                        区间统计与分位分布
                    </h2>
                </div>
                <span className="text-[11px] font-mono text-slate-400">
                    样本 {stats.count} 日
                </span>
            </div>

            {/* Percentile Visual Track */}
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800">
                <div className="flex items-baseline justify-between mb-2">
                    <div>
                        <span className="text-[11px] text-slate-400 block">
                            当前所处区间百分位
                        </span>
                        <span className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                            {stats.currentPercentile.toFixed(1)}%
                        </span>
                    </div>
                    <span
                        className={`px-2 py-0.5 rounded-full text-xs font-semibold ring-1 ring-inset ${currentRisk.badgeClass}`}>
                        {currentRisk.label}
                    </span>
                </div>

                <div className="relative h-2.5 rounded-full bg-gradient-to-r from-emerald-400 via-amber-400 to-rose-500 mt-3">
                    <div
                        className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-4 h-4 rounded-full bg-white dark:bg-slate-950 border-2 border-slate-900 dark:border-white shadow-md transition-all duration-500"
                        style={{ left: `${markerLeft}%` }}
                        title={`当前值 ${stats.current.toFixed(2)}`}
                    />
                </div>
                <div className="flex justify-between mt-1.5 text-[10px] font-mono tabular-nums text-slate-400">
                    <span>最低 {stats.min.toFixed(1)}</span>
                    <span>中位 {stats.median.toFixed(1)}</span>
                    <span>最高 {stats.max.toFixed(1)}</span>
                </div>
            </div>

            {/* Quantile Grid */}
            <div className="grid grid-cols-5 gap-2 text-center">
                {[
                    { label: "P10", value: stats.p10 },
                    { label: "P25", value: stats.p25 },
                    { label: "中位", value: stats.median },
                    { label: "P75", value: stats.p75 },
                    { label: "P90", value: stats.p90 },
                ].map(item => (
                    <div
                        key={item.label}
                        className="py-2 px-1 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200/60 dark:border-slate-800/80">
                        <div className="text-[10px] text-slate-400 mb-0.5">
                            {item.label}
                        </div>
                        <div className="text-xs font-mono font-bold tabular-nums text-slate-800 dark:text-slate-100">
                            {item.value.toFixed(1)}
                        </div>
                    </div>
                ))}
            </div>

            {/* Extremes + Mean */}
            <div className="grid grid-cols-3 gap-2.5">
                <div className="p-2.5 rounded-xl bg-rose-50/70 dark:bg-rose-500/10 border border-rose-200/60 dark:border-rose-500/20 text-center">
                    <div className="text-[11px] text-rose-600 dark:text-rose-400">
                        区间最高
                    </div>
                    <div className="text-base font-mono font-bold tabular-nums text-rose-700 dark:text-rose-300">
                        {stats.max.toFixed(2)}
                    </div>
                </div>
                <div className="p-2.5 rounded-xl bg-sky-50/70 dark:bg-sky-500/10 border border-sky-200/60 dark:border-sky-500/20 text-center">
                    <div className="text-[11px] text-sky-600 dark:text-sky-400">
                        区间均值
                    </div>
                    <div className="text-base font-mono font-bold tabular-nums text-sky-700 dark:text-sky-300">
                        {stats.avg.toFixed(2)}
                    </div>
                </div>
                <div className="p-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-500/10 border border-emerald-200/60 dark:border-emerald-500/20 text-center">
                    <div className="text-[11px] text-emerald-600 dark:text-emerald-400">
                        区间最低
                    </div>
                    <div className="text-base font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-300">
                        {stats.min.toFixed(2)}
                    </div>
                </div>
            </div>

            {stats.current >= settings.warningThreshold && (
                <div className="p-3 rounded-xl bg-rose-50/80 dark:bg-rose-950/35 border border-rose-200/80 dark:border-rose-900/60 flex items-start gap-2.5 text-xs">
                    <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                    <div className="text-rose-700 dark:text-rose-200/90 leading-relaxed">
                        当前逃顶指数已突破警戒线（{settings.warningThreshold}），高于所选区间{" "}
                        <strong className="font-mono">
                            {stats.currentPercentile.toFixed(1)}%
                        </strong>{" "}
                        的交易日，建议注意回撤控制。
                    </div>
                </div>
            )}
        </div>
    );
}
