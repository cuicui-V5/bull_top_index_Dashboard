import type {
    DashboardSettings,
    FactorDimensionConfig,
    HistoricalPreset,
    OverlayOption,
    RiskTier,
} from "@/types/market";

export const DEFAULT_SETTINGS: DashboardSettings = {
    maxPoints: 1000,
    dangerThreshold: 85,
    warningThreshold: 75,
    safeThreshold: 60,
    showThresholds: true,
    showRiskZones: true,
    showDataZoom: true,
};

export const MAX_OVERLAYS = 3;

export const OVERLAY_OPTIONS: OverlayOption[] = [
    {
        key: "shanghai_close",
        label: "上证指数",
        shortLabel: "上证",
        color: "#f43f5e",
        unit: "点",
        scale: "linear",
        minValue: null,
        maxValue: null,
        formatValue: v => `${v.toFixed(2)} 点`,
    },
    {
        key: "hs300_close",
        label: "沪深300",
        shortLabel: "HS300",
        color: "#3b82f6",
        unit: "点",
        scale: "linear",
        minValue: null,
        maxValue: null,
        formatValue: v => `${v.toFixed(2)} 点`,
    },
    {
        key: "csi_turnover_amt",
        label: "全市场成交额",
        shortLabel: "成交额",
        color: "#f97316",
        unit: "万亿",
        scale: "linear",
        minValue: 0,
        maxValue: null,
        formatValue: v => `${(v / 1e12).toFixed(2)} 万亿`,
    },
    {
        key: "margin_total",
        label: "融资余额",
        shortLabel: "融资",
        color: "#10b981",
        unit: "万亿",
        scale: "linear",
        minValue: null,
        maxValue: null,
        formatValue: v =>
            v >= 10000
                ? `${(v / 10000).toFixed(2)} 万亿`
                : `${v.toFixed(0)} 亿`,
    },
    {
        key: "hs300_pe_ttm",
        label: "沪深300市盈率",
        shortLabel: "PE-TTM",
        color: "#a855f7",
        unit: "倍",
        scale: "linear",
        minValue: null,
        maxValue: null,
        formatValue: v => `${v.toFixed(2)} 倍`,
    },
    {
        key: "hs300_turnover_rate",
        label: "换手率",
        shortLabel: "换手率",
        color: "#eab308",
        unit: "%",
        scale: "log",
        minValue: 0.1,
        maxValue: null,
        formatValue: v => `${v.toFixed(2)}%`,
    },
    {
        key: "douyin_search",
        label: "抖音热度",
        shortLabel: "抖音热度",
        color: "#8b5cf6",
        unit: "",
        scale: "linear",
        minValue: 0,
        maxValue: null,
        formatValue: v =>
            v >= 1_000_000
                ? `${(v / 1_000_000).toFixed(2)}M`
                : v >= 1_000
                  ? `${(v / 1_000).toFixed(1)}K`
                  : v.toFixed(0),
    },
    {
        key: "crowding_z",
        label: "拥挤度 Z",
        shortLabel: "拥挤度",
        color: "#ef4444",
        unit: "σ",
        scale: "linear",
        minValue: -3,
        maxValue: 3,
        formatValue: v => `${v >= 0 ? "+" : ""}${v.toFixed(2)}σ`,
    },
    {
        key: "macro_score",
        label: "大周期水位",
        shortLabel: "大周期水位",
        color: "#0ea5e9",
        unit: "",
        scale: "linear",
        minValue: 0,
        maxValue: 100,
        formatValue: v => `${v.toFixed(1)} 分`,
    },
    {
        key: "erp_pct",
        label: "股债性价比 ERP",
        shortLabel: "ERP",
        color: "#14b8a6",
        unit: "%",
        scale: "linear",
        minValue: null,
        maxValue: null,
        formatValue: v => `${v.toFixed(2)}%`,
    },
    {
        key: "hs300_amplitude",
        label: "日内振幅",
        shortLabel: "振幅",
        color: "#06b6d4",
        unit: "%",
        scale: "linear",
        minValue: 0,
        maxValue: null,
        formatValue: v => `${v.toFixed(2)}%`,
    },
];

export const OVERLAY_OPTION_MAP: Record<string, OverlayOption> = Object.fromEntries(
    OVERLAY_OPTIONS.map(o => [o.key, o]),
);

export const FACTOR_DIMENSIONS: FactorDimensionConfig[] = [
    {
        id: "macro",
        name: "慢变量层 · 大周期水位",
        weight: 60,
        accentColor: "#a855f7",
        factors: [
            {
                key: "pe_valuation_z",
                label: "PE 估值分位",
                weight: 21,
                description: "沪深300滚动PE与中位数PE的5年滚动分位（慢层权重 35%）",
            },
            {
                key: "erp_risk_z",
                label: "股债性价比风险",
                weight: 15,
                description: "ERP = 100/PE − 10年期国债收益率，反向5年分位（慢层权重 25%）",
            },
            {
                key: "margin_heat_z",
                label: "融资杠杆热度 (T+1)",
                weight: 12,
                description: "仅取多头融资：买入额占比20日中位与余额5年分位均值（慢层权重 20%）",
            },
            {
                key: "macro_turnover_z",
                label: "大周期换手水位",
                weight: 12,
                description: "中证全指60日中位换手率5年滚动分位（慢层权重 20%）",
            },
        ],
    },
    {
        id: "micro",
        name: "快变量层 · 短期交易拥挤",
        weight: 40,
        accentColor: "#f43f5e",
        factors: [
            {
                key: "ma_spread_z",
                label: "双指数均线乖离",
                weight: 12,
                description: "沪深300与中证全指MA200乖离均值，500日稳健Z防钝化（快层权重 30%）",
            },
            {
                key: "turnover_heat_z",
                label: "换手拥挤度 (门控)",
                weight: 10,
                description: "合并去共线的全市场换手率60日稳健Z，经趋势方向门控（快层权重 25%）",
            },
            {
                key: "amplitude_heat_z",
                label: "振幅热度 (门控)",
                weight: 6,
                description: "双指数日内振幅均值60日稳健Z，经趋势方向门控（快层权重 15%）",
            },
            {
                key: "price_accel_z",
                label: "价格加速度 (二阶导)",
                weight: 6,
                description: "近10日涨幅减前10日涨幅，60日稳健Z（快层权重 15%）",
            },
            {
                key: "search_heat_z",
                label: "抖音搜索热度 (T+1门控)",
                weight: 6,
                description: "「a 股」综合指数T+1滞后60日稳健Z，经趋势方向门控（快层权重 15%）",
            },
        ],
    },
];

export const HISTORICAL_PRESETS: HistoricalPreset[] = [
    {
        key: "bull2007",
        label: "2007 超级牛市",
        shortLabel: "2007顶",
        start: "2006-06-01",
        end: "2008-06-30",
        peakDate: "2007-10-16",
        peakLabel: "6124点",
    },
    {
        key: "bull2015",
        label: "2015 杠杆牛市",
        shortLabel: "2015顶",
        start: "2014-07-01",
        end: "2016-03-31",
        peakDate: "2015-06-12",
        peakLabel: "5178点",
    },
    {
        key: "bull2021",
        label: "2021 核心资产顶",
        shortLabel: "2021顶",
        start: "2020-03-01",
        end: "2021-12-31",
        peakDate: "2021-02-18",
        peakLabel: "3731点",
    },
    {
        key: "bull2024",
        label: "2024 924行情",
        shortLabel: "2024 924",
        start: "2024-06-01",
        end: null,
        peakDate: "2024-10-08",
        peakLabel: "天量急涨",
    },
];

/** Single source of truth for risk classification across all components */
export function getRiskTier(
    value: number | null | undefined,
    settings: Pick<
        DashboardSettings,
        "dangerThreshold" | "warningThreshold" | "safeThreshold"
    > = DEFAULT_SETTINGS,
): RiskTier {
    if (value === null || value === undefined || !Number.isFinite(value)) {
        return {
            id: "unknown",
            label: "暂无数据",
            shortLabel: "未知",
            colorHex: "#64748b",
            textClass: "text-slate-500 dark:text-slate-400",
            bgClass: "bg-slate-100 dark:bg-slate-800/70",
            borderClass: "border-slate-200 dark:border-slate-700",
            badgeClass:
                "bg-slate-100 text-slate-600 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700",
            summary: "当前暂无有效指数数据，请稍后刷新重试。",
            actions: ["检查网络连接或本地数据文件"],
        };
    }

    if (value >= settings.dangerThreshold) {
        return {
            id: "extreme",
            label: "极度警戒",
            shortLabel: "极度警戒",
            colorHex: "#f43f5e",
            textClass: "text-rose-600 dark:text-rose-400",
            bgClass: "bg-rose-50 dark:bg-rose-950/40",
            borderClass: "border-rose-200 dark:border-rose-900/70",
            badgeClass:
                "bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:ring-rose-500/30",
            summary: "多维度指标共振过热，市场处于历史上极少见的高风险顶部区间。",
            actions: [
                "优先控制回撤，分批减仓或锁定利润",
                "严防高杠杆与情绪化追涨",
                "密切观察成交额与换手率高位见顶背离",
            ],
        };
    }

    if (value >= settings.warningThreshold) {
        return {
            id: "high",
            label: "强警戒",
            shortLabel: "强警戒",
            colorHex: "#f97316",
            textClass: "text-orange-600 dark:text-orange-400",
            bgClass: "bg-orange-50 dark:bg-orange-950/40",
            borderClass: "border-orange-200 dark:border-orange-900/70",
            badgeClass:
                "bg-orange-50 text-orange-700 ring-orange-200 dark:bg-orange-500/15 dark:text-orange-300 dark:ring-orange-500/30",
            summary: "市场明显升温，部分子因子已进入拥挤状态，需提高风控级别。",
            actions: [
                "适度兑现浮盈，避免大幅加仓",
                "重点关注连续处于警戒线上方的天数",
                "结合右轴指数点位与估值综合研判",
            ],
        };
    }

    if (value >= settings.safeThreshold) {
        return {
            id: "warning",
            label: "警惕",
            shortLabel: "警惕",
            colorHex: "#eab308",
            textClass: "text-amber-600 dark:text-amber-400",
            bgClass: "bg-amber-50 dark:bg-amber-950/40",
            borderClass: "border-amber-200 dark:border-amber-900/70",
            badgeClass:
                "bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/30",
            summary: "市场热度处于中高位，情绪开始活跃，但尚未全面过热。",
            actions: [
                "维持中性偏谨慎仓位，做好止盈预案",
                "关注主线拥挤度与杠杆资金增速",
                "避免盲目追逐短期高波动题材",
            ],
        };
    }

    if (value >= 35) {
        return {
            id: "normal",
            label: "相对安全",
            shortLabel: "安全",
            colorHex: "#14b8a6",
            textClass: "text-teal-600 dark:text-teal-400",
            bgClass: "bg-teal-50 dark:bg-teal-950/40",
            borderClass: "border-teal-200 dark:border-teal-900/70",
            badgeClass:
                "bg-teal-50 text-teal-700 ring-teal-200 dark:bg-teal-500/15 dark:text-teal-300 dark:ring-teal-500/30",
            summary: "市场情绪与交易热度处于正常区间，系统性过热风险较低。",
            actions: [
                "可按既定策略持有并均衡配置",
                "持续跟踪 7 日趋势斜率变化",
                "关注低估值与盈利改善方向",
            ],
        };
    }

    return {
        id: "low",
        label: "极低风险",
        shortLabel: "低估",
        colorHex: "#10b981",
        textClass: "text-emerald-600 dark:text-emerald-400",
        bgClass: "bg-emerald-50 dark:bg-emerald-950/40",
        borderClass: "border-emerald-200 dark:border-emerald-900/70",
        badgeClass:
            "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/30",
        summary: "市场情绪冰冷、成交萎缩，历史上往往孕育中长期配置机会。",
        actions: [
            "保持耐心，可考虑分批逆向布局",
            "关注流动性与基本面拐点信号",
            "避免在情绪低点恐慌性割肉",
        ],
    };
}
