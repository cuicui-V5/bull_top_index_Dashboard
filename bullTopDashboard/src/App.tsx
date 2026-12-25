import { useState } from "react";
import toast, { Toaster } from "react-hot-toast";
import AboutDialog from "@/components/AboutDialog";
import EscapeChart from "@/components/EscapeChart";
import FactorBreakdownPanel from "@/components/FactorBreakdownPanel";
import HeaderBar from "@/components/HeaderBar";
import HeroKpiStrip from "@/components/HeroKpiStrip";
import MarketSentimentPanel from "@/components/MarketSentimentPanel";
import RiskInterpretationPanel from "@/components/RiskInterpretationPanel";
import StatisticsPanel from "@/components/StatisticsPanel";
import { useDashboardState } from "@/hooks/useDashboardState";
import { useTheme } from "@/hooks/useTheme";
import { downloadCsv } from "@/utils/exportCsv";

export default function App() {
    const { isDark, toggleTheme } = useTheme();
    const [aboutOpen, setAboutOpen] = useState(false);

    const dashboard = useDashboardState();

    const handleExport = () => {
        if (!dashboard.filtered || dashboard.filtered.length === 0) {
            toast.error("当前区间没有可导出的数据");
            return;
        }
        const filename = `escape_index_${dashboard.rangeStart}_${dashboard.rangeEnd}.csv`;
        if (downloadCsv(dashboard.filtered, filename)) {
            toast.success(`已导出 ${dashboard.filtered.length} 条记录`);
        }
    };

    return (
        <div className="min-h-screen flex flex-col">
            <Toaster
                position="top-right"
                toastOptions={{
                    style: {
                        background: isDark ? "#0f172a" : "#ffffff",
                        color: isDark ? "#f1f5f9" : "#0f172a",
                        border: isDark
                            ? "1px solid rgba(148,163,184,0.2)"
                            : "1px solid rgba(15,23,42,0.08)",
                        fontSize: "13px",
                    },
                }}
            />

            <AboutDialog
                isOpen={aboutOpen}
                onClose={() => setAboutOpen(false)}
                settings={dashboard.settings}
            />

            <HeaderBar
                isDark={isDark}
                onToggleTheme={toggleTheme}
                refreshing={dashboard.refreshing}
                onRefresh={dashboard.refresh}
                selectedOverlays={dashboard.selectedOverlays}
                onOverlayChange={dashboard.handleOverlayChange}
                settings={dashboard.settings}
                onSettingsChange={dashboard.updateSettings}
                onSettingsReset={dashboard.resetSettings}
                onOpenAbout={() => setAboutOpen(true)}
                dataSource={dashboard.dataSource}
                latestDate={dashboard.latestSummary?.dateStr ?? null}
            />

            <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-5 space-y-5">
                {/* Top Hero KPI Strip */}
                <HeroKpiStrip
                    rawData={dashboard.rawData}
                    latest={dashboard.latestSummary}
                    prev={dashboard.prevSummary}
                    trend={dashboard.trendAnalysis}
                    settings={dashboard.settings}
                />

                {/* Main Workspace: Side Risk Panel + Primary ECharts Canvas */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
                    <div className="lg:col-span-3">
                        <RiskInterpretationPanel
                            rawData={dashboard.rawData}
                            latest={dashboard.latestSummary}
                            trend={dashboard.trendAnalysis}
                            settings={dashboard.settings}
                            onExport={handleExport}
                            onToggleThresholds={dashboard.toggleThresholds}
                        />
                    </div>

                    <div className="lg:col-span-9">
                        <EscapeChart
                            data={dashboard.chartData}
                            loading={dashboard.loading}
                            error={dashboard.error}
                            isDark={isDark}
                            settings={dashboard.settings}
                            selectedOverlays={dashboard.selectedOverlays}
                            overlayMode={dashboard.overlayMode}
                            onOverlayModeChange={dashboard.setOverlayMode}
                            onRemoveOverlay={dashboard.removeOverlay}
                            view={dashboard.view}
                            onViewChange={dashboard.setView}
                            rangeStart={dashboard.rangeStart}
                            rangeEnd={dashboard.rangeEnd}
                            onRangeStartChange={dashboard.handleCustomRangeStart}
                            onRangeEndChange={dashboard.handleCustomRangeEnd}
                            quickRange={dashboard.quickRange}
                            onQuickRange={dashboard.applyQuickRange}
                            activePreset={dashboard.activePreset}
                            onMaxPointsChange={dashboard.setMaxPoints}
                        />
                    </div>
                </div>

                {/* New: Multi-Factor Attribution Breakdown */}
                <FactorBreakdownPanel latestData={dashboard.latestSummary} />

                {/* Bottom Analytics Grid */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                    <StatisticsPanel
                        data={dashboard.filtered}
                        latestData={dashboard.latestSummary}
                        settings={dashboard.settings}
                    />
                    <MarketSentimentPanel data={dashboard.filtered} />
                </div>
            </main>

            <footer className="py-5 px-4 text-center text-xs text-slate-400 border-t border-slate-200/60 dark:border-slate-800/60">
                数据来源于公开市场 · 仅作量化研究与参考，不构成任何投资建议
            </footer>
        </div>
    );
}
