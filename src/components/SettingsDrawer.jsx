import { useEffect, useId, useState } from "react";
import { GearIcon, BellIcon, SpeakerIcon } from "./icons/Icons.jsx";
import { useTooltip } from "./live/useTooltip.js";
import "../styles/settings-drawer.css";

// A gear button that opens a small popover holding every "preference"
// control (sound, notifications, volume, the debug performance panel) that
// used to be spread across the main page. Theme now lives on its own (see
// ThemeToggle.jsx) rather than as a row in here. This component only
// owns whether the popover is open/closed - every setting's actual value
// and change handler still lives in AppView (unchanged), just passed down
// as props, the same as before.
export default function SettingsDrawer({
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
  showPerformancePanel,
  onToggleShowPerformancePanel,
}) {
  const [isOpen, setIsOpen] = useState(false);
  // Same custom tooltip + touch-label treatment as every other control-bar
  // button (see ControlButton.jsx) - kept separate from `isOpen` above
  // since the tooltip (hover/focus affordance) and the popover (click) are
  // independent concerns, same as any other button in the bar.
  const { open: tooltipOpen, bind: tooltipBind } = useTooltip();
  const tooltipId = useId();

  // Closes the popover on Escape, a standard expectation for any
  // popover/dialog-like UI.
  useEffect(() => {
    if (!isOpen) return undefined;
    function handleKeyDown(event) {
      if (event.key === "Escape") setIsOpen(false);
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isOpen]);

  return (
    <div className="settings-drawer-wrapper">
      <span className="control-btn-wrap">
        <button
          type="button"
          className="icon-btn settings-gear-btn"
          onClick={() => setIsOpen((prev) => !prev)}
          aria-label={isOpen ? "Close settings" : "Open settings"}
          aria-expanded={isOpen}
          aria-describedby={tooltipOpen ? tooltipId : undefined}
          {...tooltipBind}
        >
          <GearIcon />
          <span className="icon-btn-touch-label">Settings</span>
        </button>
        {tooltipOpen && (
          <span role="tooltip" id={tooltipId} className="control-btn-tooltip">
            <strong>Settings</strong>
            <span>Sound, notification and volume preferences</span>
          </span>
        )}
      </span>

      {isOpen && (
        <>
          {/* A full-screen invisible button behind the popover - clicking
              anywhere outside it closes the popover. It's a <button> (not
              a plain <div onClick>) so it's keyboard/screen-reader
              friendly too, and gets tabIndex=-1 so Tab skips over it (the
              popover's own controls should be reached first). */}
          <button
            type="button"
            className="settings-drawer-backdrop"
            aria-label="Close settings"
            tabIndex={-1}
            onClick={() => setIsOpen(false)}
          />
          <div className="settings-drawer" role="dialog" aria-label="Settings">
            <div className="settings-drawer-header">
              <h2 className="settings-drawer-title">Settings</h2>
              <button
                type="button"
                className="settings-drawer-close"
                aria-label="Close settings"
                onClick={() => setIsOpen(false)}
              >
                &times;
              </button>
            </div>

            {/* A real animated switch (see .switch-* in App.css) instead
                of a plain checkbox - the visually-hidden <input> is still
                the actual, real form control; the track/thumb spans are
                just its decorative on/off display. */}
            <label className="settings-item">
              <input type="checkbox" className="switch-input" checked={soundEnabled} onChange={onToggleSound} />
              <span className="switch-track" aria-hidden="true">
                <span className="switch-thumb" />
              </span>
              Sound alerts
            </label>

            {/* Spoken alerts (see src/utils/voice.js) - off by default in
                the normal view, on by default in Driver mode (see
                AppView.jsx's voiceAlertsEnabled), and always subject to
                the Sound alerts switch above, same as every other sound. */}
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

            {/* 20-20-20 eye-strain break reminders (see src/utils/eyeBreak.js) -
                its own toggle since it's an independent cadence, not tied to
                sound/voice. The interval select only shows while this is on,
                same "only show what's relevant right now" idea as the
                notification-permission button above. */}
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
            {/* Some browsers (notably iOS Safari) don't support the
                Notification API at all - this spells that out so it's
                clear sound/vibration alerts still work fine without it. */}
            {notificationPermission === "unsupported" && (
              <p className="notice-text">
                Notifications aren't supported in this browser - sound and vibration alerts will
                still work.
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

            {/* This one stays a plain checkbox - it's a debug-only toggle,
                not a user-facing preference like the three switches
                above. */}
            <label className="settings-item">
              <input
                type="checkbox"
                checked={showPerformancePanel}
                onChange={onToggleShowPerformancePanel}
              />{" "}
              Show performance panel (debug)
            </label>
          </div>
        </>
      )}
    </div>
  );
}
