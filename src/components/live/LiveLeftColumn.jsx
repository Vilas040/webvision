import { useEffect, useState } from "react";
import { formatDuration } from "../../utils/format.js";
import MiniSparkline from "./MiniSparkline.jsx";
import RecentEventsFeed from "./RecentEventsFeed.jsx";
import { ClockIcon, ChartIcon, MoonIcon } from "../icons/Icons.jsx";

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
  fatigueStateClass,
  nextEyeBreakText,
}) {
  const elapsedSeconds = useElapsedSeconds(sessionStartTime, sessionActive);

  if (!sessionStartTime) {
    return (
      <div className="live-left-column">
        <div className="card live-left-card">
          <p className="live-left-empty">Session details appear once calibration finishes.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="live-left-column">
      <div className="card live-left-card">
        <div className="panel-header">
          <ClockIcon className="panel-header-icon" />
          <h3 className="panel-header-title">Session</h3>
        </div>
        <p className="live-session-timer tabular-nums">{formatDuration(elapsedSeconds)}</p>
      </div>

      <div className="card live-left-card">
        <div className="panel-header">
          <ChartIcon className="panel-header-icon" />
          <h3 className="panel-header-title">Last 5 min</h3>
        </div>
        <MiniSparkline samples={liveChartSamples} stateClass={fatigueStateClass} />
      </div>

      <div className="card live-left-card">
        <div className="panel-header">
          <MoonIcon className="panel-header-icon" />
          <h3 className="panel-header-title">Eye break</h3>
        </div>
        <p className="live-eye-break-text">Next break {nextEyeBreakText}</p>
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
