import { describe, it, expect } from "vitest";
import { MICROSLEEP_ACTIVE_HOLD_MS, ALERT_RECOVERY_HOLD_MS } from "./alerts.js";
import { resolveAttentionTransition, resolveFatigueBannerPresentation } from "./alertRecovery.js";

describe("alert hold timing constants", () => {
  it("holds main microsleep alert for 2000ms and post-recovery notice for 4000ms", () => {
    expect(MICROSLEEP_ACTIVE_HOLD_MS).toBe(2000);
    expect(ALERT_RECOVERY_HOLD_MS).toBe(4000);
  });
});

describe("resolveAttentionTransition", () => {
  it("opens active distracted banner and cancels any pending recovery timer", () => {
    const res = resolveAttentionTransition({
      currentType: "distracted",
      result: { justEnteredDistracted: true, justEnteredAway: false, justExited: false },
    });
    expect(res).toEqual({
      nextType: "distracted",
      nextRecovered: false,
      startRecoveryTimer: false,
      cancelRecoveryTimer: true,
    });
  });

  it("opens active away banner when not snoozed or blocked", () => {
    const res = resolveAttentionTransition({
      currentType: null,
      result: { justEnteredDistracted: false, justEnteredAway: true, justExited: false },
    });
    expect(res).toEqual({
      nextType: "away",
      nextRecovered: false,
      startRecoveryTimer: false,
      cancelRecoveryTimer: true,
    });
  });

  it("suppresses new attention banner while snoozed or fatigue toast occupies slot", () => {
    expect(
      resolveAttentionTransition({
        currentType: null,
        result: { justEnteredDistracted: true, justEnteredAway: false, justExited: false },
        isSnoozed: true,
      })
    ).toBeNull();

    expect(
      resolveAttentionTransition({
        currentType: null,
        result: { justEnteredAway: true, justEnteredDistracted: false, justExited: false },
        fatigueBannerOpen: true,
      })
    ).toBeNull();
  });

  it("transitions active distracted/away to recovered phase instead of clearing immediately on exit", () => {
    expect(
      resolveAttentionTransition({
        currentType: "distracted",
        result: { justEnteredDistracted: false, justEnteredAway: false, justExited: true },
      })
    ).toEqual({
      nextType: "distracted",
      nextRecovered: true,
      startRecoveryTimer: true,
      cancelRecoveryTimer: false,
    });

    expect(
      resolveAttentionTransition({
        currentType: "away",
        result: { justEnteredDistracted: false, justEnteredAway: false, justExited: true },
      })
    ).toEqual({
      nextType: "away",
      nextRecovered: true,
      startRecoveryTimer: true,
      cancelRecoveryTimer: false,
    });
  });

  it("does not pop up a recovered banner on exit if the toast was already dismissed (currentType === null)", () => {
    expect(
      resolveAttentionTransition({
        currentType: null,
        result: { justEnteredDistracted: false, justEnteredAway: false, justExited: true },
      })
    ).toEqual({
      nextType: null,
      nextRecovered: false,
      startRecoveryTimer: false,
      cancelRecoveryTimer: true,
    });
  });

  it("clears rather than lingering when eye break claims the slot", () => {
    expect(
      resolveAttentionTransition({
        currentType: "distracted",
        result: { justEnteredDistracted: false, justEnteredAway: false, justExited: true },
        eyeBreakActive: true,
      })
    ).toEqual({
      nextType: null,
      nextRecovered: false,
      startRecoveryTimer: false,
      cancelRecoveryTimer: true,
    });
  });
});

describe("resolveFatigueBannerPresentation", () => {
  it("keeps main microsleep alert active right after eyes open during the active hold phase", () => {
    const res = resolveFatigueBannerPresentation({
      calibrationStatus: "done",
      fatigueState: "Alert",
      lastAlertContent: { state: "High fatigue", microsleep: true },
      microsleepHoldPhase: "active",
    });
    expect(res).toEqual({
      open: true,
      content: { state: "High fatigue", microsleep: true },
      recovered: false,
    });
  });

  it("keeps active hold locked on microsleep even if intermediate score reads Mild fatigue", () => {
    const res = resolveFatigueBannerPresentation({
      calibrationStatus: "done",
      fatigueState: "Mild fatigue",
      lastAlertContent: { state: "Mild fatigue", microsleep: false },
      microsleepHoldPhase: "active",
    });
    expect(res).toEqual({
      open: true,
      content: { state: "High fatigue", microsleep: true },
      recovered: false,
    });
  });

  it("keeps microsleep banner open in recovered state when live state dropped straight back to Alert", () => {
    const res = resolveFatigueBannerPresentation({
      calibrationStatus: "done",
      fatigueState: "Alert",
      lastAlertContent: { state: "High fatigue", microsleep: true },
      microsleepHoldPhase: "recovered",
    });
    expect(res).toEqual({
      open: true,
      content: { state: "High fatigue", microsleep: true },
      recovered: true,
    });
  });

  it("holds microsleep recovered notice even if intermediate score reads Mild fatigue during the recovery window", () => {
    const res = resolveFatigueBannerPresentation({
      calibrationStatus: "done",
      fatigueState: "Mild fatigue",
      lastAlertContent: { state: "Mild fatigue", microsleep: false },
      microsleepHoldPhase: "recovered",
    });
    expect(res).toEqual({
      open: true,
      content: { state: "High fatigue", microsleep: true },
      recovered: true,
    });
  });

  it("yields to genuine High fatigue if score/episode returns High fatigue during recovered phase", () => {
    const res = resolveFatigueBannerPresentation({
      calibrationStatus: "done",
      fatigueState: "High fatigue",
      lastAlertContent: { state: "High fatigue", microsleep: false },
      microsleepHoldPhase: "recovered",
    });
    expect(res).toEqual({
      open: true,
      content: { state: "High fatigue", microsleep: false },
      recovered: false,
    });
  });

  it("never holds banners before calibration is finished", () => {
    for (const phase of ["active", "recovered"]) {
      const res = resolveFatigueBannerPresentation({
        calibrationStatus: "running",
        fatigueState: "Alert",
        lastAlertContent: { state: "High fatigue", microsleep: true },
        microsleepHoldPhase: phase,
      });
      expect(res.open).toBe(false);
      expect(res.recovered).toBe(false);
    }
  });

  it("falls back cleanly to standard shouldShowAlertBanner behavior once recovery hold ends", () => {
    expect(
      resolveFatigueBannerPresentation({
        calibrationStatus: "done",
        fatigueState: "Alert",
        lastAlertContent: { state: "High fatigue", microsleep: true },
        microsleepHoldPhase: null,
      })
    ).toEqual({
      open: false,
      content: { state: "High fatigue", microsleep: true },
      recovered: false,
    });

    expect(
      resolveFatigueBannerPresentation({
        calibrationStatus: "done",
        fatigueState: "Mild fatigue",
        lastAlertContent: { state: "Mild fatigue", microsleep: false },
        microsleepHoldPhase: null,
      })
    ).toEqual({
      open: true,
      content: { state: "Mild fatigue", microsleep: false },
      recovered: false,
    });
  });
});

