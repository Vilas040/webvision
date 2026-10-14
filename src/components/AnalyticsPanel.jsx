import { useMemo } from "react";
import SummaryCards from "./SummaryCards.jsx";
import FatigueLineChart from "./FatigueLineChart.jsx";
import StateTimeChart from "./StateTimeChart.jsx";
import BlinkDurationChart from "./BlinkDurationChart.jsx";
import { computeScoreStats, computeForecastAccuracy } from "../utils/format.js";
import "../styles/analytics-panel.css";

// The summary cards + charts - nothing else. Whether this even mounts at
// all is owned by AppView.jsx's isAnalyticsOpen (see its own "Analytics"
// heading + close button there, in the wrapping .analytics-dock) - this
// component used to also own its own "Show charts & summary" on/off switch,
// now removed since that's redundant with the one open/close toggle on the
// Analytics control-bar button. AppView.jsx keeps recording samples into
// liveChartSamples/currentSummary the same way it always has (see
// detectFrame), regardless of whether this panel is mounted - that's what
// makes "sampling keeps running in the background" true for free.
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
      <div className="charts-row">
        <FatigueLineChart
          samples={liveChartSamples}
          startTime={sessionStartTime}
          distractionEpisodes={distractionEpisodes}
          liveForecast={liveForecast}
        />
        <StateTimeChart secondsAlert={secondsAlert} secondsMild={secondsMild} secondsHigh={secondsHigh} />
      </div>
      <div className="charts-row">
        <BlinkDurationChart samples={liveChartSamples} startTime={sessionStartTime} />
      </div>
    </div>
  );
}
