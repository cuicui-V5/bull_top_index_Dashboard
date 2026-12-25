import { type ReactNode, useMemo } from "react";
import {
    Activity,
    DollarSign,
    Gauge,
    Search,
    TrendingDown,
    TrendingUp,
    Users,
} from "lucide-react";
import type { MarketDataPoint } from "@/types/market";
import {
    findLatestValid,
    findPrevValidValue,
    formatCompactNumber,
    formatPctChange,
} from "@/utils/dataTransform";

interface MarketSentimentPanelProps {
    data: MarketDataPoint[] | null;
}

interface MetricCardProps {
    title: string;
    valueText: string;
    icon: ReactNode;
    change: ReturnType<typeof formatPctChange>;
}

function MetricCard({ title, valueText, icon, change }: MetricCardProps) {
    const isUp = change?.direction === "up";
    const isDown = change?.direction === "down";

    return (
        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200/60 dark:border-slate-800/80 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-white dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700 flex items-center justify-center text-slate-500 dark:text-slate-300 shrink-0">
                    {icon}
                </div>
                <div className="min-w-0">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {title}
                    </div>
                    <div className="text-sm font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                        {valueText}
                    </div>
                </div>
            </div>

            {change ? (
                <div
                    className={`flex items-center gap-0.5 text-[11px] font-mono font-medium tabular-nums shrink-0 ${
                        isUp
                            ? "text-rose-600 dark:text-rose-400"
                            : isDown
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-slate-400"
                    }`}>
                    {isUp && <TrendingUp className="w-3 h-3" />}
                    {isDown && <TrendingDown className="w-3 h-3" />}
                    <span>
                        {change.percent > 0 ? "+" : ""}
                        {change.percent.toFixed(1)}%
                    </span>
                </div>
            ) : (
                <span className="text-[11px] text-slate-400 shrink-0">—</span>
            )}
        </div>
    );
}

export default function MarketSentimentPanel({ data }: MarketSentimentPanelProps) {
    // Hooks always called unconditionally before any early return
    const snapshot = useMemo(() => {
        if (!data || data.length === 0) return null;

        const latest =
            findLatestValid(data, "csi_turnover_amt") ?? data[data.length - 1];
        const idx = data.indexOf(latest);

        const metrics = {
            douyin: {
                value: latest.douyin_search,
                change: formatPctChange(
                    latest.douyin_search,
                    findPrevValidValue(data, idx, "douyin_search"),
                ),
            },
            margin: {
                value: latest.margin_total,
                change: formatPctChange(
                    latest.margin_total,
                    findPrevValidValue(data, idx, "margin_total"),
                ),
            },
            csiTurnover: {
                value: latest.csi_turnover_amt,
                change: formatPctChange(
                    latest.csi_turnover_amt,
                    findPrevValidValue(data, idx, "csi_turnover_amt"),
                ),
            },
            turnoverRate: {
                value: latest.hs300_turnover_rate,
                change: formatPctChange(
                    latest.hs300_turnover_rate,
                    findPrevValidValue(data, idx, "hs300_turnover_rate"),
                ),
            },
            crowding: {
                value: latest.crowding_z,
                change: formatPctChange(
                    latest.crowding_z,
                    findPrevValidValue(data, idx, "crowding_z"),
                ),
            },
        };

        let score = 0;
        let validCount = 0;
        if (latest.douyin_search !== null) {
            validCount++;
            if (latest.douyin_search > 100_000) score++;
        }
        if (latest.margin_total !== null) {
            validCount++;
            if (latest.margin_total > 15_000) score++;
        }
        if (latest.hs300_turnover_rate !== null) {
            validCount++;
            if (latest.hs300_turnover_rate > 1.2) score++;
        }
        if (latest.crowding_z !== null) {
            validCount++;
            if (latest.crowding_z > 0.8) score++;
        }

        const level =
            validCount === 0
                ? {
                      label: "未知",
                      desc: "样本不足，无法判断当前情绪状态。",
                      badge:
                          "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300",
                  }
                : score >= 3
                  ? {
                        label: "过热",
                        desc: "多项情绪与杠杆指标同步亢奋，注意拥挤踩踏风险。",
                        badge:
                            "bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:ring-rose-500/30",
                    }
                  : score >= 2
                    ? {
                          label: "偏热",
                          desc: "交投情绪升温，建议结合估值与指数点位理性控制仓位。",
                          badge:
                              "bg-orange-50 text-orange-700 ring-1 ring-inset ring-orange-200 dark:bg-orange-500/15 dark:text-orange-300 dark:ring-orange-500/30",
                      }
                    : score >= 1
                      ? {
                            label: "中性",
                            desc: "市场情绪基本正常，无明显极端拥挤或恐慌特征。",
                            badge:
                                "bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:ring-sky-500/30",
                        }
                      : {
                            label: "偏冷",
                            desc: "市场交投清淡，情绪处于相对低位。",
                            badge:
                                "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/30",
                        };

        return { dateStr: latest.dateStr, metrics, level };
    }, [data]);

    if (!snapshot) return null;

    const { metrics, level, dateStr } = snapshot;

    return (
        <div className="terminal-card p-5 space-y-4">
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                    <Gauge className="w-4 h-4 text-teal-500" />
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                        市场情绪温度计
                    </h2>
                </div>
                <span className="text-[11px] font-mono text-slate-400">{dateStr}</span>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-3">
                <div className="min-w-0">
                    <div className="text-[11px] text-slate-400 mb-0.5">
                        综合情绪状态
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        {level.desc}
                    </p>
                </div>
                <span
                    className={`px-3 py-1 rounded-full text-xs font-bold shrink-0 ${level.badge}`}>
                    {level.label}
                </span>
            </div>

            <div className="space-y-2">
                <MetricCard
                    title="抖音搜索热度"
                    valueText={formatCompactNumber(metrics.douyin.value, 1)}
                    icon={<Search className="w-4 h-4" />}
                    change={metrics.douyin.change}
                />
                <MetricCard
                    title="融资余额"
                    valueText={
                        metrics.margin.value !== null
                            ? `${(metrics.margin.value / 10000).toFixed(2)} 万亿`
                            : "—"
                    }
                    icon={<DollarSign className="w-4 h-4" />}
                    change={metrics.margin.change}
                />
                <MetricCard
                    title="全市场成交额"
                    valueText={
                        metrics.csiTurnover.value !== null
                            ? `${(metrics.csiTurnover.value / 1e12).toFixed(2)} 万亿`
                            : "—"
                    }
                    icon={<Activity className="w-4 h-4" />}
                    change={metrics.csiTurnover.change}
                />
                <MetricCard
                    title="沪深300换手率"
                    valueText={
                        metrics.turnoverRate.value !== null
                            ? `${metrics.turnoverRate.value.toFixed(2)}%`
                            : "—"
                    }
                    icon={<Gauge className="w-4 h-4" />}
                    change={metrics.turnoverRate.change}
                />
                <MetricCard
                    title="市场拥挤度 Z-Score"
                    valueText={
                        metrics.crowding.value !== null
                            ? `${metrics.crowding.value >= 0 ? "+" : ""}${metrics.crowding.value.toFixed(2)}σ`
                            : "—"
                    }
                    icon={<Users className="w-4 h-4" />}
                    change={metrics.crowding.change}
                />
            </div>
        </div>
    );
}
