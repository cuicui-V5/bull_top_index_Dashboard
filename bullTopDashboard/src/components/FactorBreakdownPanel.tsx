import { useMemo } from "react";
import { Cpu, Flame } from "lucide-react";
import { FACTOR_DIMENSIONS } from "@/config/indicators";
import type { MarketDataPoint } from "@/types/market";

interface FactorBreakdownPanelProps {
    latestData: MarketDataPoint | null;
}

const MAX_Z = 3;

function getZColor(z: number): string {
    if (z >= 1.5) return "#f43f5e"; // 极热
    if (z >= 0.7) return "#f97316"; // 偏热
    if (z >= 0) return "#f59e0b"; // 温热
    if (z >= -0.7) return "#14b8a6"; // 温和偏冷
    return "#10b981"; // 冰冷
}

function getZBadgeClass(z: number): string {
    if (z >= 1.5) return "text-rose-600 dark:text-rose-400";
    if (z >= 0.7) return "text-orange-600 dark:text-orange-400";
    if (z >= 0) return "text-amber-600 dark:text-amber-400";
    return "text-emerald-600 dark:text-emerald-400";
}

export default function FactorBreakdownPanel({
    latestData,
}: FactorBreakdownPanelProps) {
    // Identify top 2 hottest risk drivers unconditionally
    const topDrivers = useMemo(() => {
        if (!latestData) return [];
        const items: { label: string; z: number; weight: number }[] = [];
        for (const dim of FACTOR_DIMENSIONS) {
            for (const f of dim.factors) {
                const z = latestData[f.key];
                if (z !== null && Number.isFinite(z)) {
                    items.push({ label: f.label, z, weight: f.weight });
                }
            }
        }
        return items
            .toSorted((a, b) => b.z - a.z)
            .slice(0, 2);
    }, [latestData]);

    if (!latestData) return null;

    return (
        <div className="terminal-card p-4 sm:p-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
                <div className="flex items-center gap-2">
                    <Cpu className="w-4 h-4 text-teal-500" />
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                        双层多因子归因拆解（慢变量水位 × 快变量拥挤）
                    </h2>
                </div>
                <span className="text-[11px] font-mono text-slate-400">
                    基准日 {latestData.dateStr} · 区间 [-3σ, +3σ]
                </span>
            </div>

            {/* Dual-Layer Regime & Gate Summary */}
            <div className="mb-4 grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                <div className="px-3 py-2 rounded-xl bg-purple-50/70 dark:bg-purple-500/10 border border-purple-200/70 dark:border-purple-500/25 flex items-center justify-between gap-2">
                    <span className="text-slate-600 dark:text-slate-300">大周期水位 (Macro)</span>
                    <span className="font-mono tabular-nums font-bold text-purple-700 dark:text-purple-300">
                        {latestData.macro_score !== null ? `${latestData.macro_score.toFixed(1)} 分` : "—"}
                    </span>
                </div>
                <div className="px-3 py-2 rounded-xl bg-rose-50/70 dark:bg-rose-500/10 border border-rose-200/70 dark:border-rose-500/25 flex items-center justify-between gap-2">
                    <span className="text-slate-600 dark:text-slate-300">短期拥挤 (Micro)</span>
                    <span className="font-mono tabular-nums font-bold text-rose-700 dark:text-rose-300">
                        {latestData.micro_z !== null
                            ? `${latestData.micro_z >= 0 ? "+" : ""}${latestData.micro_z.toFixed(2)}σ`
                            : "—"}
                    </span>
                </div>
                <div className="px-3 py-2 rounded-xl bg-sky-50/70 dark:bg-sky-500/10 border border-sky-200/70 dark:border-sky-500/25 flex items-center justify-between gap-2">
                    <span className="text-slate-600 dark:text-slate-300">方向门控 (Gate)</span>
                    <span className="font-mono tabular-nums font-bold text-sky-700 dark:text-sky-300">
                        {latestData.dir_gate !== null ? `${(latestData.dir_gate * 100).toFixed(0)}%` : "—"}
                        {latestData.dir_gate === 0
                            ? " · 下跌拦截"
                            : latestData.dir_gate === 1
                              ? " · 上行放行"
                              : " · 过渡"}
                    </span>
                </div>
            </div>

            {latestData.macro_score !== null &&
                latestData.macro_score < 60 &&
                latestData.micro_z !== null &&
                latestData.micro_z > 0.8 && (
                    <div className="mb-4 px-3.5 py-2 rounded-xl bg-amber-50/80 dark:bg-amber-500/10 border border-amber-200/70 dark:border-amber-500/25 text-xs text-amber-800 dark:text-amber-200">
                        当前大周期水位偏低（{latestData.macro_score.toFixed(1)} 分），短期脉冲已门控衰减，避免底部反弹误报逃顶。
                    </div>
                )}

            {topDrivers.length > 0 && (
                <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-rose-50/70 dark:bg-rose-500/10 border border-rose-200/70 dark:border-rose-500/25 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-rose-600 dark:text-rose-400">
                        <Flame className="w-3.5 h-3.5" />
                        当前主要过热驱动：
                    </span>
                    <span className="text-slate-700 dark:text-slate-200">
                        {topDrivers.map((d, i) => (
                            <span key={d.label}>
                                {i > 0 && "、"}
                                <strong>{d.label}</strong>{" "}
                                <span className="font-mono tabular-nums font-semibold text-rose-600 dark:text-rose-300">
                                    ({d.z >= 0 ? "+" : ""}
                                    {d.z.toFixed(2)}σ)
                                </span>
                            </span>
                        ))}
                    </span>
                </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {FACTOR_DIMENSIONS.map(dim => (
                    <div
                        key={dim.id}
                        className="p-3.5 rounded-xl bg-slate-50/80 dark:bg-slate-900/50 border border-slate-200/70 dark:border-slate-800/80">
                        <div className="flex items-center justify-between mb-3">
                            <div className="flex items-center gap-2">
                                <span
                                    className="w-2 h-2 rounded-full"
                                    style={{ backgroundColor: dim.accentColor }}
                                />
                                <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                                    {dim.name}
                                </span>
                            </div>
                            <span
                                className="text-[11px] font-mono font-semibold px-1.5 py-0.5 rounded"
                                style={{
                                    color: dim.accentColor,
                                    backgroundColor: `${dim.accentColor}1a`,
                                }}>
                                权重 {dim.weight}%
                            </span>
                        </div>

                        <div className="space-y-3">
                            {dim.factors.map(factor => {
                                const rawZ = latestData[factor.key];
                                const hasVal = rawZ !== null && Number.isFinite(rawZ);
                                const z = hasVal ? rawZ : 0;
                                const clamped = Math.max(-MAX_Z, Math.min(MAX_Z, z));
                                const pctWidth = (Math.abs(clamped) / MAX_Z) * 50;
                                const isPos = clamped >= 0;
                                const color = getZColor(z);

                                return (
                                    <div key={factor.key}>
                                        <div className="flex items-center justify-between text-xs mb-1">
                                            <div className="flex items-center gap-1.5 min-w-0">
                                                <span className="text-slate-700 dark:text-slate-200 font-medium truncate">
                                                    {factor.label}
                                                </span>
                                                <span className="text-[10px] text-slate-400 font-mono">
                                                    {factor.weight}%
                                                </span>
                                            </div>
                                            <span
                                                className={`font-mono tabular-nums font-semibold ${
                                                    hasVal
                                                        ? getZBadgeClass(z)
                                                        : "text-slate-400"
                                                }`}>
                                                {hasVal
                                                    ? `${z >= 0 ? "+" : ""}${z.toFixed(2)}σ`
                                                    : "—"}
                                            </span>
                                        </div>

                                        {/* Diverging bar centered at 0 */}
                                        <div
                                            className="relative h-2 rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden"
                                            title={factor.description}>
                                            <div className="absolute left-1/2 top-0 bottom-0 w-px bg-slate-400/50 dark:bg-slate-600 z-10" />
                                            {hasVal && (
                                                <div
                                                    className="absolute top-0 bottom-0 rounded-full transition-all duration-500"
                                                    style={{
                                                        backgroundColor: color,
                                                        left: isPos
                                                            ? "50%"
                                                            : `${50 - pctWidth}%`,
                                                        width: `${Math.max(pctWidth, 1.5)}%`,
                                                        boxShadow: `0 0 8px ${color}55`,
                                                    }}
                                                />
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}
