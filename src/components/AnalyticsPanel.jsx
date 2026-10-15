import { useMemo } from "react";
import SummaryCards from "./SummaryCards.jsx";
import FatigueLineChart from "./FatigueLineChart.jsx";
import StateTimeChart from "./StateTimeChart.jsx";
import BlinkDurationChart from "./BlinkDurationChart.jsx";
import { computeScoreStats, computeForecastAccuracy } from "../utils/format.js";
import "../styles/analytics-panel.css";

// The summary card sections + charts - nothing else. The page header
// (title + CSV/PDF export buttons) lives one level up, in AppView.jsx's
// Session analytics page. That page stays mounted at all times (the
// tab-panel/tab-panel-hidden CSS toggle, same as Live/History), so
// AppView.jsx keeps recording samples into liveChartSamples/currentSummary
// the same way it always has (see detectFrame) regardless of which page
// is currently showing - that's what makes "sampling keeps running in the
// background" true for free.
export default function AnalyticsPanel({
  durationSeconds,
  totalBlinks,
  totalYawns,
  totalNods,
  totalMicrosleeps,
  totalAlerts,
  totalDistractions,
  secondsDistracted,
  avgBlinkRate,
  avgBlinkDurationMs,
  slowBlinks,
  earlyWarnings,
  forecastHits,
  forecastMisses,
  eyeBreaksPrompted,
  eyeBreaksTaken,
  eyeBreaksSkipped,
  secondsFocused,
  distractionEpisodes,
  liveChartSamples,
  sessionStartTime,
  secondsAlert,
  secondsMild,
  secondsHigh,
  liveForecast,
}) {
  // Average/peak are derived directly from the exact samples the line
  // chart below plots, instead of a separately-tracked accumulator - see
  // computeScoreStats's own comment for why.
  const { avg: avgScore, peak: peakScore } = useMemo(
    () => computeScoreStats(liveChartSamples),
    [liveChartSamples]
  );
  const forecastAccuracy = useMemo(() => computeForecastAccuracy(forecastHits, forecastMisses), [
    forecastHits,
    forecastMisses,
  ]);

  return (
    <div className="analytics-panel">
      <SummaryCards
        durationSeconds={durationSeconds}
        avgScore={avgScore}
        peakScore={peakScore}
        totalBlinks={totalBlinks}
        totalYawns={totalYawns}
        totalNods={totalNods}
        totalMicrosleeps={totalMicrosleeps}
        totalAlerts={totalAlerts}
        totalDistractions={totalDistractions}
        secondsDistracted={secondsDistracted}
        avgBlinkRate={avgBlinkRate}
        avgBlinkDurationMs={avgBlinkDurationMs}
        slowBlinks={slowBlinks}
        earlyWarnings={earlyWarnings}
        forecastAccuracy={forecastAccuracy}
        eyeBreaksPrompted={eyeBreaksPrompted}
        eyeBreaksTaken={eyeBreaksTaken}
        eyeBreaksSkipped={eyeBreaksSkipped}
        secondsFocused={secondsFocused}
      />
      <div className="charts-grid">
        <FatigueLineChart
          samples={liveChartSamples}
          startTime={sessionStartTime}
          distractionEpisodes={distractionEpisodes}
          liveForecast={liveForecast}
        />
        <StateTimeChart secondsAlert={secondsAlert} secondsMild={secondsMild} secondsHigh={secondsHigh} />
        <BlinkDurationChart samples={liveChartSamples} startTime={sessionStartTime} />
      </div>
    </div>
  );
}
