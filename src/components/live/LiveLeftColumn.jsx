import { useEffect, useState } from "react";
import { formatDuration } from "../../utils/format.js";
import MiniSparkline from "./MiniSparkline.jsx";
import RecentEventsFeed from "./RecentEventsFeed.jsx";
import { ClockIcon, MoonIcon, TargetIcon, ChevronDownIcon } from "../icons/Icons.jsx";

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
  const [eventsOpen, setEventsOpen] = useState(false);

  const knownEventTypes = ["microsleep", "yawn", "alert", "forecastWarning", "eyeBreakDone", "eyeBreakSkipped"];
  const eventRowsCount = (liveEvents ?? []).filter((e) => knownEventTypes.includes(e.type)).length;
  const episodeRowsCount = (liveDistractionEpisodes ?? []).length;
  const eventCount = eventRowsCount + episodeRowsCount;
  const hasCritical = (liveEvents ?? []).some((e) => e.type === "microsleep");
  const hasAlert = (liveEvents ?? []).some((e) => e.type === "alert");

  if (!sessionStartTime) {
    return (
      <div className="live-left-column">
        <div className="card live-left-card calibration-tips-card">
          <div className="panel-header">
            <TargetIcon className="panel-header-icon" />
            <h3 className="panel-header-title">Calibration guide</h3>
            <span className="calibration-tips-badge">~10 sec</span>
          </div>
          <div className="calibration-steps-list">
            <div className="calibration-step-item">
              <span className="calibration-step-num">1</span>
              <div className="calibration-step-content">
                <strong>Sit centered</strong>
                <p>Face the camera directly at eye level</p>
              </div>
            </div>
            <div className="calibration-step-item">
              <span className="calibration-step-num">2</span>
              <div className="calibration-step-content">
                <strong>Good lighting</strong>
                <p>Ensure your face is clearly lit without glare</p>
              </div>
            </div>
            <div className="calibration-step-item">
              <span className="calibration-step-num">3</span>
              <div className="calibration-step-content">
                <strong>Natural gaze</strong>
                <p>Look at your screen as you ordinarily work</p>
              </div>
            </div>
            <div className="calibration-step-item">
              <span className="calibration-step-num">4</span>
              <div className="calibration-step-content">
                <strong>Normal blinking</strong>
                <p>Blink naturally during the 10-second check</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="live-left-column">
      {/* Session timer + state pill + the trailing-5-minute sparkline,
          merged into one card (the pill used to also show in the header -
          it now lives here only, see AppShell.jsx). */}
      <div className="card live-left-card live-session-card">
        <div className="panel-header">
          <ClockIcon className="panel-header-icon" />
          <h3 className="panel-header-title">Session</h3>
          <span className={`session-status-pill ${fatigueStateClass}`}>{fatigueState}</span>
        </div>
        <div className="live-session-timer-wrap">
          <p className="live-session-timer tabular-nums">{formatDuration(elapsedSeconds)}</p>
          <span className="live-session-subtitle">Active duration</span>
        </div>
        <MiniSparkline samples={liveChartSamples} stateClass={fatigueStateClass} />
      </div>

      <div className="card live-left-card live-eye-break-card">
        <div className="panel-header">
          <MoonIcon className="panel-header-icon" />
          <h3 className="panel-header-title">Eye break</h3>
          {nextEyeBreakText && nextEyeBreakText !== "—" && (
            <span className="eye-break-badge">
              {nextEyeBreakText}
            </span>
          )}
        </div>
        <div className="eye-break-body">
          <div className="eye-break-meta">
            <span className="eye-break-rule-label">20-20-20 Rule</span>
            <span className="eye-break-percent-label">{Math.round(eyeBreakProgressPercent)}%</span>
          </div>
          <div className="eye-break-progress">
            <div className="eye-break-progress-fill" style={{ "--fill-percent": `${eyeBreakProgressPercent}%` }} />
          </div>
        </div>
      </div>

      <div className={`card live-left-card live-events-collapsible-card${eventsOpen ? " is-expanded" : ""}`}>
        <button
          type="button"
          className="recent-events-trigger-btn"
          onClick={() => setEventsOpen((prev) => !prev)}
          aria-expanded={eventsOpen}
          aria-controls="recent-events-drawer"
          aria-label={eventsOpen ? "Hide recent events" : "View recent events"}
        >
          <div className="recent-events-trigger-left">
            <ClockIcon className="panel-header-icon" />
            <span className="panel-header-title">Recent events</span>
            {eventCount > 0 ? (
              <span className={`recent-events-pill-count${hasCritical ? " recent-events-pill-critical" : hasAlert ? " recent-events-pill-alert" : ""}`}>
                {eventCount}
              </span>
            ) : (
              <span className="recent-events-pill-idle">None yet</span>
            )}
          </div>
          <div className="recent-events-trigger-right">
            <span className="recent-events-trigger-action">
              {eventsOpen ? "Hide" : "View"}
            </span>
            <ChevronDownIcon className={`recent-events-chevron${eventsOpen ? " is-expanded" : ""}`} />
          </div>
        </button>

        {eventsOpen && (
          <div id="recent-events-drawer" className="recent-events-collapsible-body">
            <RecentEventsFeed
              events={liveEvents}
              distractionEpisodes={liveDistractionEpisodes}
              sessionStartTime={sessionStartTime}
            />
            <button
              type="button"
              className="recent-events-collapse-footer-btn"
              onClick={() => setEventsOpen(false)}
            >
              Hide events
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
