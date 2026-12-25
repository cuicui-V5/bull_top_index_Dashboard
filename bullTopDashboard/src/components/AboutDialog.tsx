import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { FACTOR_DIMENSIONS } from "@/config/indicators";
import type { DashboardSettings } from "@/types/market";

interface AboutDialogProps {
    isOpen: boolean;
    onClose: () => void;
    settings: DashboardSettings;
}

export default function AboutDialog({
    isOpen,
    onClose,
    settings,
}: AboutDialogProps) {
    const dialogRef = useRef<HTMLDialogElement>(null);

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return;

        if (isOpen && !dialog.open) {
            dialog.showModal();
        } else if (!isOpen && dialog.open) {
            dialog.close();
        }
    }, [isOpen]);

    // Sync React state when closed via Esc, back gesture, or light dismiss
    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return;

        const handleClose = () => {
            dialog.returnValue = "";
            onClose();
        };

        dialog.addEventListener("close", handleClose);

        // Pointer-outside fallback for browsers without closedby="any" (Safari)
        if (!("closedBy" in HTMLDialogElement.prototype)) {
            const isOutside = (e: PointerEvent) => {
                const r = dialog.getBoundingClientRect();
                return (
                    e.clientX < r.left ||
                    e.clientX > r.right ||
                    e.clientY < r.top ||
                    e.clientY > r.bottom
                );
            };
            let pressedOutside = false;
            const onDown = (e: PointerEvent) => {
                pressedOutside = isOutside(e);
            };
            const onUp = (e: PointerEvent) => {
                if (pressedOutside && isOutside(e) && dialog.open) {
                    dialog.close();
                }
            };
            dialog.addEventListener("pointerdown", onDown);
            dialog.addEventListener("pointerup", onUp);
            return () => {
                dialog.removeEventListener("close", handleClose);
                dialog.removeEventListener("pointerdown", onDown);
                dialog.removeEventListener("pointerup", onUp);
            };
        }

        return () => dialog.removeEventListener("close", handleClose);
    }, [onClose]);

    return (
        <dialog
            ref={dialogRef}
            aria-labelledby="about-dialog-title"
            {...({ closedby: "any" } as Record<string, string>)}
            className="w-[min(92vw,720px)] max-h-[86vh] rounded-2xl p-0 bg-white dark:bg-[#0e1525] text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/80 shadow-2xl overflow-hidden m-auto">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
                <h1
                    id="about-dialog-title"
                    className="text-lg font-bold tracking-tight">
                    关于 A股牛市逃顶指数终端
                </h1>
                <form method="dialog">
                    <button
                        type="submit"
                        autoFocus
                        className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                        aria-label="关闭关于对话框">
                        <X className="w-5 h-5" />
                    </button>
                </form>
            </div>

            <div className="p-6 overflow-y-auto space-y-5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                <p>
                    本终端通过量化采集 A 股历史行情、成交流动性、融资杠杆、估值分位与社交媒体热度，对各子因子进行稳健
                    Z-Score 标准化并经 Logistic 函数映射到{" "}
                    <span className="font-mono font-semibold text-slate-900 dark:text-white">
                        0–100
                    </span>{" "}
                    区间，辅助识别市场过热与潜在顶部风险。
                </p>

                <div>
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-2.5">
                        四大维度与子因子模型
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {FACTOR_DIMENSIONS.map(dim => (
                            <div
                                key={dim.id}
                                className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800">
                                <div className="flex items-center justify-between mb-1.5">
                                    <span className="font-semibold text-slate-800 dark:text-slate-100">
                                        {dim.name}
                                    </span>
                                    <span
                                        className="text-xs font-mono font-semibold px-1.5 py-0.5 rounded"
                                        style={{
                                            color: dim.accentColor,
                                            backgroundColor: `${dim.accentColor}1a`,
                                        }}>
                                        {dim.weight}%
                                    </span>
                                </div>
                                <ul className="space-y-1 text-xs text-slate-500 dark:text-slate-400">
                                    {dim.factors.map(f => (
                                        <li
                                            key={f.key}
                                            className="flex justify-between gap-2">
                                            <span>{f.label}</span>
                                            <span className="font-mono tabular-nums">
                                                {f.weight}%
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        ))}
                    </div>
                </div>

                <div>
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-2">
                        当前风险分级阈值（全站统一）
                    </h2>
                    <ul className="space-y-1.5 text-xs">
                        <li className="flex items-center gap-2">
                            <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
                            <strong className="text-slate-900 dark:text-white font-mono">
                                ≥ {settings.dangerThreshold}
                            </strong>
                            <span>极度警戒：多因子共振过热，历史顶部高危区间</span>
                        </li>
                        <li className="flex items-center gap-2">
                            <span className="w-2.5 h-2.5 rounded-full bg-orange-500" />
                            <strong className="text-slate-900 dark:text-white font-mono">
                                {settings.warningThreshold} – {settings.dangerThreshold - 1}
                            </strong>
                            <span>强警戒：市场明显升温，建议控仓与分批兑现</span>
                        </li>
                        <li className="flex items-center gap-2">
                            <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                            <strong className="text-slate-900 dark:text-white font-mono">
                                {settings.safeThreshold} – {settings.warningThreshold - 1}
                            </strong>
                            <span>警惕：情绪偏暖，保持中性偏谨慎</span>
                        </li>
                        <li className="flex items-center gap-2">
                            <span className="w-2.5 h-2.5 rounded-full bg-teal-500" />
                            <strong className="text-slate-900 dark:text-white font-mono">
                                &lt; {settings.safeThreshold}
                            </strong>
                            <span>相对安全 / 低风险：市场平稳或偏冷</span>
                        </li>
                    </ul>
                </div>

                <div className="p-3.5 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-900/50 text-xs text-amber-800 dark:text-amber-200/90">
                    <strong>免责声明：</strong>
                    本工具数据来源于公开网络，所有指标与分级仅用于量化研究与学习交流，不构成任何投资建议。股市有风险，决策需独立判断。
                </div>
            </div>
        </dialog>
    );
}
