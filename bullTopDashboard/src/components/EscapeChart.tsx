import { useEffect, useMemo, useRef } from "react";
import * as echarts from "echarts";
import { Activity, AlertTriangle, Calendar, History, RefreshCw, X } from "lucide-react";
import {
    HISTORICAL_PRESETS,
    OVERLAY_OPTION_MAP,
    getRiskTier,
} from "@/config/indicators";
import type {
    DashboardSettings,
    HistoricalPreset,
    MarketDataPoint,
    NumericMetricKey,
    OverlayMode,
    QuickRangeKey,
    ViewPeriod,
} from "@/types/market";
import {
    formatCompactNumber,
    normalizeSeriesValue,
} from "@/utils/dataTransform";

interface EscapeChartProps {
    data: MarketDataPoint[] | null;
    loading: boolean;
    error: string | null;
    isDark: boolean;
    settings: DashboardSettings;
    selectedOverlays: NumericMetricKey[];
    overlayMode: OverlayMode;
    onOverlayModeChange: (mode: OverlayMode) => void;
    onRemoveOverlay: (key: NumericMetricKey) => void;
    view: ViewPeriod;
    onViewChange: (view: ViewPeriod) => void;
    rangeStart: string;
    rangeEnd: string;
    onRangeStartChange: (v: string) => void;
    onRangeEndChange: (v: string) => void;
    quickRange: QuickRangeKey | null;
    onQuickRange: (key: QuickRangeKey) => void;
    activePreset: HistoricalPreset | null;
    onMaxPointsChange: (v: number) => void;
}

const QUICK_RANGES: { key: QuickRangeKey; label: string }[] = [
    { key: "30d", label: "30天" },
    { key: "3m", label: "3月" },
    { key: "6m", label: "6月" },
    { key: "1y", label: "1年" },
    { key: "3y", label: "3年" },
    { key: "all", label: "全部" },
];

const VIEW_PERIODS: { key: ViewPeriod; label: string }[] = [
    { key: "day", label: "日" },
    { key: "week", label: "周" },
    { key: "month", label: "月" },
    { key: "year", label: "年" },
];

export default function EscapeChart({
    data,
    loading,
    error,
    isDark,
    settings,
    selectedOverlays,
    overlayMode,
    onOverlayModeChange,
    onRemoveOverlay,
    view,
    onViewChange,
    rangeStart,
    rangeEnd,
    onRangeStartChange,
    onRangeEndChange,
    quickRange,
    onQuickRange,
    activePreset,
    onMaxPointsChange,
}: EscapeChartProps) {
    const chartContainerRef = useRef<HTMLDivElement>(null);
    const chartInstanceRef = useRef<echarts.ECharts | null>(null);

    // Effective dual-axis only makes sense with at least 1 overlay
    const primaryOverlayKey = selectedOverlays[0] ?? null;
    const primaryOverlay = primaryOverlayKey
        ? OVERLAY_OPTION_MAP[primaryOverlayKey]
        : null;
    const useDualAxis = overlayMode === "dual-axis" && Boolean(primaryOverlay);

    const chartOption = useMemo<echarts.EChartsOption | null>(() => {
        if (!data || data.length === 0) return null;

        const dates = data.map(d => d.dateStr);
        const escapeSeries = data.map(d => d.escape_index_0_100);

        const textColor = isDark ? "#94a3b8" : "#64748b";
        const splitColor = isDark
            ? "rgba(148, 163, 184, 0.10)"
            : "rgba(15, 23, 42, 0.06)";
        const axisLineColor = isDark
            ? "rgba(148, 163, 184, 0.22)"
            : "rgba(15, 23, 42, 0.15)";
        const crosshairColor = isDark
            ? "rgba(45, 212, 191, 0.45)"
            : "rgba(13, 148, 136, 0.4)";

        // Build vertical peak event markLine when a historical bull-top preset is active
        const eventMarkLines: unknown[] = [];
        if (activePreset) {
            const targetIdx = data.findIndex(d => d.dateStr >= activePreset.peakDate);
            if (targetIdx >= 0) {
                const pt = data[targetIdx];
                eventMarkLines.push({
                    xAxis: pt.dateStr,
                    lineStyle: {
                        color: "#f43f5e",
                        type: "dotted",
                        width: 1.6,
                    },
                    label: {
                        formatter: `${activePreset.shortLabel} · ${activePreset.peakLabel}`,
                        position: "end",
                        distance: 6,
                        color: isDark ? "#fda4af" : "#be123c",
                        backgroundColor: isDark
                            ? "rgba(244, 63, 94, 0.16)"
                            : "rgba(244, 63, 94, 0.10)",
                        padding: [2, 6],
                        borderRadius: 4,
                        fontSize: 10,
                        fontWeight: 600,
                    },
                });
            }
        }

        // Risk bands (markArea)
        const markAreaData: unknown[] = settings.showRiskZones
            ? [
                  [
                      {
                          yAxis: settings.dangerThreshold,
                          itemStyle: {
                              color: isDark
                                  ? "rgba(244, 63, 94, 0.10)"
                                  : "rgba(244, 63, 94, 0.08)",
                          },
                      },
                      { yAxis: 100 },
                  ],
                  [
                      {
                          yAxis: settings.warningThreshold,
                          itemStyle: {
                              color: isDark
                                  ? "rgba(249, 115, 22, 0.07)"
                                  : "rgba(249, 115, 22, 0.06)",
                          },
                      },
                      { yAxis: settings.dangerThreshold },
                  ],
                  [
                      {
                          yAxis: settings.safeThreshold,
                          itemStyle: {
                              color: isDark
                                  ? "rgba(234, 179, 8, 0.05)"
                                  : "rgba(234, 179, 8, 0.04)",
                          },
                      },
                      { yAxis: settings.warningThreshold },
                  ],
              ]
            : [];

        // Threshold lines (markLine) + optional historical peak vertical line
        const markLineData: unknown[] = [
            ...(settings.showThresholds
                ? [
                      {
                          yAxis: settings.dangerThreshold,
                          lineStyle: { color: "#f43f5e", type: "dashed", width: 1.2 },
                          label: {
                              formatter: `危险 ${settings.dangerThreshold}`,
                              position: "insideStartTop",
                              color: isDark ? "#fb7185" : "#e11d48",
                              fontSize: 10,
                              fontWeight: 600,
                          },
                      },
                      {
                          yAxis: settings.warningThreshold,
                          lineStyle: { color: "#f97316", type: "dashed", width: 1 },
                          label: {
                              formatter: `警戒 ${settings.warningThreshold}`,
                              position: "insideStartTop",
                              color: isDark ? "#fb923c" : "#ea580c",
                              fontSize: 10,
                          },
                      },
                      {
                          yAxis: settings.safeThreshold,
                          lineStyle: { color: "#14b8a6", type: "dashed", width: 1 },
                          label: {
                              formatter: `安全 ${settings.safeThreshold}`,
                              position: "insideStartBottom",
                              color: isDark ? "#2dd4bf" : "#0d9488",
                              fontSize: 10,
                          },
                      },
                  ]
                : []),
            ...eventMarkLines,
        ];

        const series: echarts.SeriesOption[] = [
            {
                name: "逃顶指数",
                type: "line",
                yAxisIndex: 0,
                data: escapeSeries,
                showSymbol: false,
                smooth: false,
                clip: true,
                lineStyle: {
                    width: 2,
                    color: isDark ? "#2dd4bf" : "#0d9488",
                },
                itemStyle: {
                    color: isDark ? "#2dd4bf" : "#0d9488",
                },
                areaStyle: {
                    color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                        {
                            offset: 0,
                            color: isDark
                                ? "rgba(45, 212, 191, 0.28)"
                                : "rgba(13, 148, 136, 0.22)",
                        },
                        {
                            offset: 1,
                            color: isDark
                                ? "rgba(45, 212, 191, 0.01)"
                                : "rgba(13, 148, 136, 0.01)",
                        },
                    ]),
                },
                markArea: settings.showRiskZones
                    ? { silent: true, data: markAreaData as never }
                    : undefined,
                markLine:
                    markLineData.length > 0
                        ? { silent: true, symbol: "none", data: markLineData as never }
                        : undefined,
                z: 4,
            },
        ];

        // Add selected overlay series
        selectedOverlays.forEach((key, idx) => {
            const option = OVERLAY_OPTION_MAP[key];
            if (!option) return;

            const validValues = data
                .map(d => d[key])
                .filter((v): v is number => v !== null && Number.isFinite(v));

            if (validValues.length === 0) return;

            const minVal =
                option.minValue !== null ? option.minValue : Math.min(...validValues);
            const maxVal =
                option.maxValue !== null ? option.maxValue : Math.max(...validValues);

            const isRealAxis = useDualAxis && idx === 0;

            const values = data.map(d => {
                const raw = d[key];
                if (raw === null || !Number.isFinite(raw)) return null;
                if (isRealAxis) return raw;
                return Number(
                    normalizeSeriesValue(raw, minVal, maxVal, option.scale).toFixed(2),
                );
            });

            series.push({
                name: option.label,
                type: "line",
                yAxisIndex: isRealAxis ? 1 : 0,
                data: values,
                showSymbol: false,
                smooth: false,
                clip: true,
                lineStyle: {
                    width: isRealAxis ? 1.8 : 1.5,
                    color: option.color,
                    type: isRealAxis ? "solid" : "dashed",
                    opacity: 0.9,
                },
                itemStyle: { color: option.color },
                z: 3,
            });
        });

        const yAxes: echarts.YAXisComponentOption[] = [
            {
                type: "value",
                name: "逃顶指数",
                nameTextStyle: { color: textColor, fontSize: 11, padding: [0, 0, 0, 8] },
                min: 0,
                max: 100,
                splitNumber: 5,
                axisLabel: { color: textColor, fontSize: 11 },
                splitLine: { lineStyle: { color: splitColor } },
            },
        ];

        if (useDualAxis && primaryOverlay) {
            yAxes.push({
                type: primaryOverlay.scale === "log" ? "log" : "value",
                name: primaryOverlay.unit
                    ? `${primaryOverlay.shortLabel} (${primaryOverlay.unit})`
                    : primaryOverlay.shortLabel,
                nameTextStyle: {
                    color: primaryOverlay.color,
                    fontSize: 11,
                    padding: [0, 8, 0, 0],
                },
                position: "right",
                scale: true,
                axisLabel: {
                    color: primaryOverlay.color,
                    fontSize: 11,
                    formatter: (val: number) => {
                        if (primaryOverlay.key === "csi_turnover_amt") {
                            return `${(val / 1e12).toFixed(1)}`;
                        }
                        if (primaryOverlay.key === "margin_total") {
                            return `${(val / 10000).toFixed(1)}`;
                        }
                        if (primaryOverlay.key === "douyin_search") {
                            return formatCompactNumber(val, 1);
                        }
                        return String(Math.round(val * 10) / 10);
                    },
                },
                splitLine: { show: false },
                axisLine: { show: true, lineStyle: { color: axisLineColor } },
            });
        }

        const dataZoom: echarts.DataZoomComponentOption[] = [
            {
                type: "inside",
                xAxisIndex: 0,
                start: 0,
                end: 100,
                filterMode: "none",
            },
        ];

        if (settings.showDataZoom) {
            dataZoom.push({
                type: "slider",
                xAxisIndex: 0,
                start: 0,
                end: 100,
                height: 22,
                bottom: 8,
                borderColor: "transparent",
                backgroundColor: isDark
                    ? "rgba(30, 41, 59, 0.55)"
                    : "rgba(226, 232, 240, 0.65)",
                fillerColor: isDark
                    ? "rgba(45, 212, 191, 0.18)"
                    : "rgba(13, 148, 136, 0.16)",
                handleStyle: {
                    color: isDark ? "#2dd4bf" : "#0d9488",
                    borderColor: isDark ? "#0f172a" : "#ffffff",
                },
                moveHandleStyle: {
                    color: isDark ? "#475569" : "#94a3b8",
                },
                textStyle: { color: textColor, fontSize: 10 },
                dataBackground: {
                    lineStyle: {
                        color: isDark ? "#334155" : "#cbd5e1",
                    },
                    areaStyle: {
                        color: isDark ? "#1e293b" : "#e2e8f0",
                    },
                },
            });
        }

        return {
            animationDuration: 240,
            animationEasing: "cubicOut",
            grid: {
                top: activePreset ? 44 : 38,
                left: 48,
                right: useDualAxis ? 62 : 20,
                bottom: settings.showDataZoom ? 56 : 28,
            },
            tooltip: {
                trigger: "axis",
                confine: true,
                backgroundColor: isDark
                    ? "rgba(15, 23, 42, 0.94)"
                    : "rgba(255, 255, 255, 0.96)",
                borderColor: isDark
                    ? "rgba(148, 163, 184, 0.22)"
                    : "rgba(15, 23, 42, 0.10)",
                borderWidth: 1,
                padding: [12, 14],
                textStyle: {
                    color: isDark ? "#e2e8f0" : "#0f172a",
                    fontSize: 12,
                },
                axisPointer: {
                    type: "cross",
                    lineStyle: { color: crosshairColor, width: 1, type: "dashed" },
                    crossStyle: { color: crosshairColor, width: 1 },
                    label: {
                        backgroundColor: isDark ? "#1e293b" : "#0f172a",
                        color: "#f8fafc",
                        fontSize: 10,
                    },
                },
                formatter: params => {
                    const arr = Array.isArray(params) ? params : [params];
                    const idx = arr[0]?.dataIndex;
                    if (idx === undefined || !data[idx]) return "";
                    const pt = data[idx];
                    const tier = getRiskTier(pt.escape_index_0_100, settings);
                    const muted = isDark ? "#94a3b8" : "#64748b";
                    const divider = isDark
                        ? "rgba(148,163,184,0.16)"
                        : "rgba(15,23,42,0.08)";

                    const row = (label: string, val: string, dotColor?: string) => `
                        <div style="display:flex;justify-content:space-between;align-items:center;gap:18px;margin-top:4px;">
                            <span style="color:${muted};display:flex;align-items:center;gap:6px;">
                                ${dotColor ? `<span style="width:7px;height:7px;border-radius:99px;background:${dotColor};display:inline-block;"></span>` : ""}
                                ${label}
                            </span>
                            <span style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-variant-numeric:tabular-nums;font-weight:600;">${val}</span>
                        </div>
                    `;

                    return `
                        <div style="min-width:228px;font-size:12px;">
                            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;padding-bottom:6px;border-bottom:1px solid ${divider};">
                                <span style="font-weight:700;font-family:ui-monospace,monospace;">${pt.dateStr}</span>
                                <span style="font-size:11px;font-weight:600;color:${tier.colorHex};background:${tier.colorHex}1f;padding:1px 7px;border-radius:99px;">${tier.label}</span>
                            </div>
                            ${row("逃顶指数", pt.escape_index_0_100 !== null ? pt.escape_index_0_100.toFixed(2) : "—", isDark ? "#2dd4bf" : "#0d9488")}
                            ${row("上证指数", pt.shanghai_close !== null ? `${pt.shanghai_close.toFixed(2)} 点` : "—", "#f43f5e")}
                            ${row("沪深300", pt.hs300_close !== null ? `${pt.hs300_close.toFixed(2)} 点` : "—", "#3b82f6")}
                            ${row("沪深300 PE", pt.hs300_pe_ttm !== null ? `${pt.hs300_pe_ttm.toFixed(2)} 倍` : "—")}
                            ${row("全市场成交额", pt.csi_turnover_amt !== null ? `${(pt.csi_turnover_amt / 1e12).toFixed(2)} 万亿` : "—")}
                            ${row("换手率", pt.hs300_turnover_rate !== null ? `${pt.hs300_turnover_rate.toFixed(2)}%` : "—")}
                            ${row("融资余额", pt.margin_total !== null ? `${(pt.margin_total / 10000).toFixed(2)} 万亿` : "—")}
                            ${row("抖音热度", pt.douyin_search !== null ? formatCompactNumber(pt.douyin_search, 1) : "—")}
                        </div>
                    `;
                },
            },
            xAxis: {
                type: "category",
                data: dates,
                boundaryGap: false,
                axisLine: { lineStyle: { color: axisLineColor } },
                axisLabel: { color: textColor, fontSize: 11 },
                axisTick: { show: false },
            },
            yAxis: yAxes,
            dataZoom,
            series,
        };
    }, [data, isDark, settings, selectedOverlays, useDualAxis, primaryOverlay, activePreset]);

    // Initialize ECharts instance once and handle resizing
    useEffect(() => {
        const container = chartContainerRef.current;
        if (!container) return;

        const instance = echarts.init(container, undefined, { renderer: "canvas" });
        chartInstanceRef.current = instance;

        const resizeObserver = new ResizeObserver(() => {
            instance.resize();
        });
        resizeObserver.observe(container);

        return () => {
            resizeObserver.disconnect();
            instance.dispose();
            chartInstanceRef.current = null;
        };
    }, []);

    // Push updated option cleanly
    useEffect(() => {
        const instance = chartInstanceRef.current;
        if (!instance || !chartOption) return;
        instance.setOption(chartOption, { notMerge: true });
    }, [chartOption]);

    return (
        <div className="terminal-card p-4 sm:p-5 flex flex-col">
            {/* Top Controls */}
            <div className="flex flex-col gap-3 mb-4">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2 shrink-0">
                        <Activity className="w-4 h-4 text-teal-500 shrink-0" />
                        <h2 className="text-sm font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                            逃顶指数与市场走势
                        </h2>
                        <span className="text-[11px] text-slate-400 hidden 2xl:inline whitespace-nowrap">
                            支持滚轮缩放 · 悬停十字星
                        </span>
                    </div>

                    {/* Date Range Pickers + Quick Ranges */}
                    <div className="flex flex-wrap items-center gap-2">
                        <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl border border-slate-200/80 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-900/60 text-xs">
                            <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <input
                                type="date"
                                value={rangeStart}
                                onChange={e => onRangeStartChange(e.target.value)}
                                aria-label="开始日期"
                                className="bg-transparent text-slate-700 dark:text-slate-200 font-mono text-[11px] outline-none"
                            />
                            <span className="text-slate-400">–</span>
                            <input
                                type="date"
                                value={rangeEnd}
                                onChange={e => onRangeEndChange(e.target.value)}
                                aria-label="结束日期"
                                className="bg-transparent text-slate-700 dark:text-slate-200 font-mono text-[11px] outline-none"
                            />
                        </div>

                        <div className="flex items-center gap-0.5 p-0.5 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200/60 dark:border-slate-700/60">
                            {QUICK_RANGES.map(item => (
                                <button
                                    key={item.key}
                                    type="button"
                                    onClick={() => onQuickRange(item.key)}
                                    className={`px-2 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                                        quickRange === item.key
                                            ? "bg-white dark:bg-slate-950 text-teal-700 dark:text-teal-300 shadow-sm"
                                            : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                                    }`}>
                                    {item.label}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>

                {/* Historical Bull-Top Replay Presets */}
                <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400 mr-1">
                        <History className="w-3.5 h-3.5" />
                        历史牛顶复盘：
                    </span>
                    {HISTORICAL_PRESETS.map(preset => (
                        <button
                            key={preset.key}
                            type="button"
                            onClick={() => onQuickRange(preset.key)}
                            className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium border transition-colors ${
                                quickRange === preset.key
                                    ? "bg-rose-500/15 border-rose-500/40 text-rose-600 dark:text-rose-300"
                                    : "bg-transparent border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-400 hover:border-rose-400/50 hover:text-rose-600 dark:hover:text-rose-300"
                            }`}>
                            {preset.shortLabel}
                            <span className="ml-1 opacity-70 font-mono">
                                {preset.peakLabel}
                            </span>
                        </button>
                    ))}
                </div>
            </div>

            {/* Chart Canvas */}
            <div className="relative w-full h-[400px] sm:h-[440px]">
                <div ref={chartContainerRef} className="w-full h-full" />

                {loading && (
                    <div className="absolute inset-0 flex items-center justify-center bg-white/75 dark:bg-[#0e1525]/80 backdrop-blur-sm rounded-xl">
                        <div className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
                            <RefreshCw className="w-4 h-4 animate-spin text-teal-500" />
                            正在加载历史行情数据...
                        </div>
                    </div>
                )}

                {!loading && error && (
                    <div className="absolute inset-0 flex items-center justify-center bg-white/80 dark:bg-[#0e1525]/85 rounded-xl">
                        <div className="flex items-center gap-2 text-sm text-rose-600 dark:text-rose-400">
                            <AlertTriangle className="w-4 h-4" />
                            {error}
                        </div>
                    </div>
                )}

                {!loading && !error && (!data || data.length === 0) && (
                    <div className="absolute inset-0 flex items-center justify-center text-sm text-slate-400">
                        当前日期范围内暂无数据
                    </div>
                )}
            </div>

            {/* Bottom Toolbar */}
            <div className="mt-4 pt-3 border-t border-slate-200/70 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                    {/* Active Overlays Chips */}
                    {selectedOverlays.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 mr-2">
                            {selectedOverlays.map((key, idx) => {
                                const opt = OVERLAY_OPTION_MAP[key];
                                if (!opt) return null;
                                const isRightAxis = useDualAxis && idx === 0;
                                return (
                                    <span
                                        key={key}
                                        className="inline-flex items-center gap-1.5 pl-2 pr-1.5 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200/70 dark:border-slate-700/70">
                                        <span
                                            className="w-2 h-2 rounded-full"
                                            style={{ backgroundColor: opt.color }}
                                        />
                                        {opt.label}
                                        {isRightAxis && (
                                            <span className="text-[10px] text-slate-400">
                                                右轴
                                            </span>
                                        )}
                                        <button
                                            type="button"
                                            onClick={() => onRemoveOverlay(key)}
                                            className="p-0.5 rounded-full hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-400 hover:text-slate-700 dark:hover:text-slate-100"
                                            aria-label={`移除 ${opt.label}`}>
                                            <X className="w-3 h-3" />
                                        </button>
                                    </span>
                                );
                            })}
                        </div>
                    )}

                    {/* Dual Axis vs Normalized Toggle */}
                    {selectedOverlays.length > 0 && (
                        <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800/80 border border-slate-200/60 dark:border-slate-700/60">
                            <button
                                type="button"
                                onClick={() => onOverlayModeChange("dual-axis")}
                                className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors ${
                                    overlayMode === "dual-axis"
                                        ? "bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-sm"
                                        : "text-slate-500 dark:text-slate-400"
                                }`}>
                                双Y轴
                            </button>
                            <button
                                type="button"
                                onClick={() => onOverlayModeChange("normalized")}
                                className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors ${
                                    overlayMode === "normalized"
                                        ? "bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-sm"
                                        : "text-slate-500 dark:text-slate-400"
                                }`}>
                                归一化
                            </button>
                        </div>
                    )}
                </div>

                <div className="flex flex-wrap items-center gap-3">
                    {/* View Granularity */}
                    <div className="flex items-center gap-1.5">
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            周期
                        </span>
                        <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800/80 border border-slate-200/60 dark:border-slate-700/60">
                            {VIEW_PERIODS.map(p => (
                                <button
                                    key={p.key}
                                    type="button"
                                    onClick={() => onViewChange(p.key)}
                                    className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors ${
                                        view === p.key
                                            ? "bg-white dark:bg-slate-950 text-teal-700 dark:text-teal-300 shadow-sm"
                                            : "text-slate-500 dark:text-slate-400"
                                    }`}>
                                    {p.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Max Points */}
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                        <span>采样上限</span>
                        <select
                            value={settings.maxPoints}
                            onChange={e => onMaxPointsChange(Number(e.target.value))}
                            aria-label="采样点数上限"
                            className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-mono text-[11px] outline-none">
                            <option value={500}>500</option>
                            <option value={1000}>1000</option>
                            <option value={2000}>2000</option>
                            <option value={0}>全部</option>
                        </select>
                    </div>
                </div>
            </div>
        </div>
    );
}
