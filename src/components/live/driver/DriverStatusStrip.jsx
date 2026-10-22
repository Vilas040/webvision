import { useEffect, useState } from "react";
import { formatDuration } from "../../../utils/format.js";
import { ClockIcon, EyeIcon, ChartIcon, AlertTriangleIcon } from "../../icons/Icons.jsx";

// Same "tick a live elapsed value once a second" shape as
// LiveLeftColumn.jsx's own useElapsedSeconds - duplicated locally rather
// than shared, since it's a dozen lines and this one needs milliseconds
// rather than seconds.
function useElapsedMs(sessionStartTime, sessionActive) {
  const [elapsedMs, setElapsedMs] = useState(0);
  useEffect(() => {
    if (!sessionStartTime || !sessionActive) return undefined;
    function tick() {
      setElapsedMs(Date.now() - sessionStartTime);
    }
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [sessionStartTime, sessionActive]);
  return elapsedMs;
}

const ATTENTION_LABEL = {
  focused: "Focused",
  distracted: "Distracted",
  away: "Away",
};

// Collapses AppView's own forecastText (several possible strings - see
// its own comment in AppView.jsx's detectFrame) down to the exact 3 forms
// the Driver HUD asks for. Pure display reformatting of an already-
// computed string - utils/forecast.js itself is never touched.
function formatDriverForecast(forecastText) {
  if (forecastText === "High fatigue imminent" || forecastText === "Already in High fatigue") {
    return "High imminent";
  }
  const risingMatch = forecastText.match(/^Rising \(([^)]+)\)$/);
  if (risingMatch) return risingMatch[1]; // "High in ~N min"
  if (forecastText === "Gathering data…" || forecastText?.startsWith("Gathering")) return "Analyzing…";
  return "Stable"; // "Stable" and "Falling" both read as "nothing to worry about" here
}

// The HUD's glanceable status strip around the big ring - 4 big tiles,
// icon + one value each, per the Driver mode redesign spec. Purely
// presentational: every value here is already computed elsewhere
// (AppView.jsx's detection/forecast/session-recording logic) and handed
// down as a prop - this only decides how to lay it out and label it.
export default function DriverStatusStrip({ sessionStartTime, sessionActive, attentionStatus, forecastText, totalAlerts }) {
  const elapsedMs = useElapsedMs(sessionStartTime, sessionActive);
  const formattedForecast = formatDriverForecast(forecastText);

  return (
    <div className="driver-status-strip">
      <div className="driver-status-tile driver-status-tile-time">
        <ClockIcon className="driver-status-icon" />
        <span className="driver-status-label">Drive time</span>
        <span className="driver-status-value tabular-nums">{formatDuration(elapsedMs / 1000)}</span>
      </div>
      <div className={`driver-status-tile driver-status-tile-${attentionStatus || "focused"}`}>
        <EyeIcon className="driver-status-icon" />
        <span className="driver-status-label">Attention</span>
        <span className="driver-status-value">{ATTENTION_LABEL[attentionStatus] ?? "Focused"}</span>
      </div>
      <div className="driver-status-tile driver-status-tile-forecast">
        <ChartIcon className="driver-status-icon" />
        <span className="driver-status-label">Forecast</span>
        <span className="driver-status-value">{formattedForecast}</span>
      </div>
      <div className={`driver-status-tile driver-status-tile-alerts${totalAlerts > 0 ? " driver-status-tile-alerting" : ""}`}>
        <AlertTriangleIcon className="driver-status-icon" />
        <span className="driver-status-label">Alerts</span>
        <span className="driver-status-value tabular-nums">{totalAlerts}</span>
      </div>
    </div>
  );
}
