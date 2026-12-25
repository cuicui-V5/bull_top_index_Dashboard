import {
    AlertTriangle,
    ArrowDownRight,
    ArrowUpRight,
    Minus,
    TrendingDown,
    TrendingUp,
} from "lucide-react";
import { getRiskTier } from "@/config/indicators";
import type {
    DashboardSettings,
    MarketDataPoint,
    TrendAnalysis,
} from "@/types/market";
import {
    calculateConsecutiveDays,
    formatDateCN,
    formatPctChange,
} from "@/utils/dataTransform";

interface HeroKpiStripProps {
    rawData: MarketDataPoint[] | null;
    latest: MarketDataPoint | null;
    prev: MarketDataPoint | null;
    trend: TrendAnalysis | null;
    settings: DashboardSettings;
}

function RadialRiskGauge({
    value,
    colorHex,
}: {
    value: number | null;
    colorHex: string;
}) {
    const clamped = value === null ? 0 : Math.max(0, Math.min(100, value));
    const radius = 38;
    const circumference = 2 * Math.PI * radius;
    const arcSpan = circumference * 0.75; // 270 deg gauge
    const dashOffset = arcSpan - (arcSpan * clamped) / 100;

    return (
        <div className="relative w-24 h-24 shrink-0">
            <svg viewBox="0 0 100 100" className="w-full h-full -rotate-[225deg]">
                <circle
                    cx="50"
                    cy="50"
                    r={radius}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="8"
                    strokeLinecap="round"
                    strokeDasharray={`${arcSpan} ${circumference}`}
                    className="text-slate-200 dark:text-slate-800"
                />
                <circle
                    cx="50"
                    cy="50"
                    r={radius}
                    fill="none"
                    stroke={colorHex}
                    strokeWidth="8"
                    strokeLinecap="round"
                    strokeDasharray={`${arcSpan} ${circumference}`}
                    strokeDashoffset={dashOffset}
                    style={{
                        transition: "stroke-dashoffset 600ms cubic-bezier(0.22, 1, 0.36, 1)",
                        filter: `drop-shadow(0 0 6px ${colorHex}66)`,
                    }}
                />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
                    指数
                </span>
                <span
                    className="text-2xl font-bold font-mono tabular-nums tracking-tight leading-none mt-0.5"
                    style={{ color: colorHex }}>
                    {value !== null ? value.toFixed(1) : "—"}
                </span>
            </div>
        </div>
    );
}

interface TickerCardProps {
    label: string;
    value: string;
    unit?: string;
    sublabel?: string;
    change: ReturnType<typeof formatPctChange>;
}

function TickerCard({ label, value, unit, sublabel, change }: TickerCardProps) {
    const isUp = change?.direction === "up";
    const isDown = change?.direction === "down";

    return (
        <div className="terminal-card p-4 flex flex-col justify-between min-h-[112px] hover:border-slate-300 dark:hover:border-slate-700 transition-colors">
            <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    {label}
                </span>
                {change ? (
                    <span
                        className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[11px] font-mono font-medium tabular-nums ${
                            isUp
                                ? "bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-400"
                                : isDown
                                  ? "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400"
                                  : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                        }`}>
                        {isUp ? (
                            <ArrowUpRight className="w-3 h-3" />
                        ) : isDown ? (
                            <ArrowDownRight className="w-3 h-3" />
                        ) : (
                            <Minus className="w-3 h-3" />
                        )}
                        {change.percent > 0 ? "+" : ""}
                        {change.percent.toFixed(2)}%
                    </span>
                ) : (
                    <span className="text-[11px] text-slate-400">—</span>
                )}
            </div>

            <div className="mt-2">
                <div className="flex items-baseline gap-1.5">
                    <span className="text-2xl font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-white">
                        {value}
                    </span>
                    {unit && (
                        <span className="text-xs font-medium text-slate-400">
                            {unit}
                        </span>
                    )}
                </div>
                {sublabel && (
                    <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        {sublabel}
                    </div>
                )}
            </div>
        </div>
    );
}

export default function HeroKpiStrip({
    rawData,
    latest,
    prev,
    trend,
    settings,
}: HeroKpiStripProps) {
    const score = latest?.escape_index_0_100 ?? null;
    const tier = getRiskTier(score, settings);

    const dangerDays = calculateConsecutiveDays(rawData, settings.dangerThreshold, "gte");
    const warningDays = calculateConsecutiveDays(rawData, settings.warningThreshold, "gte");
    const safeDays = calculateConsecutiveDays(rawData, settings.safeThreshold, "lt");

    const consecutiveNote =
        dangerDays > 0
            ? `连续 ${dangerDays} 日高于危险线`
            : warningDays > 0
              ? `连续 ${warningDays} 日高于警戒线`
              : safeDays > 0
                ? `连续 ${safeDays} 日位于安全区`
                : null;

    const shChange = formatPctChange(
        latest?.shanghai_close ?? null,
        prev?.shanghai_close ?? null,
    );
    const hsChange = formatPctChange(
        latest?.hs300_close ?? null,
        prev?.hs300_close ?? null,
    );
    const turnoverChange = formatPctChange(
        latest?.csi_turnover_amt ?? null,
        prev?.csi_turnover_amt ?? null,
    );
    const marginChange = formatPctChange(
        latest?.margin_total ?? null,
        prev?.margin_total ?? null,
    );

    return (
        <section
            aria-label="核心市场指标概览"
            className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            {/* Hero Escape Index Gauge Card */}
            <div className="xl:col-span-4 terminal-card p-4 sm:p-5 relative overflow-hidden">
                <div
                    className="pointer-events-none absolute -top-12 -right-12 w-40 h-40 rounded-full blur-3xl opacity-20"
                    style={{ backgroundColor: tier.colorHex }}
                />
                <div className="relative flex items-center gap-4">
                    <RadialRiskGauge value={score} colorHex={tier.colorHex} />

                    <div className="flex-1 min-w-0">
                        <div className="flex items-center flex-wrap gap-2">
                            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                                当前逃顶指数
                            </span>
                            <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold ring-1 ring-inset ${tier.badgeClass}`}>
                                {tier.id === "extreme" || tier.id === "high" ? (
                                    <AlertTriangle className="w-3 h-3" />
                                ) : null}
                                {tier.label}
                            </span>
                        </div>

                        <div className="mt-1.5 flex items-baseline gap-2.5 flex-wrap">
                            <span className="text-3xl font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-white">
                                {score !== null ? score.toFixed(2) : "—"}
                            </span>
                            {trend && (
                                <span
                                    className={`inline-flex items-center gap-1 text-xs font-mono font-semibold tabular-nums ${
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
                                    7日 {trend.change > 0 ? "+" : ""}
                                    {trend.change.toFixed(2)}
                                </span>
                            )}
                        </div>

                        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                            <span>{latest ? formatDateCN(latest.dateStr) : "—"}</span>
                            {consecutiveNote && (
                                <span className={`font-medium ${tier.textClass}`}>
                                    {consecutiveNote}
                                </span>
                            )}
                        </div>
                    </div>
                </div>
            </div>

            {/* 4 Key Market Tickers */}
            <div className="xl:col-span-8 grid grid-cols-2 lg:grid-cols-4 gap-4">
                <TickerCard
                    label="上证指数"
                    value={
                        latest?.shanghai_close !== null && latest?.shanghai_close !== undefined
                            ? latest.shanghai_close.toFixed(2)
                            : "—"
                    }
                    unit="点"
                    sublabel={
                        latest?.shanghai_amplitude !== null &&
                        latest?.shanghai_amplitude !== undefined
                            ? `振幅 ${latest.shanghai_amplitude.toFixed(2)}%`
                            : undefined
                    }
                    change={shChange}
                />
                <TickerCard
                    label="沪深300"
                    value={
                        latest?.hs300_close !== null && latest?.hs300_close !== undefined
                            ? latest.hs300_close.toFixed(2)
                            : "—"
                    }
                    unit="点"
                    sublabel={
                        latest?.hs300_pe_ttm !== null && latest?.hs300_pe_ttm !== undefined
                            ? `PE-TTM ${latest.hs300_pe_ttm.toFixed(2)}`
                            : undefined
                    }
                    change={hsChange}
                />
                <TickerCard
                    label="全市场成交额"
                    value={
                        latest?.csi_turnover_amt !== null &&
                        latest?.csi_turnover_amt !== undefined
                            ? (latest.csi_turnover_amt / 1e12).toFixed(2)
                            : "—"
                    }
                    unit="万亿"
                    sublabel={
                        latest?.hs300_turnover_rate !== null &&
                        latest?.hs300_turnover_rate !== undefined
                            ? `换手率 ${latest.hs300_turnover_rate.toFixed(2)}%`
                            : undefined
                    }
                    change={turnoverChange}
                />
                <TickerCard
                    label="融资余额"
                    value={
                        latest?.margin_total !== null && latest?.margin_total !== undefined
                            ? (latest.margin_total / 10000).toFixed(2)
                            : "—"
                    }
                    unit="万亿"
                    sublabel={
                        latest?.crowding_z !== null && latest?.crowding_z !== undefined
                            ? `拥挤度 ${latest.crowding_z >= 0 ? "+" : ""}${latest.crowding_z.toFixed(2)}σ`
                            : undefined
                    }
                    change={marginChange}
                />
            </div>
        </section>
    );
}
