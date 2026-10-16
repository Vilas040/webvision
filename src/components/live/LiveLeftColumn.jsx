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
    // Deliberately NOT live-left-card-grow (which the Recent-events card
    // below uses) - this card is content-sized and sits at the top of the
    // column, rather than being stretched to the grid row's full height
    // with its text ending up bottom-aligned.
    return (
      <div className="live-left-column">
        <div className="card live-left-card calibration-tips-card">
          <div className="panel-header">
            <ClockIcon className="panel-header-icon" />
            <h3 className="panel-header-title">Calibration tips</h3>
          </div>
          <ul className="calibration-tips-list">
            <li>Sit facing the camera</li>
            <li>Make sure you're in good lighting</li>
            <li>Look at the screen as you normally would</li>
            <li>Blink normally during calibration</li>
          </ul>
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
