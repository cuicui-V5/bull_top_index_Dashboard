import type { MarketDataPoint, RawColumnarResponse } from "@/types/market";
import { parseColumnarData } from "@/utils/dataTransform";

const API_BASE_URL = (
    import.meta.env.VITE_API_BASE_URL || "https://chuanjiabao.cuijunyu.win:3001"
).replace(/\/+$/, "");

const REMOTE_TIMEOUT_MS = 8000;

export async function loadLocalData(): Promise<MarketDataPoint[]> {
    const response = await fetch("/data/data.json", {
        cache: "no-cache",
    });
    if (!response.ok) {
        throw new Error(`本地数据加载失败 (HTTP ${response.status})`);
    }
    const json = (await response.json()) as RawColumnarResponse;
    return parseColumnarData(json);
}

export async function fetchRemoteData(
    signal?: AbortSignal,
): Promise<MarketDataPoint[]> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), REMOTE_TIMEOUT_MS);

    const onExternalAbort = () => controller.abort();
    signal?.addEventListener("abort", onExternalAbort);

    try {
        const response = await fetch(`${API_BASE_URL}/api/data`, {
            signal: controller.signal,
            headers: {
                Accept: "application/json",
            },
        });
        if (!response.ok) {
            throw new Error(`远程数据请求失败 (HTTP ${response.status})`);
        }
        const json = (await response.json()) as RawColumnarResponse;
        return parseColumnarData(json);
    } finally {
        clearTimeout(timeoutId);
        signal?.removeEventListener("abort", onExternalAbort);
    }
}

export function hasNewerData(
    current: MarketDataPoint[] | null,
    candidate: MarketDataPoint[],
): boolean {
    if (!candidate.length) return false;
    if (!current || !current.length) return true;
    const curLast = current[current.length - 1].dateStr;
    const nextLast = candidate[candidate.length - 1].dateStr;
    return nextLast > curLast || candidate.length !== current.length;
}
