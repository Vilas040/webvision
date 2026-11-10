import { useEffect, useRef, useState } from "react";
import { useDelayedUnmount } from "../../utils/useDelayedUnmount.js";
import { AlertTriangleIcon, MoonIcon, StopIcon } from "../icons/Icons.jsx";

// How long a Mild-fatigue toast stays up before dismissing itself, even
// if the underlying fatigue state is still "Mild" - this is a purely
// presentational "how long should the toast stay visible" choice, not
// part of the cooldown/sound/vibration alert-triggering logic in
// AppView's detectFrame, which keeps working completely unaware of this.
const MILD_AUTO_DISMISS_MS = 6000;

// The ONE place a fatigue alert ever shows anywhere on the page - a
// full-width banner above the camera frame (not an overlay inside it, so
// its message has real room instead of fighting the video's own corner
// buttons for space). `alertBannerOpen` and `lastAlertContent` are
// computed in AppView.jsx exactly as before (the "is there currently an
// alert, and what was it last showing" logic is untouched) - this
// component owns its OWN exit-animation timing (reusing the same
// useDelayedUnmount hook AppView uses elsewhere) so it can also animate
// out for the two NEW ways a toast can disappear here - the Mild
// auto-dismiss timer, and a manual Dismiss click - not just the original
// "fatigue state changed back to Alert" case.
//
// Each state gets one fixed, specific message instead of the old rotating
// generic break suggestion (which could show 20-20-20 eye-strain advice
// under a MICROSLEEP alert - the actual bug report this fixes). That
// rotation (createBreakSuggestionRotator, alerts.js) still exists and
// still drives other things (the Mild one-shot chime's timing) - this
// component just no longer reads its text.
export default function AlertToast({
  alertBannerOpen,
  lastAlertContent,
  recovered = false,
  onDismiss,
  onSnooze,
  snoozeSecondsLeft,
  onSilence,
  alarmRinging,
}) {
  const [dismissed, setDismissed] = useState(false);
  // Remembers the state+microsleep "signature" of the episode we've
  // already reset `dismissed`/started a timer for, so re-renders during
  // the SAME ongoing episode don't keep restarting the auto-dismiss
  // clock - only a genuinely NEW episode (or relapse from recovery) does.
  const seenEpisodeRef = useRef(null);
  const prevRecoveredRef = useRef(recovered);

  // Cache last displayed alert content while open so the 250ms fly-out
  // animation never reverts to active crimson copy during exit frames.
  const [displayState, setDisplayState] = useState(() => ({
    state: lastAlertContent.state,
    microsleep: lastAlertContent.microsleep,
    recovered,
  }));
  if (
    alertBannerOpen &&
    (lastAlertContent.state !== displayState.state ||
      lastAlertContent.microsleep !== displayState.microsleep ||
      recovered !== displayState.recovered)
  ) {
    setDisplayState({
      state: lastAlertContent.state,
      microsleep: lastAlertContent.microsleep,
      recovered,
    });
  }

  useEffect(() => {
    if (!alertBannerOpen) {
      // The alert closed (state returned to Alert) - clear the "seen"
      // marker so the NEXT episode, even if it's the same state again,
      // is treated as fresh rather than being skipped as "already
      // handled".
      seenEpisodeRef.current = null;
      prevRecoveredRef.current = false;
      return undefined;
    }

    const wasRecovered = prevRecoveredRef.current;
    prevRecoveredRef.current = recovered;

    const episodeKey = `${lastAlertContent.state}|${lastAlertContent.microsleep}`;
    const isRelapse = wasRecovered && !recovered;
    if (seenEpisodeRef.current === episodeKey && !isRelapse) return undefined;
    seenEpisodeRef.current = episodeKey;
    setDismissed(false);

    if (lastAlertContent.state === "Mild fatigue") {
      const timeoutId = setTimeout(() => setDismissed(true), MILD_AUTO_DISMISS_MS);
      return () => clearTimeout(timeoutId);
    }
    return undefined;
  }, [alertBannerOpen, lastAlertContent.state, lastAlertContent.microsleep, recovered]);

  // The toast should actually be showing only while the alert is open
  // AND it hasn't been dismissed (by the timer or the button below).
  const reallyOpen = alertBannerOpen && !dismissed;
  const shouldRender = useDelayedUnmount(reallyOpen, 350);
  if (!shouldRender) return null;

  const isRecovered = Boolean(displayState.recovered);
  const isHigh = displayState.state === "High fatigue";
  const isMicrosleep = isHigh && displayState.microsleep;

  const title = isRecovered
    ? "You fell asleep"
    : isMicrosleep
    ? "Microsleep detected"
    : isHigh
    ? "High fatigue"
    : "Early signs of fatigue";
  const message = isRecovered
    ? "Microsleep >2s — pause & rest."
    : isMicrosleep
    ? "Eyes closed >2s — rest now."
    : isHigh
    ? "Take a proper break before continuing."
    : "Consider a short break soon.";

  const variantClass = isRecovered
    ? "alert-toast-recovered"
    : (isHigh ? "alert-toast-high" : "alert-toast-mild") + (isMicrosleep ? " alert-toast-microsleep" : "");

  const showSilenceButton = isHigh && (!isRecovered || alarmRinging);

  return (
    <div
      className={"alert-toast " + variantClass + " " + (reallyOpen ? "alert-toast-enter" : "alert-toast-leaving")}
      role={isRecovered ? "status" : "alert"}
    >
      <div className="alert-toast-icon-wrap">
        <AlertTriangleIcon className="alert-toast-icon" />
      </div>
      <div className="alert-toast-body">
        <p className="alert-toast-title">{title}</p>
        <p className="alert-toast-message">{message}</p>
      </div>
      <div className="alert-toast-actions">
        {/* High fatigue/microsleep's sound is now a continuous alarm (see
            utils/alarmController.js) - hidden once awake & alarm stopped
            so recovered mobile toasts have full room for the text. */}
        {showSilenceButton && (
          <button type="button" className="alert-toast-silence" onClick={onSilence} disabled={!alarmRinging}>
            <StopIcon />
            <span>Silence</span>
          </button>
        )}
        <button
          type="button"
          className="alert-toast-btn"
          onClick={onSnooze}
          disabled={snoozeSecondsLeft > 0}
          title={snoozeSecondsLeft > 0 ? `Snoozed (${snoozeSecondsLeft}s)` : "Snooze 5 minutes"}
          aria-label={snoozeSecondsLeft > 0 ? `Snoozed (${snoozeSecondsLeft}s)` : "Snooze 5 minutes"}
        >
          <MoonIcon />
          <span className="sr-only">{snoozeSecondsLeft > 0 ? `Snoozed (${snoozeSecondsLeft}s)` : "Snooze 5 minutes"}</span>
        </button>
        <button
          type="button"
          className="alert-toast-dismiss"
          onClick={() => {
            setDismissed(true);
            onDismiss?.();
          }}
        >
          Dismiss
        </button>
      </div>
    </div>
  );
}
