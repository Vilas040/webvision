import { useEffect, useState } from "react";
import { formatDuration } from "../../utils/format.js";
import MiniSparkline from "./MiniSparkline.jsx";
import RecentEventsFeed from "./RecentEventsFeed.jsx";
import { ClockIcon, MoonIcon } from "../icons/Icons.jsx";

// "Session at a glance" - the Live page's left column (desktop). Every
// value here is either already computed in AppView (sessionStartTime,
// liveChartSamples, liveEvents, liveDistractionEpisodes,
// nextEyeBreakText) or derived from one of those purely for display (the
// ticking elapsed-time clock below) - no detection/session logic lives
// here.
function useElapsedSeconds(sessionStartTime, sessionActive) {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (!sessionStartTime || !sessionActive) return undefined;
    function tick() {
      setElapsed((Date.now() - sessionStartTime) / 1000);
    }
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [sessionStartTime, sessionActive]);

  return elapsed;
}

export default function LiveLeftColumn({
  sessionStartTime,
  sessionActive,
  liveChartSamples,
  liveEvents,
  liveDistractionEpisodes,
  fatigueState,
  fatigueStateClass,
  nextEyeBreakText,
  eyeBreakProgressPercent,
}) {
  const elapsedSeconds = useElapsedSeconds(sessionStartTime, sessionActive);

  if (!sessionStartTime) {
    return (
      <div className="live-left-column">
        {/* live-left-card-grow (same class the Recent-events card uses in
            the real layout below) fills the column's full stretched
            height at >=1200px, instead of one short card looking
            collapsed/cut-off next to the camera column beside it. */}
        <div className="card live-left-card live-left-card-grow live-left-card-empty">
          <ClockIcon className="live-left-empty-icon" />
          <h3 className="live-left-empty-title">Session not started</h3>
          <p className="live-left-empty">Session details appear once calibration finishes.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="live-left-column">
      {/* Session timer + state pill + the trailing-5-minute sparkline,
          merged into one card (the pill used to also show in the header -
          it now lives here only, see AppShell.jsx). */}
      <div className="card live-left-card">
        <div className="panel-header">
          <ClockIcon className="panel-header-icon" />
          <h3 className="panel-header-title">Session</h3>
          <span className={`session-status-pill ${fatigueStateClass}`}>{fatigueState}</span>
        </div>
        <p className="live-session-timer tabular-nums">{formatDuration(elapsedSeconds)}</p>
        <MiniSparkline samples={liveChartSamples} stateClass={fatigueStateClass} />
      </div>

      <div className="card live-left-card">
        <div className="panel-header">
          <MoonIcon className="panel-header-icon" />
          <h3 className="panel-header-title">Eye break</h3>
        </div>
        <p className="live-eye-break-text">Next break {nextEyeBreakText}</p>
        <div className="eye-break-progress">
          <div className="eye-break-progress-fill" style={{ "--fill-percent": `${eyeBreakProgressPercent}%` }} />
        </div>
      </div>

      <div className="card live-left-card live-left-card-grow">
        <div className="panel-header">
          <ClockIcon className="panel-header-icon" />
          <h3 className="panel-header-title">Recent events</h3>
        </div>
        <RecentEventsFeed
          events={liveEvents}
          distractionEpisodes={liveDistractionEpisodes}
          sessionStartTime={sessionStartTime}
        />
      </div>
    </div>
  );
}
