import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import DriverCalibration from "./driver/DriverCalibration.jsx";
import DriverRing from "./driver/DriverRing.jsx";
import DriverStatusStrip from "./driver/DriverStatusStrip.jsx";
import DriverAlertBanner from "./driver/DriverAlertBanner.jsx";
import DriverWelcomeBackBanner from "./driver/DriverWelcomeBackBanner.jsx";
import DriverCameraPreviewToggle from "./driver/DriverCameraPreviewToggle.jsx";
import DriverFullscreenToggle from "./driver/DriverFullscreenToggle.jsx";
import DriverExitConfirm from "./driver/DriverExitConfirm.jsx";
import DriverSummaryCard from "./driver/DriverSummaryCard.jsx";
import { requestFullscreen, exitFullscreen } from "../../utils/device.js";
import { UserIcon } from "../icons/Icons.jsx";

// A swipe-down (fast enough, far enough) or a long-press anywhere on the
// overlay both open the exit confirmation, for a phone where finding the
// small Exit button one-handed while driving isn't realistic. Both are
// touch-only - desktop just gets the Exit button and Esc (see the keydown
// effect below).
const SWIPE_EXIT_DISTANCE_PX = 80;
const SWIPE_EXIT_MAX_MS = 600;
const LONG_PRESS_EXIT_MS = 600;

// The full-screen Driver HUD itself - see CameraStage.jsx for where this
// is mounted (a sibling of the video column, never a wrapper around it -
// the real <video>/<canvas> stay exactly where they are; only CSS
// (driver-mode.css's `.driver-mode-active[.driver-mode-calibrated]`
// rules) shrinks and repositions them into a corner) and AppView.jsx for
// isDriverMode's own lifecycle (fullscreen/orientation/wake-lock, the
// fresh-#drive-entry mount sequence, etc).
//
// This is a thin shell: it owns only the exit gesture/confirmation flow
// and picks calibration vs. the full HUD body - every actual readout
// (ring, status strip, alert banner) is one of the small presentational
// components in ./driver/, each fed props that AppView.jsx already
// computes elsewhere.
export default function DriverMode({
  fatigueState,
  fatigueStateClass,
  scorePercent,
  forecastText,
  attentionStatus,
  attentionAlertType,
  attentionRecovered = false,
  forecastWarning,
  alertBannerOpen,
  lastAlertContent,
  alertRecovered = false,
  highAlertActive,
  currentBreakTip,
  driverHighTip,
  calibrationStatus,
  calibrationSecondsLeft,
  onStartCalibration,
  isDriveRouteEntry,
  currentSummary,
  sessionStartTime,
  sessionActive,
  activeDurationSeconds,
  onDownloadReport,
  isGeneratingReport,
  onStopSession,
  onExit,
  onExitApp,
  cameraPreviewHidden,
  onToggleCameraPreview,
  driverFirstName,
  driverName,
  tripType,
}) {
  const shouldReduceMotion = useReducedMotion();
  const touchStartRef = useRef(null);
  const longPressTimeoutRef = useRef(null);

  // Exit is never immediate - every trigger below opens this confirmation
  // first (see DriverExitConfirm.jsx for the two different button sets).
  const [exitConfirmOpen, setExitConfirmOpen] = useState(false);
  const [summaryCardOpen, setSummaryCardOpen] = useState(false);
  const [summaryVariant, setSummaryVariant] = useState("home"); // "home" | "dashboard"
  // Mirrors document.fullscreenElement - only ever true after the user's
  // OWN click on the Fullscreen button below, never auto-requested (see
  // AppView.jsx's isDriverMode effect's own comment on why). Kept in sync
  // with the browser's own Esc/swipe-out-of-fullscreen exit too. Exiting OS
  // fullscreen (e.g. via swipe, notification pull, or device rotation) only
  // toggles the icon state here; Driver mode itself remains active in-app
  // windowed and requires explicit confirmation via openExitConfirm().
  const [isFullscreen, setIsFullscreen] = useState(() => !!document.fullscreenElement);

  function openExitConfirm() {
    setExitConfirmOpen(true);
  }

  useEffect(() => {
    function handleFullscreenChange() {
      setIsFullscreen(!!document.fullscreenElement);
    }
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", handleFullscreenChange);
  }, []);

  function handleToggleFullscreen() {
    if (document.fullscreenElement) {
      exitFullscreen();
    } else {
      // A direct click handler is as close to "the first guaranteed user
      // gesture" as it gets - requestFullscreen() is only ever called from
      // here, never automatically (see driver-mode.css's own comment).
      requestFullscreen(document.documentElement);
    }
  }

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === "Escape") openExitConfirm();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Clears a pending long-press timer if this unmounts mid-press (e.g. the
  // swipe-down path already fired openExitConfirm on the same gesture).
  useEffect(() => () => clearTimeout(longPressTimeoutRef.current), []);

  function handleTouchStart(event) {
    const touch = event.touches[0];
    touchStartRef.current = { y: touch.clientY, atMs: Date.now() };
    longPressTimeoutRef.current = setTimeout(openExitConfirm, LONG_PRESS_EXIT_MS);
  }
  function handleTouchMove() {
    // Any movement cancels the long-press - only a still, held touch
    // should count as one, not the start of a swipe or a scroll attempt.
    clearTimeout(longPressTimeoutRef.current);
  }
  function handleTouchEnd(event) {
    clearTimeout(longPressTimeoutRef.current);
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start) return;
    const touch = event.changedTouches[0];
    const dy = touch.clientY - start.y;
    const dt = Date.now() - start.atMs;
    if (dy > SWIPE_EXIT_DISTANCE_PX && dt < SWIPE_EXIT_MAX_MS) openExitConfirm();
  }

  // "Back to dashboard" directly from the confirmation (in-app entry only,
  // see DriverExitConfirm.jsx) - the session keeps running untouched, no
  // summary shown. Identical to what the old Exit button did unconditionally.
  function handleBackToDashboard() {
    setExitConfirmOpen(false);
    onExit();
  }

  // "End"/"End session" - stops the session (existing handleStopSession,
  // untouched) and shows the summary card instead of leaving Driver mode
  // outright; the summary card's own trailing button (picked by variant)
  // is what actually leaves.
  function handleEndDrive() {
    onStopSession();
    setExitConfirmOpen(false);
    setSummaryVariant(isDriveRouteEntry ? "home" : "dashboard");
    setSummaryCardOpen(true);
  }

  // Screenshot/test-only: merges this shell's own local dialog state onto
  // the same window.__driverModeDebug object AppView.jsx/CameraStage.jsx
  // already populate (see their own effects' comments on why this merges
  // rather than replaces) - lets scripts/screenshot-driver-hud.mjs reach
  // the exit-confirm/summary-card states without lifting them out of this
  // component.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("debug") !== "1") return undefined;
    window.__driverModeDebug = {
      ...window.__driverModeDebug,
      openExitConfirm: () => setExitConfirmOpen(true),
      closeExitConfirm: () => setExitConfirmOpen(false),
      openSummaryCard: (variant = "home") => {
        setSummaryVariant(variant);
        setSummaryCardOpen(true);
      },
      closeSummaryCard: () => setSummaryCardOpen(false),
    };
    return () => {
      if (!window.__driverModeDebug) return;
      delete window.__driverModeDebug.openExitConfirm;
      delete window.__driverModeDebug.closeExitConfirm;
      delete window.__driverModeDebug.openSummaryCard;
      delete window.__driverModeDebug.closeSummaryCard;
    };
  }, []);

  const pulseActive = highAlertActive && !shouldReduceMotion;
  const calibrationDone = calibrationStatus === "done";
  const hasActiveBannerAlert = alertBannerOpen || Boolean(attentionAlertType) || Boolean(forecastWarning);

  return (
    <>
      <div
        className={`driver-mode-overlay driver-hud ${fatigueStateClass}${pulseActive ? " driver-hud-pulse" : ""}`}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        {calibrationDone && (
          <div className="driver-hud-body">
            <DriverAlertBanner
              alertBannerOpen={alertBannerOpen}
              lastAlertContent={lastAlertContent}
              alertRecovered={alertRecovered}
              currentBreakTip={currentBreakTip}
              driverHighTip={driverHighTip}
              attentionAlertType={attentionAlertType}
              attentionRecovered={attentionRecovered}
              forecastWarning={forecastWarning}
            />
            <DriverWelcomeBackBanner
              fatigueState={fatigueState}
              firstName={driverFirstName}
              suppressed={hasActiveBannerAlert}
              suppressOnRecovery={alertRecovered || (alertBannerOpen && fatigueState === "Alert")}
            />

            <div className={pulseActive ? "driver-ring-wrap driver-ring-emphasize" : "driver-ring-wrap"}>
              <DriverRing fatigueState={fatigueState} fatigueStateClass={fatigueStateClass} scorePercent={scorePercent} />
            </div>

            <DriverStatusStrip
              sessionStartTime={sessionStartTime}
              sessionActive={sessionActive}
              attentionStatus={attentionStatus}
              forecastText={forecastText}
              totalAlerts={currentSummary.totalAlerts}
            />
          </div>
        )}
      </div>

      {/* Sibling layer above .video-frame so chrome controls and calibration
          are never trapped inside .driver-mode-overlay's stacking context
          and can never be intercepted by .video-frame. */}
      <div className="driver-hud-chrome driver-hud">
        <button type="button" className="driver-exit-btn" onClick={openExitConfirm}>
          Exit
        </button>

        {/* Centered top driver identity & prototype badge */}
        <div className="driver-profile-pill" role="status" aria-label={`Driver: ${driverName || "Driver"}`}>
          <UserIcon className="driver-profile-pill-icon" />
          <span className="driver-profile-pill-name">{driverName || "Driver"}</span>
          {tripType && <span className="driver-profile-pill-trip">{tripType}</span>}
          <span className="driver-profile-pill-tag">PROTOTYPE</span>
        </div>

        <DriverFullscreenToggle isFullscreen={isFullscreen} onToggle={handleToggleFullscreen} />

        {calibrationDone && (
          <DriverCameraPreviewToggle hidden={cameraPreviewHidden} onToggle={onToggleCameraPreview} />
        )}

        {!calibrationDone && (
          <DriverCalibration
            calibrationStatus={calibrationStatus}
            calibrationSecondsLeft={calibrationSecondsLeft}
            onStartCalibration={onStartCalibration}
          />
        )}
      </div>

      {exitConfirmOpen && (
        <DriverExitConfirm
          isDriveRouteEntry={isDriveRouteEntry}
          onKeepDriving={() => setExitConfirmOpen(false)}
          onBackToDashboard={handleBackToDashboard}
          onEnd={handleEndDrive}
        />
      )}

      {summaryCardOpen && (
        <DriverSummaryCard
          variant={summaryVariant}
          durationSeconds={activeDurationSeconds}
          totalAlerts={currentSummary.totalAlerts}
          totalMicrosleeps={currentSummary.totalMicrosleeps}
          totalDistractions={currentSummary.totalDistractions}
          onDownloadReport={onDownloadReport}
          isGeneratingReport={isGeneratingReport}
          onBackHome={onExitApp}
          onBackToDashboard={onExit}
          driverName={driverName}
        />
      )}
    </>
  );
}
