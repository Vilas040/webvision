import { useState } from "react";
import SummaryCards from "./SummaryCards.jsx";
import FatigueLineChart from "./FatigueLineChart.jsx";
import StateTimeChart from "./StateTimeChart.jsx";
import "../styles/analytics-panel.css";

const ANALYTICS_ENABLED_STORAGE_KEY = "webvision.analyticsEnabled";

// Off by default: reads the saved choice, or false the very first time.
function readStoredEnabled() {
  return localStorage.getItem(ANALYTICS_ENABLED_STORAGE_KEY) === "true";
}

// Wraps the summary cards + charts behind a switch, off by default and
// remembered in localStorage. This component owns the switch's on/off
// state entirely by itself - AppView just keeps recording samples into
// liveChartSamples/currentSummary the same way it always has (see
// detectFrame), regardless of whether this switch is on. That's what
// makes "sampling keeps running in the background" true for free: when
// the switch is off, this component simply doesn't render SummaryCards/
// the charts at all, but the DATA feeding them was never gated on this
// switch in the first place.
export default function AnalyticsPanel({
  durationSeconds,
  avgScore,
  peakScore,
  totalBlinks,
  totalYawns,
  totalNods,
  totalMicrosleeps,
  totalAlerts,
  liveChartSamples,
  sessionStartTime,
  secondsAlert,
  secondsMild,
  secondsHigh,
}) {
  const [enabled, setEnabled] = useState(readStoredEnabled);

  function handleToggle() {
    setEnabled((prev) => {
      const next = !prev;
      localStorage.setItem(ANALYTICS_ENABLED_STORAGE_KEY, String(next));
      return next;
    });
  }

  return (
    <div className="analytics-panel">
      <div className="analytics-panel-header">
        <h2 className="analytics-panel-title">Analytics</h2>
        <label className="analytics-toggle">
          {/* The real, keyboard/screen-reader-accessible checkbox - just
              visually hidden (see .switch-input in analytics-panel.css),
              not removed. The track/thumb spans next to it are purely
              decorative and follow its :checked state through CSS. */}
          <input type="checkbox" className="switch-input" checked={enabled} onChange={handleToggle} />
          <span className="switch-track" aria-hidden="true">
            <span className="switch-thumb" />
          </span>
          <span>Show charts &amp; summary</span>
        </label>
      </div>

      {enabled && (
        <>
          <SummaryCards
            durationSeconds={durationSeconds}
            avgScore={avgScore}
            peakScore={peakScore}
            totalBlinks={totalBlinks}
            totalYawns={totalYawns}
            totalNods={totalNods}
            totalMicrosleeps={totalMicrosleeps}
            totalAlerts={totalAlerts}
          />
          <div className="charts-row">
            <FatigueLineChart samples={liveChartSamples} startTime={sessionStartTime} />
            <StateTimeChart secondsAlert={secondsAlert} secondsMild={secondsMild} secondsHigh={secondsHigh} />
          </div>
        </>
      )}
    </div>
  );
}
