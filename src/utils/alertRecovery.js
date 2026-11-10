import { shouldShowAlertBanner } from "./monitoring.js";

// Pure, framework-free presentation helpers for post-recovery alert lingers
// (Distracted, Away, and Microsleep). Keeps the underlying physiological
// fatigue/attention detectors real-time while allowing the active microsleep
// alert to linger briefly after eyes open (`MICROSLEEP_ACTIVE_HOLD_MS`) and the
// calm post-recovery notice to stay visible (`ALERT_RECOVERY_HOLD_MS`).

// Resolves what the attention banner should become on a distraction-detector
// transition.
// - Entering distracted/away: opens active presentation (`recovered: false`)
//   unless snoozed or obscured by an active fatigue banner/eye break.
// - Exiting back to focused: if an alert banner was actively visible (not
//   already dismissed) and isn't superseded by a fatigue alert, switches to
//   past-tense recovery presentation (`recovered: true`) instead of clearing in 0ms.
export function resolveAttentionTransition({
  currentType,
  result,
  isSnoozed = false,
  fatigueBannerOpen = false,
  eyeBreakActive = false,
}) {
  if (eyeBreakActive) {
    return { nextType: null, nextRecovered: false, startRecoveryTimer: false, cancelRecoveryTimer: true };
  }

  if (result.justEnteredDistracted || result.justEnteredAway) {
    const type = result.justEnteredAway ? "away" : "distracted";
    if (!isSnoozed && !fatigueBannerOpen) {
      return {
        nextType: type,
        nextRecovered: false,
        startRecoveryTimer: false,
        cancelRecoveryTimer: true,
      };
    }
    return null;
  }

  if (result.justExited) {
    if (currentType !== null && !fatigueBannerOpen) {
      return {
        nextType: currentType,
        nextRecovered: true,
        startRecoveryTimer: true,
        cancelRecoveryTimer: false,
      };
    }
    return {
      nextType: null,
      nextRecovered: false,
      startRecoveryTimer: false,
      cancelRecoveryTimer: true,
    };
  }

  return null;
}

// Resolves what the fatigue/microsleep toast & Drive Mode banner should show
// right now.
// - `microsleepHoldPhase === "active"`: keeps the crimson "Microsleep detected"
//   main alert visible for MICROSLEEP_ACTIVE_HOLD_MS after eyes open so a
//   waking user sees the active alert even after live `fatigueState` drops.
// - `microsleepHoldPhase === "recovered"`: transitions to the calm post-recovery
//   "You fell asleep" confirmation for ALERT_RECOVERY_HOLD_MS (unless live
//   `fatigueState` climbed back to "High fatigue" from score/another episode).
export function resolveFatigueBannerPresentation({
  calibrationStatus,
  fatigueState,
  lastAlertContent,
  microsleepHoldPhase = null,
}) {
  if (calibrationStatus === "done") {
    if (microsleepHoldPhase === "active") {
      return {
        open: true,
        content: { state: "High fatigue", microsleep: true },
        recovered: false,
      };
    }

    if (microsleepHoldPhase === "recovered" && fatigueState !== "High fatigue") {
      return {
        open: true,
        content: { state: "High fatigue", microsleep: true },
        recovered: true,
      };
    }
  }

  const open = shouldShowAlertBanner({ calibrationStatus, fatigueState });
  return {
    open,
    content: lastAlertContent,
    recovered: false,
  };
}

