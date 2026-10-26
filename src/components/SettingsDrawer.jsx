import { useEffect } from "react";
import { createPortal } from "react-dom";
import { BellIcon, SpeakerIcon, TargetIcon, TrashIcon } from "./icons/Icons.jsx";
import ThemeToggle from "./ThemeToggle.jsx";
import { useBodyScrollLock } from "../hooks/useBodyScrollLock.js";
import "../styles/settings-drawer.css";

// Every "preference" control in the app, grouped into labeled sections,
// rendered as a right-side drawer. Portaled straight to document.body (see
// the render below) and given a z-index far above anything else in the
// app (settings-drawer.css) - this is what makes it structurally
// impossible for this to ever again render BEHIND another panel (the
// Analytics-dock-over-Settings bug this redesign fixes): nested popovers
// can get trapped inside an ancestor's stacking context (e.g. a
// backdrop-filter), a direct child of <body> cannot.
//
// Controlled now (`open`/`onClose`), not self-owned - the sidebar/mobile
// tab bar's single "Settings" entry (AppShell.jsx) is the only trigger,
// replacing the old gear-button-in-toolbar popover. Every setting's actual
// value/change handler still lives in AppView (unchanged), just passed
// down as props, same as before this redesign.
export default function SettingsDrawer({
  open,
  onClose,
  soundEnabled,
  onToggleSound,
  notificationsEnabled,
  onToggleNotifications,
  notificationPermission,
  onEnableNotifications,
  alertVolume,
  onVolumeChange,
  onTestSound,
  voiceAlertsEnabled,
  onToggleVoiceAlerts,
  eyeBreakRemindersEnabled,
  onToggleEyeBreakReminders,
  eyeBreakIntervalMinutes,
  onEyeBreakIntervalChange,
  autoEndSessionMinutes,
  onAutoEndSessionMinutesChange,
  showPerformancePanel,
  onToggleShowPerformancePanel,
  onRecalibrate,
  canRecalibrate,
  onClearHistory,
}) {
  useBodyScrollLock(open);

  // Closes on Escape, a standard expectation for any dialog-like UI.
  useEffect(() => {
    if (!open) return undefined;
    function handleKeyDown(event) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <>
      {/* An invisible full-viewport button behind the drawer, so clicking
          anywhere outside it closes it. A <button> (not a plain
          <div onClick>) so it's keyboard/screen-reader friendly too, with
          tabIndex=-1 so Tab skips over it - the drawer's own controls
          should be reached first. */}
      <button
        type="button"
        className="settings-drawer-backdrop"
        aria-label="Close settings"
        tabIndex={-1}
        onClick={onClose}
      />
      <div className="settings-drawer" role="dialog" aria-label="Settings" aria-modal="true">
        <div className="settings-drawer-header">
          <h2 className="settings-drawer-title">Settings</h2>
          <button type="button" className="settings-drawer-close" aria-label="Close settings" onClick={onClose}>
            &times;
          </button>
        </div>

        <section className="settings-section">
          <h3 className="settings-section-title">Alerts and sound</h3>
          <label className="settings-item">
            <input type="checkbox" className="switch-input" checked={soundEnabled} onChange={onToggleSound} />
            <span className="switch-track" aria-hidden="true">
              <span className="switch-thumb" />
            </span>
            Sound alerts
          </label>

          <div className="settings-notifications-row">
            <label className="settings-item">
              <input
                type="checkbox"
                className="switch-input"
                checked={notificationsEnabled}
                onChange={onToggleNotifications}
              />
              <span className="switch-track" aria-hidden="true">
                <span className="switch-thumb" />
              </span>
              Browser notifications
            </label>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onEnableNotifications}
              disabled={notificationPermission !== "default"}
            >
              <BellIcon />
              {notificationPermission === "granted"
                ? "On"
                : notificationPermission === "denied"
                ? "Blocked"
                : notificationPermission === "unsupported"
                ? "Unsupported"
                : "Enable"}
            </button>
          </div>
          {notificationPermission === "unsupported" && (
            <p className="notice-text">
              Notifications aren't supported in this browser - sound and vibration alerts will still work.
            </p>
          )}

          <div className="settings-volume-row">
            <label className="settings-item" htmlFor="alert-volume-slider">
              Alert volume
            </label>
            <input
              id="alert-volume-slider"
              type="range"
              className="volume-slider"
              min={0}
              max={1}
              step={0.01}
              value={alertVolume}
              onChange={onVolumeChange}
            />
            <span className="settings-volume-value">{Math.round(alertVolume * 100)}%</span>
            <button type="button" className="btn btn-secondary" onClick={onTestSound}>
              <SpeakerIcon />
              Test sound
            </button>
          </div>
        </section>

        <section className="settings-section">
          <h3 className="settings-section-title">Voice</h3>
          <label className="settings-item">
            <input
              type="checkbox"
              className="switch-input"
              checked={voiceAlertsEnabled}
              onChange={onToggleVoiceAlerts}
            />
            <span className="switch-track" aria-hidden="true">
              <span className="switch-thumb" />
            </span>
            Voice alerts
          </label>
        </section>

        <section className="settings-section">
          <h3 className="settings-section-title">Eye breaks</h3>
          <label className="settings-item">
            <input
              type="checkbox"
              className="switch-input"
              checked={eyeBreakRemindersEnabled}
              onChange={onToggleEyeBreakReminders}
            />
            <span className="switch-track" aria-hidden="true">
              <span className="switch-thumb" />
            </span>
            Eye-break reminders
          </label>
          {eyeBreakRemindersEnabled && (
            <div className="settings-item settings-eye-break-interval-row">
              <label htmlFor="eye-break-interval-select">Remind every</label>
              <select
                id="eye-break-interval-select"
                className="settings-select"
                value={eyeBreakIntervalMinutes}
                onChange={onEyeBreakIntervalChange}
              >
                <option value={20}>20 minutes</option>
                <option value={30}>30 minutes</option>
                <option value={45}>45 minutes</option>
                <option value={1}>Demo: 1 minute</option>
              </select>
            </div>
          )}
        </section>

        <section className="settings-section">
          <h3 className="settings-section-title">Detection / calibration</h3>
          <div className="settings-item settings-row-with-action">
            <span>Re-learn your normal eyes and head position</span>
            <button type="button" className="btn btn-secondary" onClick={onRecalibrate} disabled={!canRecalibrate}>
              <TargetIcon />
              Recalibrate
            </button>
          </div>
          {!canRecalibrate && <p className="notice-text">Available once the camera is live and calibrated.</p>}

          <label className="settings-item">
            <input type="checkbox" checked={showPerformancePanel} onChange={onToggleShowPerformancePanel} />{" "}
            Show performance panel (debug)
          </label>
        </section>

        <section className="settings-section">
          <h3 className="settings-section-title">Appearance</h3>
          <div className="settings-item settings-row-with-action">
            <span>Theme</span>
            <ThemeToggle />
          </div>
        </section>

        <section className="settings-section">
          <h3 className="settings-section-title">Data</h3>
          <div className="settings-item settings-eye-break-interval-row">
            <label htmlFor="auto-end-session-select">Auto-end session after</label>
            <select
              id="auto-end-session-select"
              className="settings-select"
              value={autoEndSessionMinutes}
              onChange={onAutoEndSessionMinutesChange}
            >
              <option value={5}>5 minutes</option>
              <option value={10}>10 minutes</option>
              <option value={30}>30 minutes</option>
              <option value={0}>Off</option>
            </select>
          </div>
          <p className="notice-text">
            Ends and saves a session automatically if no face is detected (or the camera is off) for this long.
          </p>
          <div className="settings-item settings-row-with-action">
            <span>Session history</span>
            <button type="button" className="btn btn-danger" onClick={onClearHistory}>
              <TrashIcon />
              Clear history
            </button>
          </div>
        </section>
      </div>
    </>,
    document.body
  );
}
