import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import {
    DEFAULT_SETTINGS,
    HISTORICAL_PRESETS,
    MAX_OVERLAYS,
} from "@/config/indicators";
import {
    fetchRemoteData,
    hasNewerData,
    loadLocalData,
} from "@/services/dataService";
import type {
    DashboardSettings,
    MarketDataPoint,
    NumericMetricKey,
    OverlayMode,
    QuickRangeKey,
    ViewPeriod,
} from "@/types/market";
import {
    aggregateByPeriod,
    calculateTrend,
    downsampleLTTB,
    parseDateToUtcTimestamp,
    shiftDateStr,
} from "@/utils/dataTransform";

const SETTINGS_STORAGE_KEY = "bulltop_dashboard_settings_v2";
const OVERLAYS_STORAGE_KEY = "bulltop_dashboard_overlays_v2";

function loadStoredSettings(): DashboardSettings {
    try {
        const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
        if (!raw) return DEFAULT_SETTINGS;
        const parsed = JSON.parse(raw) as Partial<DashboardSettings>;
        return {
            maxPoints:
                typeof parsed.maxPoints === "number" && parsed.maxPoints >= 0
                    ? parsed.maxPoints
                    : DEFAULT_SETTINGS.maxPoints,
            dangerThreshold:
                typeof parsed.dangerThreshold === "number"
                    ? Math.min(100, Math.max(1, parsed.dangerThreshold))
                    : DEFAULT_SETTINGS.dangerThreshold,
            warningThreshold:
                typeof parsed.warningThreshold === "number"
                    ? Math.min(100, Math.max(1, parsed.warningThreshold))
                    : DEFAULT_SETTINGS.warningThreshold,
            safeThreshold:
                typeof parsed.safeThreshold === "number"
                    ? Math.min(100, Math.max(0, parsed.safeThreshold))
                    : DEFAULT_SETTINGS.safeThreshold,
            showThresholds:
                typeof parsed.showThresholds === "boolean"
                    ? parsed.showThresholds
                    : DEFAULT_SETTINGS.showThresholds,
            showRiskZones:
                typeof parsed.showRiskZones === "boolean"
                    ? parsed.showRiskZones
                    : DEFAULT_SETTINGS.showRiskZones,
            showDataZoom:
                typeof parsed.showDataZoom === "boolean"
                    ? parsed.showDataZoom
                    : DEFAULT_SETTINGS.showDataZoom,
        };
    } catch {
        return DEFAULT_SETTINGS;
    }
}

function loadStoredOverlays(): NumericMetricKey[] {
    try {
        const raw = localStorage.getItem(OVERLAYS_STORAGE_KEY);
        if (!raw) return ["shanghai_close"];
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
            return parsed.slice(0, MAX_OVERLAYS) as NumericMetricKey[];
        }
    } catch {
        // Ignore storage errors
    }
    return ["shanghai_close"];
}

export function useDashboardState() {
    const [rawData, setRawData] = useState<MarketDataPoint[] | null>(null);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [dataSource, setDataSource] = useState<"local" | "remote">("local");

    const [rangeStart, setRangeStart] = useState<string>("");
    const [rangeEnd, setRangeEnd] = useState<string>("");
    const [quickRange, setQuickRange] = useState<QuickRangeKey | null>("1y");
    const [view, setView] = useState<ViewPeriod>("day");
    const [overlayMode, setOverlayMode] = useState<OverlayMode>("dual-axis");
    const [settings, setSettings] = useState<DashboardSettings>(loadStoredSettings);
    const [selectedOverlays, setSelectedOverlays] =
        useState<NumericMetricKey[]>(loadStoredOverlays);

    const fetchInProgress = useRef(false);
    const initializedRange = useRef(false);

    // Sync settings & overlays to localStorage
    useEffect(() => {
        try {
            localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
        } catch {
            // Ignore quota errors
        }
    }, [settings]);

    useEffect(() => {
        try {
            localStorage.setItem(
                OVERLAYS_STORAGE_KEY,
                JSON.stringify(selectedOverlays),
            );
        } catch {
            // Ignore quota errors
        }
    }, [selectedOverlays]);

    const applyInitialRange = useCallback((dataset: MarketDataPoint[]) => {
        if (dataset.length === 0 || initializedRange.current) return;
        const latestDate = dataset[dataset.length - 1].dateStr;
        const startDate = shiftDateStr(latestDate, { years: -1 });
        setRangeStart(startDate);
        setRangeEnd(latestDate);
        setQuickRange("1y");
        initializedRange.current = true;
    }, []);

    const loadData = useCallback(
        async (isManualRefresh = false) => {
            if (fetchInProgress.current) return;
            fetchInProgress.current = true;

            if (isManualRefresh) {
                setRefreshing(true);
            } else {
                setLoading(true);
            }
            setError(null);

            let localDataset: MarketDataPoint[] | null = null;

            try {
                // 1. Load local compact JSON immediately for fast first paint
                if (!isManualRefresh) {
                    try {
                        localDataset = await loadLocalData();
                        setRawData(localDataset);
                        setDataSource("local");
                        applyInitialRange(localDataset);
                        setLoading(false);
                    } catch (localErr) {
                        console.warn("本地数据加载失败，等待远程接口:", localErr);
                    }
                }

                // 2. Check remote API in background; only update if newer data exists
                try {
                    const remoteDataset = await fetchRemoteData();
                    const baseline = localDataset ?? rawData;

                    if (hasNewerData(baseline, remoteDataset)) {
                        const prevLatest = baseline?.[baseline.length - 1]?.dateStr;
                        const nextLatest = remoteDataset[remoteDataset.length - 1].dateStr;

                        setRawData(remoteDataset);
                        setDataSource("remote");

                        if (!initializedRange.current) {
                            applyInitialRange(remoteDataset);
                        } else if (prevLatest) {
                            // Extend rangeEnd only if user was already tracking the latest date
                            setRangeEnd(cur => (cur === prevLatest ? nextLatest : cur));
                        }

                        toast.success(`已同步最新数据至 ${nextLatest}`);
                    } else if (isManualRefresh) {
                        toast.success("当前已是最新数据");
                    }
                } catch (remoteErr) {
                    console.warn("远程接口暂不可用，继续使用本地缓存:", remoteErr);
                    if (!localDataset && !rawData) {
                        throw remoteErr;
                    }
                    if (isManualRefresh) {
                        toast("远程接口暂不可用，当前显示本地数据", { icon: "ℹ️" });
                    }
                }
            } catch (err) {
                const msg =
                    err instanceof Error ? err.message : "数据加载失败，请稍后重试";
                setError(msg);
                toast.error(msg);
            } finally {
                setLoading(false);
                setRefreshing(false);
                fetchInProgress.current = false;
            }
        },
        [applyInitialRange, rawData],
    );

    useEffect(() => {
        void loadData(false);
        // Run once on mount
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Filter dataset by selected date range (timezone-safe UTC timestamps)
    const filtered = useMemo(() => {
        if (!rawData || rawData.length === 0) return null;
        const startTs = rangeStart
            ? parseDateToUtcTimestamp(rangeStart)
            : rawData[0].timestamp;
        const endTs = rangeEnd
            ? parseDateToUtcTimestamp(rangeEnd)
            : rawData[rawData.length - 1].timestamp;
        return rawData.filter(d => d.timestamp >= startTs && d.timestamp <= endTs);
    }, [rawData, rangeStart, rangeEnd]);

    // Aggregate & LTTB-downsample for ECharts Canvas rendering
    const chartData = useMemo(() => {
        if (!filtered || filtered.length === 0) return null;
        const aggregated = aggregateByPeriod(filtered, view);
        if (settings.maxPoints === 0 || aggregated.length <= settings.maxPoints) {
            return aggregated;
        }
        return downsampleLTTB(aggregated, settings.maxPoints);
    }, [filtered, view, settings.maxPoints]);

    const latestSummary = useMemo(() => {
        if (!rawData || rawData.length === 0) return null;
        return rawData[rawData.length - 1];
    }, [rawData]);

    const prevSummary = useMemo(() => {
        if (!rawData || rawData.length < 2) return null;
        return rawData[rawData.length - 2];
    }, [rawData]);

    const trendAnalysis = useMemo(() => calculateTrend(rawData, 7), [rawData]);

    const activePreset = useMemo(() => {
        return HISTORICAL_PRESETS.find(p => p.key === quickRange) ?? null;
    }, [quickRange]);

    const applyQuickRange = useCallback(
        (key: QuickRangeKey) => {
            if (!rawData || rawData.length === 0) return;
            const latest = rawData[rawData.length - 1].dateStr;
            const earliest = rawData[0].dateStr;

            const preset = HISTORICAL_PRESETS.find(p => p.key === key);
            if (preset) {
                setRangeStart(preset.start < earliest ? earliest : preset.start);
                setRangeEnd(preset.end && preset.end < latest ? preset.end : latest);
                setQuickRange(key);
                setView("day");
                return;
            }

            if (key === "all") {
                setRangeStart(earliest);
                setRangeEnd(latest);
            } else if (key === "30d") {
                setRangeStart(shiftDateStr(latest, { days: -30 }));
                setRangeEnd(latest);
            } else if (key === "3m") {
                setRangeStart(shiftDateStr(latest, { months: -3 }));
                setRangeEnd(latest);
            } else if (key === "6m") {
                setRangeStart(shiftDateStr(latest, { months: -6 }));
                setRangeEnd(latest);
            } else if (key === "1y") {
                setRangeStart(shiftDateStr(latest, { years: -1 }));
                setRangeEnd(latest);
            } else if (key === "3y") {
                setRangeStart(shiftDateStr(latest, { years: -3 }));
                setRangeEnd(latest);
            }
            setQuickRange(key);
        },
        [rawData],
    );

    const handleCustomRangeStart = useCallback((value: string) => {
        setRangeStart(value);
        setQuickRange(null);
    }, []);

    const handleCustomRangeEnd = useCallback((value: string) => {
        setRangeEnd(value);
        setQuickRange(null);
    }, []);

    const handleOverlayChange = useCallback((next: NumericMetricKey[]) => {
        if (next.length > MAX_OVERLAYS) {
            toast.error(`最多同时叠加 ${MAX_OVERLAYS} 个指标`);
            return;
        }
        setSelectedOverlays(next);
    }, []);

    const removeOverlay = useCallback((key: NumericMetricKey) => {
        setSelectedOverlays(prev => prev.filter(k => k !== key));
    }, []);

    const updateSettings = useCallback((next: DashboardSettings) => {
        setSettings(next);
        toast.success("设置已保存");
    }, []);

    const resetSettings = useCallback(() => {
        setSettings(DEFAULT_SETTINGS);
        toast.success("已恢复默认设置");
    }, []);

    const setMaxPoints = useCallback((maxPoints: number) => {
        setSettings(prev => ({ ...prev, maxPoints }));
    }, []);

    const toggleThresholds = useCallback(() => {
        setSettings(prev => ({ ...prev, showThresholds: !prev.showThresholds }));
    }, []);

    return {
        rawData,
        filtered,
        chartData,
        latestSummary,
        prevSummary,
        trendAnalysis,
        activePreset,
        loading,
        refreshing,
        error,
        dataSource,
        rangeStart,
        rangeEnd,
        quickRange,
        view,
        overlayMode,
        settings,
        selectedOverlays,
        setView,
        setOverlayMode,
        applyQuickRange,
        handleCustomRangeStart,
        handleCustomRangeEnd,
        handleOverlayChange,
        removeOverlay,
        updateSettings,
        resetSettings,
        setMaxPoints,
        toggleThresholds,
        refresh: () => void loadData(true),
    };
}
