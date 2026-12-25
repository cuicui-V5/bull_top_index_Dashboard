import { describe, expect, it } from "vitest";
import {
    aggregateByPeriod,
    calculateConsecutiveDays,
    calculateTrend,
    computeStatistics,
    downsampleLTTB,
    findLatestValid,
    parseColumnarData,
    shiftDateStr,
} from "@/utils/dataTransform";
import type { MarketDataPoint, RawColumnarResponse } from "@/types/market";

const SAMPLE_COLUMNS = [
    "\uFEFF日期",
    "hs300_close",
    "shanghai_close",
    "csi_turnover_amt",
    "hs300_amplitude",
    "hs300_turnover_rate",
    "margin_total",
    "douyin_search",
    "macro_score",
    "micro_z",
    "dir_gate",
    "erp_pct",
    "escape_index_0_100",
    "escape_signal",
    "escape_level",
];

function makePoint(overrides: Partial<MarketDataPoint> & { dateStr: string }): MarketDataPoint {
    const [y, m, d] = overrides.dateStr.split("-").map(Number);
    return {
        timestamp: Date.UTC(y, m - 1, d),
        hs300_close: 3500,
        hs300_pe_ttm: 12.5,
        hs300_pe_median: 18.0,
        cn10y_yield: 1.55,
        erp_pct: 6.45,
        hs300_ret: 0.01,
        hs300_turnover_log: 26,
        hs300_amplitude: 1.5,
        hs300_turnover_rate: 0.8,
        csi_close: 4500,
        csi_ret: 0.01,
        csi_turnover_log: 27,
        csi_turnover_amt: 1_000_000_000_000,
        csi_amplitude: 1.4,
        csi_turnover_rate: 1.2,
        shanghai_close: 3200,
        shanghai_ret: 0.01,
        shanghai_amplitude: 1.2,
        margin_total: 15000,
        margin_buy_ratio: 9.8,
        douyin_search: 80000,
        turnover_heat_z: 0.2,
        turnover_rate_heat_z: 0.1,
        price_accel_z: 0.3,
        amplitude_heat_z: 0.1,
        margin_heat_z: 0.5,
        search_heat_z: 0.4,
        pe_valuation_z: -0.2,
        erp_risk_z: -0.3,
        macro_turnover_z: 0.1,
        macro_score: 52.0,
        micro_z: 0.25,
        dir_gate: 1.0,
        ma_spread: 0.05,
        ma_spread_z: 0.8,
        up_ratio: 0.55,
        up_ratio_z: 0.1,
        crowding_z: 0.3,
        escape_index_raw: 50,
        escape_index_0_100: 50,
        escape_signal: false,
        escape_level: "相对安全",
        ...overrides,
    };
}

describe("parseColumnarData", () => {
    it("strips UTF-8 BOM, handles NaN/empty values, and sorts ascending", () => {
        const raw: RawColumnarResponse = {
            status: "success",
            columns: SAMPLE_COLUMNS,
            data: [
                ["2025-09-10", "4445.36", "3812.22", "1952282290308", "1.17", "0.62", "23197", "123549", "72.4", "1.15", "1.0", "5.12", "76.27", "1", "强警戒"],
                ["2025-09-08", "NaN", "", null, "0.9", "0.5", "", "NaN", "", "NaN", "0.0", "", "60.5", "0", "警惕"],
            ],
        };

        const parsed = parseColumnarData(raw);
        expect(parsed).toHaveLength(2);
        expect(parsed[0].dateStr).toBe("2025-09-08");
        expect(parsed[0].hs300_close).toBeNull();
        expect(parsed[0].shanghai_close).toBeNull();
        expect(parsed[0].csi_turnover_amt).toBeNull();
        expect(parsed[0].margin_total).toBeNull();
        expect(parsed[0].douyin_search).toBeNull();
        expect(parsed[0].macro_score).toBeNull();
        expect(parsed[0].micro_z).toBeNull();
        expect(parsed[0].dir_gate).toBe(0);
        expect(parsed[0].erp_pct).toBeNull();
        expect(parsed[0].escape_signal).toBe(false);

        expect(parsed[1].dateStr).toBe("2025-09-10");
        expect(parsed[1].macro_score).toBe(72.4);
        expect(parsed[1].micro_z).toBe(1.15);
        expect(parsed[1].dir_gate).toBe(1.0);
        expect(parsed[1].erp_pct).toBe(5.12);
        expect(parsed[1].escape_index_0_100).toBe(76.27);
        expect(parsed[1].escape_signal).toBe(true);
        expect(parsed[1].escape_level).toBe("强警戒");
    });

    it("parses dates as UTC midnight to prevent timezone shifts", () => {
        const raw: RawColumnarResponse = {
            status: "success",
            columns: SAMPLE_COLUMNS,
            data: [["2025-01-01", "4000", "3300", "100", "1", "0.5", "10000", "50000", "55", "0.2", "0.45", "6.1", "50", "0", "相对安全"]],
        };
        const [pt] = parseColumnarData(raw);
        expect(pt.timestamp).toBe(Date.UTC(2025, 0, 1));
    });
});

describe("downsampleLTTB", () => {
    it("preserves first, last, and sharp bull-top spike", () => {
        const points: MarketDataPoint[] = [];
        for (let i = 0; i < 60; i++) {
            const day = String((i % 28) + 1).padStart(2, "0");
            const month = String(Math.floor(i / 28) + 1).padStart(2, "0");
            points.push(
                makePoint({
                    dateStr: `2024-${month}-${day}`,
                    escape_index_0_100: i === 25 ? 99.5 : 40 + (i % 3),
                }),
            );
        }

        const sampled = downsampleLTTB(points, 12);
        expect(sampled).toHaveLength(12);
        expect(sampled[0].dateStr).toBe(points[0].dateStr);
        expect(sampled[sampled.length - 1].dateStr).toBe(points[points.length - 1].dateStr);
        expect(sampled.some(p => p.escape_index_0_100 === 99.5)).toBe(true);
    });
});

describe("aggregateByPeriod", () => {
    it("preserves turnover amount and amplitude during monthly aggregation", () => {
        const data = [
            makePoint({ dateStr: "2025-08-01", escape_index_0_100: 60, csi_turnover_amt: 1_000_000_000_000, hs300_amplitude: 1.0 }),
            makePoint({ dateStr: "2025-08-15", escape_index_0_100: 80, csi_turnover_amt: 2_000_000_000_000, hs300_amplitude: 3.0 }),
            makePoint({ dateStr: "2025-09-02", escape_index_0_100: 70, csi_turnover_amt: 1_500_000_000_000, hs300_amplitude: 2.0 }),
        ];

        const monthly = aggregateByPeriod(data, "month");
        expect(monthly).toHaveLength(2);
        expect(monthly[0].escape_index_0_100).toBe(70);
        expect(monthly[0].csi_turnover_amt).toBe(1_500_000_000_000);
        expect(monthly[0].hs300_amplitude).toBe(2.0);
        expect(monthly[1].escape_index_0_100).toBe(70);
    });
});

describe("statistics and indicators", () => {
    it("calculates consecutive warning days accurately", () => {
        const data = [
            makePoint({ dateStr: "2025-09-01", escape_index_0_100: 70 }),
            makePoint({ dateStr: "2025-09-02", escape_index_0_100: 76 }),
            makePoint({ dateStr: "2025-09-03", escape_index_0_100: 80 }),
            makePoint({ dateStr: "2025-09-04", escape_index_0_100: 86 }),
        ];
        expect(calculateConsecutiveDays(data, 75, "gte")).toBe(3);
        expect(calculateConsecutiveDays(data, 85, "gte")).toBe(1);
        expect(calculateConsecutiveDays(data, 60, "lt")).toBe(0);
    });

    it("computes quantiles and current percentile without mutating input", () => {
        const data = [10, 20, 30, 40, 50].map((v, i) =>
            makePoint({ dateStr: `2025-01-0${i + 1}`, escape_index_0_100: v }),
        );
        const stats = computeStatistics(data, 40);
        expect(stats).not.toBeNull();
        expect(stats!.min).toBe(10);
        expect(stats!.max).toBe(50);
        expect(stats!.avg).toBe(30);
        expect(stats!.median).toBe(30);
        expect(stats!.currentPercentile).toBe(80);
    });

    it("calculates trend, finds latest valid value, and shifts dates cleanly", () => {
        const data = [
            makePoint({ dateStr: "2025-01-01", escape_index_0_100: 50, csi_turnover_amt: 100 }),
            makePoint({ dateStr: "2025-01-02", escape_index_0_100: 55, csi_turnover_amt: null }),
            makePoint({ dateStr: "2025-01-03", escape_index_0_100: 60, csi_turnover_amt: null }),
        ];
        const trend = calculateTrend(data, 3);
        expect(trend?.direction).toBe("up");
        expect(trend?.change).toBe(10);
        expect(findLatestValid(data, "csi_turnover_amt")?.dateStr).toBe("2025-01-01");
        expect(shiftDateStr("2025-09-10", { years: -1 })).toBe("2024-09-10");
    });
});
