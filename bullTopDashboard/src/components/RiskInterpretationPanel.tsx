import { Download, Eye, EyeOff, ShieldAlert, TrendingDown, TrendingUp } from "lucide-react";
import { getRiskTier } from "@/config/indicators";
import type {
    DashboardSettings,
    MarketDataPoint,
    TrendAnalysis,
} from "@/types/market";
import { calculateConsecutiveDays, formatDateCN } from "@/utils/dataTransform";

interface RiskInterpretationPanelProps {
    rawData: MarketDataPoint[] | null;
    latest: MarketDataPoint | null;
    trend: TrendAnalysis | null;
    settings: DashboardSettings;
    onExport: () => void;
    onToggleThresholds: () => void;
}

export default function RiskInterpretationPanel({
    rawData,
    latest,
    trend,
    settings,
    onExport,
    onToggleThresholds,
}: RiskInterpretationPanelProps) {
    const score = latest?.escape_index_0_100 ?? null;
    const tier = getRiskTier(score, settings);

    const dangerDays = calculateConsecutiveDays(rawData, settings.dangerThreshold, "gte");
    const warningDays = calculateConsecutiveDays(rawData, settings.warningThreshold, "gte");
    const safeDays = calculateConsecutiveDays(rawData, settings.safeThreshold, "lt");

    return (
        <div className="terminal-card p-5 flex flex-col gap-4 h-full">
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 text-teal-500" />
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                        风控研判
                    </h2>
                </div>
                <span className="text-[11px] font-mono text-slate-400">
                    {latest ? formatDateCN(latest.dateStr) : "—"}
                </span>
            </div>

            {/* Unified Risk Banner */}
            <div
                className={`p-3.5 rounded-xl border ${tier.bgClass} ${tier.borderClass}`}>
                <div className="flex items-center justify-between mb-1.5">
                    <span className={`text-sm font-bold ${tier.textClass}`}>
                        {tier.label}
                    </span>
                    <span className="font-mono tabular-nums text-xs font-semibold text-slate-600 dark:text-slate-300">
                        信号：
                        {latest?.escape_signal ? (
                            <span className="text-rose-600 dark:text-rose-400">触发</span>
                        ) : (
                            <span className="text-emerald-600 dark:text-emerald-400">
                                未触发
                            </span>
                        )}
                    </span>
                </div>
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    {tier.summary}
                </p>
            </div>

            {/* Key Status Metrics */}
            <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/60 dark:border-slate-800">
                    <div className="text-[11px] text-slate-400 mb-0.5">持续状态</div>
                    <div className={`font-semibold tabular-nums ${tier.textClass}`}>
                        {dangerDays > 0
                            ? `危险线以上 ${dangerDays} 天`
                            : warningDays > 0
                              ? `警戒线以上 ${warningDays} 天`
                              : `安全区连续 ${safeDays} 天`}
                    </div>
                </div>

                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/60 dark:border-slate-800">
                    <div className="text-[11px] text-slate-400 mb-0.5">7日动能</div>
                    {trend ? (
                        <div
                            className={`flex items-center gap-1 font-mono font-semibold tabular-nums ${
                                trend.direction === "up"
                                    ? "text-rose-600 dark:text-rose-400"
                                    : trend.direction === "down"
                                      ? "text-emerald-600 dark:text-emerald-400"
                                      : "text-slate-500"
                            }`}>
                            {trend.direction === "up" ? (
                                <TrendingUp className="w-3.5 h-3.5" />
                            ) : trend.direction === "down" ? (
                                <TrendingDown className="w-3.5 h-3.5" />
                            ) : null}
                            {trend.label} {trend.changePercent > 0 ? "+" : ""}
                            {trend.changePercent.toFixed(1)}%
                        </div>
                    ) : (
                        <div className="text-slate-400">—</div>
                    )}
                </div>
            </div>

            {/* Actionable Notes */}
            <div className="space-y-2 flex-1">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    参考应对策略
                </div>
                <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                    {tier.actions.map(item => (
                        <li key={item} className="flex items-start gap-2 leading-relaxed">
                            <span
                                className="w-1.5 h-1.5 rounded-full mt-1.5 shrink-0"
                                style={{ backgroundColor: tier.colorHex }}
                            />
                            <span>{item}</span>
                        </li>
                    ))}
                </ul>
            </div>

            {/* Threshold Reference */}
            <div className="pt-3 border-t border-slate-200/70 dark:border-slate-800 flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                <span>安全 &lt;{settings.safeThreshold}</span>
                <span>警戒 {settings.warningThreshold}</span>
                <span>危险 {settings.dangerThreshold}</span>
            </div>

            {/* Actions */}
            <div className="space-y-2">
                <button
                    type="button"
                    onClick={onExport}
                    className="w-full py-2.5 px-3 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors shadow-sm">
                    <Download className="w-3.5 h-3.5" />
                    导出当前区间数据 (CSV)
                </button>
                <button
                    type="button"
                    onClick={onToggleThresholds}
                    className="w-full py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700/80 text-slate-700 dark:text-slate-200 text-xs font-medium flex items-center justify-center gap-2 transition-colors">
                    {settings.showThresholds ? (
                        <>
                            <EyeOff className="w-3.5 h-3.5" />
                            隐藏阈值参考线
                        </>
                    ) : (
                        <>
                            <Eye className="w-3.5 h-3.5" />
                            显示阈值参考线
                        </>
                    )}
                </button>
            </div>
        </div>
    );
}
