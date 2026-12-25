import type {
    MarketDataPoint,
    NumericMetricKey,
    RawColumnarResponse,
    StatisticsSummary,
    TrendAnalysis,
    ViewPeriod,
} from "@/types/market";

/** Parse YYYY-MM-DD (or YYYY/MM/DD) to UTC midnight timestamp without timezone shift */
export function parseDateToUtcTimestamp(dateStr: string): number {
    const match = dateStr.trim().match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    if (!match) return Number.NaN;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    return Date.UTC(year, month - 1, day);
}

/** Normalize YYYY/MM/DD or YYYY-M-D to canonical YYYY-MM-DD */
export function normalizeDateStr(raw: unknown): string {
    if (typeof raw !== "string") return "";
    const trimmed = raw.trim();
    const match = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    if (!match) return "";
    return `${match[1]}-${match[2].padStart(2, "0")}-${match[3].padStart(2, "0")}`;
}

export function safeNumber(value: unknown): number | null {
    if (value === null || value === undefined || value === "" || value === "NaN") {
        return null;
    }
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
}

export function parseColumnarData(json: RawColumnarResponse): MarketDataPoint[] {
    if (!json || !Array.isArray(json.columns) || !Array.isArray(json.data)) {
        throw new Error("数据格式错误：缺少 columns 或 data 字段");
    }

    // Strip UTF-8 BOM and whitespace from column headers
    const normalizedCols = json.columns.map(col =>
        col.replace(/^\uFEFF/, "").trim(),
    );
    const colIndex = new Map<string, number>();
    normalizedCols.forEach((col, i) => colIndex.set(col, i));

    const dateIdx = colIndex.get("日期") ?? colIndex.get("date") ?? -1;
    if (dateIdx === -1) {
        throw new Error("数据格式错误：缺少日期列");
    }

    const getVal = (row: unknown[], key: string): unknown => {
        const idx = colIndex.get(key);
        return idx === undefined ? undefined : row[idx];
    };

    const parsed: MarketDataPoint[] = [];

    for (const row of json.data) {
        const dateStr = normalizeDateStr(row[dateIdx]);
        if (!dateStr) continue;
        const timestamp = parseDateToUtcTimestamp(dateStr);
        if (Number.isNaN(timestamp)) continue;

        const signalRaw = getVal(row, "escape_signal");
        const escape_signal =
            signalRaw === 1 ||
            signalRaw === "1" ||
            signalRaw === true ||
            signalRaw === "true";

        const levelRaw = getVal(row, "escape_level");

        parsed.push({
            dateStr,
            timestamp,
            hs300_close: safeNumber(getVal(row, "hs300_close")),
            hs300_pe_ttm: safeNumber(getVal(row, "hs300_pe_ttm")),
            hs300_pe_median: safeNumber(getVal(row, "hs300_pe_median")),
            cn10y_yield: safeNumber(getVal(row, "cn10y_yield")),
            erp_pct: safeNumber(getVal(row, "erp_pct")),
            hs300_ret: safeNumber(getVal(row, "hs300_ret")),
            hs300_turnover_log: safeNumber(getVal(row, "hs300_turnover_log")),
            hs300_amplitude: safeNumber(getVal(row, "hs300_amplitude")),
            hs300_turnover_rate: safeNumber(getVal(row, "hs300_turnover_rate")),
            csi_close: safeNumber(getVal(row, "csi_close")),
            csi_ret: safeNumber(getVal(row, "csi_ret")),
            csi_turnover_log: safeNumber(getVal(row, "csi_turnover_log")),
            csi_turnover_amt: safeNumber(getVal(row, "csi_turnover_amt")),
            csi_amplitude: safeNumber(getVal(row, "csi_amplitude")),
            csi_turnover_rate: safeNumber(getVal(row, "csi_turnover_rate")),
            shanghai_close: safeNumber(getVal(row, "shanghai_close")),
            shanghai_ret: safeNumber(getVal(row, "shanghai_ret")),
            shanghai_amplitude: safeNumber(getVal(row, "shanghai_amplitude")),
            margin_total: safeNumber(getVal(row, "margin_total")),
            margin_buy_ratio: safeNumber(getVal(row, "margin_buy_ratio")),
            douyin_search: safeNumber(getVal(row, "douyin_search")),
            turnover_heat_z: safeNumber(getVal(row, "turnover_heat_z")),
            turnover_rate_heat_z: safeNumber(getVal(row, "turnover_rate_heat_z")),
            price_accel_z: safeNumber(getVal(row, "price_accel_z")),
            amplitude_heat_z: safeNumber(getVal(row, "amplitude_heat_z")),
            margin_heat_z: safeNumber(getVal(row, "margin_heat_z")),
            search_heat_z: safeNumber(getVal(row, "search_heat_z")),
            pe_valuation_z: safeNumber(getVal(row, "pe_valuation_z")),
            erp_risk_z: safeNumber(getVal(row, "erp_risk_z")),
            macro_turnover_z: safeNumber(getVal(row, "macro_turnover_z")),
            macro_score: safeNumber(getVal(row, "macro_score")),
            micro_z: safeNumber(getVal(row, "micro_z")),
            dir_gate: safeNumber(getVal(row, "dir_gate")),
            ma_spread: safeNumber(getVal(row, "ma_spread")),
            ma_spread_z: safeNumber(getVal(row, "ma_spread_z")),
            up_ratio: safeNumber(getVal(row, "up_ratio")),
            up_ratio_z: safeNumber(getVal(row, "up_ratio_z")),
            crowding_z: safeNumber(getVal(row, "crowding_z")),
            escape_index_raw: safeNumber(getVal(row, "escape_index_raw")),
            escape_index_0_100: safeNumber(getVal(row, "escape_index_0_100")),
            escape_signal,
            escape_level: typeof levelRaw === "string" ? levelRaw.trim() : "",
        });
    }

    return parsed.toSorted((a, b) => a.timestamp - b.timestamp);
}

/**
 * Largest-Triangle-Three-Buckets (LTTB) downsampling.
 * Preserves first/last points and sharp peaks/troughs crucial for bull-top analysis.
 */
export function downsampleLTTB(
    data: MarketDataPoint[],
    threshold: number,
): MarketDataPoint[] {
    const length = data.length;
    if (threshold <= 0 || threshold >= length || length <= 2) {
        return data;
    }

    const sampled: MarketDataPoint[] = [data[0]];
    const every = (length - 2) / (threshold - 2);
    let a = 0;

    for (let i = 0; i < threshold - 2; i++) {
        // Compute average point for next bucket
        const avgRangeStart = Math.floor((i + 1) * every) + 1;
        const avgRangeEnd = Math.min(
            Math.floor((i + 2) * every) + 1,
            length,
        );
        const avgRangeLen = Math.max(1, avgRangeEnd - avgRangeStart);

        let avgX = 0;
        let avgY = 0;
        let validYCount = 0;

        for (let j = avgRangeStart; j < avgRangeEnd; j++) {
            avgX += data[j].timestamp;
            const y = data[j].escape_index_0_100;
            if (y !== null) {
                avgY += y;
                validYCount++;
            }
        }
        avgX /= avgRangeLen;
        avgY = validYCount > 0 ? avgY / validYCount : 0;

        // Range for current bucket
        const rangeOffs = Math.floor(i * every) + 1;
        const rangeTo = Math.min(Math.floor((i + 1) * every) + 1, length - 1);

        const pointAX = data[a].timestamp;
        const pointAY = data[a].escape_index_0_100 ?? 0;

        let maxArea = -1;
        let nextA = rangeOffs;

        for (let j = rangeOffs; j < rangeTo; j++) {
            const pointY = data[j].escape_index_0_100 ?? 0;
            const area =
                Math.abs(
                    (pointAX - avgX) * (pointY - pointAY) -
                        (pointAX - data[j].timestamp) * (avgY - pointAY),
                ) * 0.5;
            if (area > maxArea) {
                maxArea = area;
                nextA = j;
            }
        }

        sampled.push(data[nextA]);
        a = nextA;
    }

    sampled.push(data[length - 1]);
    return sampled;
}

function getMondayKey(timestamp: number): string {
    const dt = new Date(timestamp);
    const day = (dt.getUTCDay() + 6) % 7; // Mon=0..Sun=6
    const monday = new Date(timestamp - day * 86_400_000);
    const y = monday.getUTCFullYear();
    const m = String(monday.getUTCMonth() + 1).padStart(2, "0");
    const d = String(monday.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
}

function averageOf(
    arr: MarketDataPoint[],
    key: NumericMetricKey,
    decimals = 4,
): number | null {
    let sum = 0;
    let count = 0;
    for (const item of arr) {
        const v = item[key];
        if (v !== null && Number.isFinite(v)) {
            sum += v;
            count++;
        }
    }
    if (count === 0) return null;
    const factor = 10 ** decimals;
    return Math.round((sum / count) * factor) / factor;
}

function lastValidOf(
    arr: MarketDataPoint[],
    key: NumericMetricKey,
): number | null {
    const found = arr.findLast(item => item[key] !== null);
    return found ? found[key] : null;
}

/**
 * Timezone-safe period aggregation preserving all market metrics & Z-score factors.
 */
export function aggregateByPeriod(
    data: MarketDataPoint[],
    period: ViewPeriod,
): MarketDataPoint[] {
    if (period === "day" || data.length === 0) return data;

    const groups = new Map<string, MarketDataPoint[]>();

    for (const d of data) {
        let key: string;
        if (period === "week") {
            key = getMondayKey(d.timestamp);
        } else if (period === "month") {
            key = d.dateStr.slice(0, 7);
        } else {
            key = d.dateStr.slice(0, 4);
        }
        const bucket = groups.get(key);
        if (bucket) {
            bucket.push(d);
        } else {
            groups.set(key, [d]);
        }
    }

    const result: MarketDataPoint[] = [];

    for (const arr of groups.values()) {
        const last = arr[arr.length - 1];
        result.push({
            ...last,
            // Averaged indicators (heat, turnover, amplitude, Z-scores, composite index)
            escape_index_raw: averageOf(arr, "escape_index_raw", 3),
            escape_index_0_100: averageOf(arr, "escape_index_0_100", 2),
            csi_turnover_amt: averageOf(arr, "csi_turnover_amt", 0),
            hs300_turnover_rate: averageOf(arr, "hs300_turnover_rate", 3),
            csi_turnover_rate: averageOf(arr, "csi_turnover_rate", 3),
            margin_buy_ratio: averageOf(arr, "margin_buy_ratio", 3),
            hs300_amplitude: averageOf(arr, "hs300_amplitude", 3),
            csi_amplitude: averageOf(arr, "csi_amplitude", 3),
            shanghai_amplitude: averageOf(arr, "shanghai_amplitude", 3),
            douyin_search: averageOf(arr, "douyin_search", 1),
            turnover_heat_z: averageOf(arr, "turnover_heat_z", 4),
            turnover_rate_heat_z: averageOf(arr, "turnover_rate_heat_z", 4),
            price_accel_z: averageOf(arr, "price_accel_z", 4),
            amplitude_heat_z: averageOf(arr, "amplitude_heat_z", 4),
            margin_heat_z: averageOf(arr, "margin_heat_z", 4),
            search_heat_z: averageOf(arr, "search_heat_z", 4),
            pe_valuation_z: averageOf(arr, "pe_valuation_z", 4),
            erp_risk_z: averageOf(arr, "erp_risk_z", 4),
            macro_turnover_z: averageOf(arr, "macro_turnover_z", 4),
            macro_score: averageOf(arr, "macro_score", 2),
            micro_z: averageOf(arr, "micro_z", 4),
            dir_gate: averageOf(arr, "dir_gate", 2),
            ma_spread_z: averageOf(arr, "ma_spread_z", 4),
            up_ratio_z: averageOf(arr, "up_ratio_z", 4),
            crowding_z: averageOf(arr, "crowding_z", 4),
            // Period-end snapshots (closes, PE, yields, margin)
            hs300_close: lastValidOf(arr, "hs300_close"),
            shanghai_close: lastValidOf(arr, "shanghai_close"),
            csi_close: lastValidOf(arr, "csi_close"),
            hs300_pe_ttm: lastValidOf(arr, "hs300_pe_ttm"),
            hs300_pe_median: lastValidOf(arr, "hs300_pe_median"),
            cn10y_yield: lastValidOf(arr, "cn10y_yield"),
            erp_pct: lastValidOf(arr, "erp_pct"),
            margin_total: lastValidOf(arr, "margin_total"),
            escape_signal: arr.some(item => item.escape_signal),
        });
    }

    return result.toSorted((a, b) => a.timestamp - b.timestamp);
}

export function findLatestValid(
    data: MarketDataPoint[] | null,
    key: NumericMetricKey,
): MarketDataPoint | null {
    if (!data || data.length === 0) return null;
    return data.findLast(d => d[key] !== null && d[key] !== undefined) ?? null;
}

export function findPrevValidValue(
    data: MarketDataPoint[],
    currentIndex: number,
    key: NumericMetricKey,
): number | null {
    for (let i = currentIndex - 1; i >= 0; i--) {
        const v = data[i][key];
        if (v !== null && v !== undefined && Number.isFinite(v)) {
            return v;
        }
    }
    return null;
}

export function calculateTrend(
    data: MarketDataPoint[] | null,
    days = 7,
): TrendAnalysis | null {
    if (!data || data.length < days) return null;
    const recent = data.slice(-days);
    const first = recent.find(d => d.escape_index_0_100 !== null)?.escape_index_0_100;
    const last = recent.findLast(d => d.escape_index_0_100 !== null)?.escape_index_0_100;
    if (first === undefined || first === null || last === undefined || last === null) {
        return null;
    }

    const change = last - first;
    const changePercent = first > 0 ? (change / first) * 100 : 0;
    const direction = change > 0.01 ? "up" : change < -0.01 ? "down" : "flat";
    const label = direction === "up" ? "升温" : direction === "down" ? "降温" : "持平";

    return { days, change, changePercent, direction, label };
}

export function calculateConsecutiveDays(
    data: MarketDataPoint[] | null,
    threshold: number,
    mode: "gte" | "lt" = "gte",
): number {
    if (!data || data.length === 0) return 0;
    let count = 0;
    for (let i = data.length - 1; i >= 0; i--) {
        const v = data[i].escape_index_0_100;
        if (v === null || v === undefined) break;
        const matches = mode === "gte" ? v >= threshold : v < threshold;
        if (matches) {
            count++;
        } else {
            break;
        }
    }
    return count;
}

export function computeStatistics(
    data: MarketDataPoint[] | null,
    currentValue: number | null,
): StatisticsSummary | null {
    if (!data || data.length === 0) return null;
    const values = data
        .map(d => d.escape_index_0_100)
        .filter((v): v is number => v !== null && Number.isFinite(v));

    if (values.length === 0) return null;

    const sorted = values.toSorted((a, b) => a - b);
    const n = sorted.length;
    const pick = (p: number) => sorted[Math.min(n - 1, Math.floor(n * p))];
    const avg = values.reduce((acc, v) => acc + v, 0) / n;
    const current = currentValue ?? values[values.length - 1];

    let belowOrEq = 0;
    for (const v of sorted) {
        if (v <= current) belowOrEq++;
    }
    const currentPercentile = (belowOrEq / n) * 100;

    return {
        count: n,
        current,
        currentPercentile,
        min: sorted[0],
        max: sorted[n - 1],
        avg,
        median: pick(0.5),
        p10: pick(0.1),
        p25: pick(0.25),
        p75: pick(0.75),
        p90: pick(0.9),
    };
}

/** Add/subtract days, months, or years from YYYY-MM-DD in UTC (timezone-safe) */
export function shiftDateStr(
    dateStr: string,
    delta: { days?: number; months?: number; years?: number },
): string {
    const ts = parseDateToUtcTimestamp(dateStr);
    if (Number.isNaN(ts)) return dateStr;
    const dt = new Date(ts);
    if (delta.years) dt.setUTCFullYear(dt.getUTCFullYear() + delta.years);
    if (delta.months) dt.setUTCMonth(dt.getUTCMonth() + delta.months);
    if (delta.days) dt.setUTCDate(dt.getUTCDate() + delta.days);
    const y = dt.getUTCFullYear();
    const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
    const d = String(dt.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
}

export function formatDateCN(dateStr: string | null | undefined): string {
    if (!dateStr) return "—";
    const match = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!match) return dateStr;
    return `${match[1]}年${match[2]}月${match[3]}日`;
}

export function normalizeSeriesValue(
    value: number,
    minVal: number,
    maxVal: number,
    scale: "linear" | "log",
): number {
    if (!Number.isFinite(value)) return 0;
    if (scale === "log") {
        const lo = Math.max(0.01, minVal);
        const hi = Math.max(lo * 1.01, maxVal);
        const clamped = Math.max(lo, value);
        const norm = (Math.log(clamped) - Math.log(lo)) / (Math.log(hi) - Math.log(lo));
        return Math.max(0, Math.min(100, norm * 100));
    }
    const span = maxVal - minVal;
    if (span <= 0) return 50;
    return Math.max(0, Math.min(100, ((value - minVal) / span) * 100));
}

export function formatCompactNumber(
    value: number | null | undefined,
    decimals = 1,
): string {
    if (value === null || value === undefined || !Number.isFinite(value)) {
        return "—";
    }
    if (Math.abs(value) >= 1_000_000) {
        return `${(value / 1_000_000).toFixed(decimals)}M`;
    }
    if (Math.abs(value) >= 1_000) {
        return `${(value / 1_000).toFixed(decimals)}K`;
    }
    return value.toLocaleString("zh-CN", { maximumFractionDigits: 2 });
}

export function formatPctChange(
    current: number | null,
    prev: number | null,
): { percent: number; direction: "up" | "down" | "flat" } | null {
    if (
        current === null ||
        prev === null ||
        !Number.isFinite(current) ||
        !Number.isFinite(prev) ||
        prev === 0
    ) {
        return null;
    }
    const percent = ((current - prev) / Math.abs(prev)) * 100;
    return {
        percent,
        direction: percent > 0.005 ? "up" : percent < -0.005 ? "down" : "flat",
    };
}
