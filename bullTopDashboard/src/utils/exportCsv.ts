import type { MarketDataPoint } from "@/types/market";

function escapeCsvCell(value: string | number | boolean | null | undefined): string {
    if (value === null || value === undefined) return "";
    const str = String(value);
    if (str.includes(",") || str.includes('"') || str.includes("\n")) {
        return `"${str.replaceAll('"', '""')}"`;
    }
    return str;
}

export function buildCsvContent(data: MarketDataPoint[]): string {
    const headers = [
        "日期",
        "逃顶指数",
        "风险等级",
        "逃顶信号",
        "上证指数收盘价",
        "沪深300收盘价",
        "沪深300市盈率(TTM)",
        "沪深300中位数PE",
        "10年国债收益率(%)",
        "股债性价比ERP(%)",
        "全市场成交额(元)",
        "中证全指换手率(%)",
        "沪深300换手率(%)",
        "融资余额(亿元)",
        "融资买入占比(%)",
        "抖音热度",
        "大周期水位(Macro)",
        "短期拥挤(Micro)",
        "方向门控",
        "拥挤度Z",
        "成交/换手拥挤Z",
        "换手率热度Z",
        "振幅热度Z",
        "融资热度Z",
        "搜索热度Z",
        "价格加速度Z",
        "均线偏离Z",
        "上涨比例Z",
        "PE估值Z",
        "ERP风险Z",
        "大周期换手Z",
    ];

    const rows = data.map(row =>
        [
            row.dateStr,
            row.escape_index_0_100,
            row.escape_level,
            row.escape_signal ? 1 : 0,
            row.shanghai_close,
            row.hs300_close,
            row.hs300_pe_ttm,
            row.hs300_pe_median,
            row.cn10y_yield,
            row.erp_pct,
            row.csi_turnover_amt,
            row.csi_turnover_rate,
            row.hs300_turnover_rate,
            row.margin_total,
            row.margin_buy_ratio,
            row.douyin_search,
            row.macro_score,
            row.micro_z,
            row.dir_gate,
            row.crowding_z,
            row.turnover_heat_z,
            row.turnover_rate_heat_z,
            row.amplitude_heat_z,
            row.margin_heat_z,
            row.search_heat_z,
            row.price_accel_z,
            row.ma_spread_z,
            row.up_ratio_z,
            row.pe_valuation_z,
            row.erp_risk_z,
            row.macro_turnover_z,
        ]
            .map(escapeCsvCell)
            .join(","),
    );

    return [headers.join(","), ...rows].join("\n");
}

export function downloadCsv(
    data: MarketDataPoint[],
    filename: string,
): boolean {
    if (!data || data.length === 0) return false;

    const csvContent = buildCsvContent(data);
    const blob = new Blob(["\uFEFF" + csvContent], {
        type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", filename);
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    // Revoke asynchronously to ensure download completes while avoiding memory leaks
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
}
