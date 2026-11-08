import { useState, useEffect } from "react";
import { motion, AnimatePresence, useReducedMotion } from "motion/react";
import FatigueGauge from "./FatigueGauge.jsx";
import MetricTile from "./MetricTile.jsx";
import { ChartIcon, EyeIcon, ChevronDownIcon } from "../icons/Icons.jsx";
import { isMonitoringActive } from "../../utils/monitoring.js";
import "../../styles/live-right-column.css";

// The Live page's right-hand column: the score card (ring + state +
// forecast line) and a compact, always-visible metric tile grid - no
// accordions, no inner scrollbar (see live-right-column.css's own
// comment on why). This is the gauge + metric content that used to live
// INSIDE CameraStage.jsx's own 2-column layout (.live-sidebar); it's now
// a true sibling grid column of the camera and the left column, placed
// by AppView.jsx directly, so the outer grid (live-page.css) can give
// all 3 columns one shared top line. Purely presentational - every value
// here is computed elsewhere (AppView's detectFrame loop) and just
// handed down as a prop, same contract CameraStage.jsx's props always
// had.
export default function LiveScoreColumn({
  cameraState, // "idle" | "requesting" | "loading-model" | "live" | "no-face" | "denied" | "error"
  calibrationStatus,
  fatigueState,
  fatigueStateClass,
  scorePercent,
  forecastText,
  forecastDetail, // { trend, slopePerMin, r2, minutesToHigh } | null
  perclos,
  ear,
  mar,
  pitch,
  yaw,
  blinksPerMinute,
  avgBlinkDurationMs,
  hasEnoughBlinkData,
  yawnsInWindow,
  attentionStatus,
  faceDetected,
}) {
  const monitoringActive = isMonitoringActive(calibrationStatus);
  const [metricsOpen, setMetricsOpen] = useState(false);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("debug") !== "1") return undefined;
    window.__driverModeDebug = {
      ...window.__driverModeDebug,
      forceMetricsOpen: (open) => setMetricsOpen(open),
    };
    return () => {
      if (!window.__driverModeDebug) return;
      delete window.__driverModeDebug.forceMetricsOpen;
    };
  }, []);

  const shouldReduceMotion = useReducedMotion();
  // Same stagger/slide-in used by every other entrance in this view
  // (previously CameraStage.jsx's own sidebarVariants/sidebarItemVariants,
  // moved here verbatim alongside the content they animate).
  const columnVariants = {
    hidden: {},
    show: { transition: { staggerChildren: shouldReduceMotion ? 0 : 0.08, delayChildren: shouldReduceMotion ? 0 : 0.1 } },
  };
  const itemVariants = shouldReduceMotion
    ? { hidden: { opacity: 0 }, show: { opacity: 1, transition: { duration: 0 } } }
    : { hidden: { opacity: 0, x: 24 }, show: { opacity: 1, x: 0, transition: { duration: 0.45, ease: "easeOut" } } };

  // "no-face" is still fundamentally the live view (camera + model are up,
  // detection keeps running underneath) - same derivation CameraStage.jsx
  // uses for its own isLive, kept in sync with it deliberately rather than
  // threaded down as a shared prop (AppView already has both components
  // read cameraState directly for their own local layout decisions).
  const isLive = cameraState === "live" || cameraState === "no-face";

  const attentionLabel = attentionStatus === "distracted" ? "Distracted" : attentionStatus === "away" ? "Away" : "Focused";

  const toHighText =
    fatigueState === "High fatigue" || forecastDetail?.minutesToHigh == null
      ? "—"
      : forecastDetail.minutesToHigh < 1
      ? "High fatigue imminent"
      : `~${Math.round(forecastDetail.minutesToHigh)} min`;

  return (
    <AnimatePresence>
      {isLive ? (
        <motion.div
          key="score-column"
          className="live-score-column"
          variants={columnVariants}
          initial="hidden"
          animate="show"
          exit="hidden"
        >
          <motion.div className="card live-score-card" variants={itemVariants}>
            <div className="panel-header">
              <ChartIcon className="panel-header-icon" />
              <h3 className="panel-header-title">Fatigue score</h3>
            </div>
            {monitoringActive ? (
              <>
                <FatigueGauge
                  value={scorePercent}
                  valueText={scorePercent}
                  label={fatigueState}
                  stateClass={fatigueStateClass}
                  size="md"
                />
                <p
                  className="live-score-forecast-line"
                  title={
                    forecastDetail
                      ? `Slope ${forecastDetail.slopePerMin.toFixed(1)}/min · R² ${forecastDetail.r2.toFixed(2)} · To High ${toHighText}`
                      : undefined
                  }
                >
                  {forecastText}
                </p>
              </>
            ) : (
              // Nothing to score yet - no score, state, or forecast may run
              // or display before calibration finishes (see monitoring.js).
              <>
                <FatigueGauge value={0} valueText="—" label="Calibrate first" stateClass="gauge-neutral" size="md" />
                <p className="live-score-forecast-line">Calibrate to start monitoring</p>
              </>
            )}
          </motion.div>

          <motion.div
            className={`card live-metrics-card live-metrics-collapsible-card${metricsOpen ? " is-expanded" : ""}`}
            variants={itemVariants}
          >
            <button
              type="button"
              className="live-metrics-trigger-btn"
              onClick={() => setMetricsOpen((prev) => !prev)}
              aria-expanded={metricsOpen}
              aria-controls="live-metrics-body"
              aria-label={metricsOpen ? "Hide live metrics" : "View live metrics"}
            >
              <div className="live-metrics-trigger-left">
                <EyeIcon className="panel-header-icon" />
                <span className="panel-header-title">Live metrics</span>
                {monitoringActive ? (
                  <span className={`live-metrics-pill-status live-metrics-pill-${attentionStatus || "focused"}`}>
                    {attentionLabel}
                  </span>
                ) : (
                  <span className="live-metrics-pill-idle">Telemetry</span>
                )}
              </div>
              <div className="live-metrics-trigger-right">
                <span className="live-metrics-trigger-action">
                  {metricsOpen ? "Hide" : "View"}
                </span>
                <ChevronDownIcon className={`live-metrics-chevron${metricsOpen ? " is-expanded" : ""}`} />
              </div>
            </button>

            {metricsOpen && (
              <div id="live-metrics-body" className="live-metrics-collapsible-body">
                {monitoringActive ? (
                  <div className="metric-tile-grid">
                    <MetricTile label="Attention" value={attentionLabel} fullWidth status={attentionStatus || "focused"} />
                    <MetricTile label="EAR" value={faceDetected ? ear.toFixed(3) : "—"} />
                    <MetricTile label="PERCLOS" value={`${perclos.toFixed(1)}%`} />
                    <MetricTile label="Blinks/min" value={blinksPerMinute} />
                    <MetricTile label="Avg blink" value={hasEnoughBlinkData ? `${avgBlinkDurationMs}ms` : "—"} />
                    <MetricTile label="MAR" value={faceDetected ? mar.toFixed(3) : "—"} />
                    <MetricTile label="Yawns" value={yawnsInWindow} />
                    <MetricTile label="Pitch" value={faceDetected ? `${pitch.toFixed(1)}°` : "—"} />
                    <MetricTile label="Yaw" value={faceDetected ? `${yaw.toFixed(1)}°` : "—"} />
                  </div>
                ) : (
                  // Only the raw signals plus PERCLOS as "-"
                  <div className="metric-tile-grid">
                    <MetricTile label="PERCLOS" value="—" fullWidth />
                    <MetricTile label="EAR" raw value={faceDetected ? ear.toFixed(3) : "—"} />
                    <MetricTile label="MAR" raw value={faceDetected ? mar.toFixed(3) : "—"} />
                    <MetricTile label="Pitch" raw value={faceDetected ? `${pitch.toFixed(1)}°` : "—"} />
                    <MetricTile label="Yaw" raw value={faceDetected ? `${yaw.toFixed(1)}°` : "—"} />
                  </div>
                )}
                <button
                  type="button"
                  className="live-metrics-collapse-footer-btn"
                  onClick={() => setMetricsOpen(false)}
                >
                  Hide metrics
                </button>
              </div>
            )}
          </motion.div>
        </motion.div>
      ) : (
        <motion.div key="score-column-empty" className="live-score-column" exit={{ opacity: 0 }}>
          <div className="card live-left-card">
            <p className="live-left-empty">Live metrics appear once monitoring starts.</p>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
