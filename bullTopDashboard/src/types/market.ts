export interface RawColumnarResponse {
    status: string;
    columns: string[];
    data: (string | number | null | undefined)[][];
    count?: number;
}

export interface MarketDataPoint {
    /** Canonical date string YYYY-MM-DD (timezone-safe) */
    dateStr: string;
    /** UTC midnight timestamp parsed directly from YYYY-MM-DD */
    timestamp: number;
    hs300_close: number | null;
    hs300_pe_ttm: number | null;
    hs300_pe_median: number | null;
    cn10y_yield: number | null;
    erp_pct: number | null;
    hs300_ret: number | null;
    hs300_turnover_log: number | null;
    hs300_amplitude: number | null;
    hs300_turnover_rate: number | null;
    csi_close: number | null;
    csi_ret: number | null;
    csi_turnover_log: number | null;
    csi_turnover_amt: number | null;
    csi_amplitude: number | null;
    csi_turnover_rate: number | null;
    shanghai_close: number | null;
    shanghai_ret: number | null;
    shanghai_amplitude: number | null;
    margin_total: number | null;
    margin_buy_ratio: number | null;
    douyin_search: number | null;
    // Sub-factor Z-scores
    turnover_heat_z: number | null;
    turnover_rate_heat_z: number | null;
    price_accel_z: number | null;
    amplitude_heat_z: number | null;
    margin_heat_z: number | null;
    search_heat_z: number | null;
    pe_valuation_z: number | null;
    erp_risk_z: number | null;
    macro_turnover_z: number | null;
    macro_score: number | null;
    micro_z: number | null;
    dir_gate: number | null;
    ma_spread: number | null;
    ma_spread_z: number | null;
    up_ratio: number | null;
    up_ratio_z: number | null;
    crowding_z: number | null;
    // Composite escape index
    escape_index_raw: number | null;
    escape_index_0_100: number | null;
    escape_signal: boolean;
    escape_level: string;
}

export type NumericMetricKey = Exclude<
    keyof MarketDataPoint,
    "dateStr" | "timestamp" | "escape_signal" | "escape_level"
>;

export type ViewPeriod = "day" | "week" | "month" | "year";

export type QuickRangeKey =
    | "30d"
    | "3m"
    | "6m"
    | "1y"
    | "3y"
    | "all"
    | "bull2007"
    | "bull2015"
    | "bull2021"
    | "bull2024";

export type OverlayMode = "dual-axis" | "normalized";

export type ThemeMode = "system" | "dark" | "light";

export interface DashboardSettings {
    maxPoints: number;
    dangerThreshold: number;
    warningThreshold: number;
    safeThreshold: number;
    showThresholds: boolean;
    showRiskZones: boolean;
    showDataZoom: boolean;
}

export interface OverlayOption {
    key: NumericMetricKey;
    label: string;
    shortLabel: string;
    color: string;
    unit: string;
    scale: "linear" | "log";
    minValue: number | null;
    maxValue: number | null;
    formatValue: (value: number) => string;
}

export interface FactorItemConfig {
    key: NumericMetricKey;
    label: string;
    weight: number;
    description: string;
}

export interface FactorDimensionConfig {
    id: string;
    name: string;
    weight: number;
    accentColor: string;
    factors: FactorItemConfig[];
}

export interface HistoricalPreset {
    key: Extract<QuickRangeKey, "bull2007" | "bull2015" | "bull2021" | "bull2024">;
    label: string;
    shortLabel: string;
    start: string;
    end: string | null;
    peakDate: string;
    peakLabel: string;
}

export interface RiskTier {
    id: "extreme" | "high" | "warning" | "normal" | "low" | "unknown";
    label: string;
    shortLabel: string;
    colorHex: string;
    textClass: string;
    bgClass: string;
    borderClass: string;
    badgeClass: string;
    summary: string;
    actions: string[];
}

export interface TrendAnalysis {
    days: number;
    change: number;
    changePercent: number;
    direction: "up" | "down" | "flat";
    label: string;
}

export interface StatisticsSummary {
    count: number;
    current: number;
    currentPercentile: number;
    min: number;
    max: number;
    avg: number;
    median: number;
    p10: number;
    p25: number;
    p75: number;
    p90: number;
}
