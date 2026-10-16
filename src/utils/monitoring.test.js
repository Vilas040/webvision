// Unit tests for monitoring.js - the shared "is calibration done" gate used
// everywhere a fatigue score/state/PERCLOS/microsleep/alert must not run or
// display before calibration finishes. Encodes the exact bug this guards
// against: a score of 54/Mild and an alert banner showing while the panel
// still says "Calibrate to start monitoring".
import { describe, it, expect } from "vitest";
import { isMonitoringActive, shouldShowAlertBanner } from "./monitoring.js";

describe("isMonitoringActive", () => {
  it("is false before calibration has started", () => {
    expect(isMonitoringActive("idle")).toBe(false);
  });

  it("is false while calibration is still running", () => {
    expect(isMonitoringActive("running")).toBe(false);
  });

  it("is false for an unset/unknown status", () => {
    expect(isMonitoringActive(undefined)).toBe(false);
    expect(isMonitoringActive(null)).toBe(false);
  });

  it("is true only once calibration is done", () => {
    expect(isMonitoringActive("done")).toBe(true);
  });
});

describe("shouldShowAlertBanner", () => {
  it("never shows the banner before calibration is done, even with a non-Alert fatigue state", () => {
    expect(shouldShowAlertBanner({ calibrationStatus: "idle", fatigueState: "Mild fatigue" })).toBe(false);
    expect(shouldShowAlertBanner({ calibrationStatus: "running", fatigueState: "High fatigue" })).toBe(false);
  });

  it("never shows the banner with no fatigue state yet, even once calibration is done", () => {
    expect(shouldShowAlertBanner({ calibrationStatus: "done", fatigueState: null })).toBe(false);
    expect(shouldShowAlertBanner({ calibrationStatus: "done", fatigueState: undefined })).toBe(false);
  });

  it("stays closed while the state is Alert", () => {
    expect(shouldShowAlertBanner({ calibrationStatus: "done", fatigueState: "Alert" })).toBe(false);
  });

  it("opens only once calibration is done AND the state is a real non-Alert state", () => {
    expect(shouldShowAlertBanner({ calibrationStatus: "done", fatigueState: "Mild fatigue" })).toBe(true);
    expect(shouldShowAlertBanner({ calibrationStatus: "done", fatigueState: "High fatigue" })).toBe(true);
  });
});
