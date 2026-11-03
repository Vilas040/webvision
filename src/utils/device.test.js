import { describe, it, expect } from "vitest";
import {
  getCameraConstraints,
  getFallbackCameraConstraints,
  getCameraErrorMessage,
  isPermissionDeniedError,
} from "./device.js";

describe("device camera constraints & error messages", () => {
  it("returns simple user-facing constraints as primary", () => {
    const constraints = getCameraConstraints();
    expect(constraints).toEqual({
      video: { facingMode: "user" },
      audio: false,
    });
  });

  it("returns simple fallback constraints { video: true }", () => {
    const fallback = getFallbackCameraConstraints();
    expect(fallback).toEqual({
      video: true,
    });
  });

  it("handles insecure context error", () => {
    const msg = getCameraErrorMessage({ name: "insecure" });
    expect(msg).toContain("HTTPS");
  });

  it("handles SecurityError as insecure context", () => {
    const msg = getCameraErrorMessage({ name: "SecurityError" });
    expect(msg).toContain("HTTPS");
  });

  it("handles NotAllowedError (permission denied)", () => {
    const err = { name: "NotAllowedError" };
    expect(isPermissionDeniedError(err)).toBe(true);
    const msg = getCameraErrorMessage(err);
    expect(msg.toLowerCase()).toContain("denied");
  });

  it("handles NotFoundError (no device found)", () => {
    const err = { name: "NotFoundError" };
    const msg = getCameraErrorMessage(err);
    expect(msg.toLowerCase()).toContain("no camera was found");
  });

  it("handles DevicesNotFoundError as NotFoundError", () => {
    const err = { name: "DevicesNotFoundError" };
    const msg = getCameraErrorMessage(err);
    expect(msg.toLowerCase()).toContain("no camera was found");
  });

  it("handles NotReadableError (camera in use)", () => {
    const err = { name: "NotReadableError" };
    const msg = getCameraErrorMessage(err);
    expect(msg.toLowerCase()).toContain("already in use");
  });

  it("handles TrackStartError as NotReadableError", () => {
    const err = { name: "TrackStartError" };
    const msg = getCameraErrorMessage(err);
    expect(msg.toLowerCase()).toContain("already in use");
  });

  it("handles OverconstrainedError (constraints cannot be satisfied)", () => {
    const err = { name: "OverconstrainedError" };
    const msg = getCameraErrorMessage(err);
    expect(msg.toLowerCase()).toContain("cannot be satisfied");
  });

  it("handles ConstraintNotSatisfiedError", () => {
    const err = { name: "ConstraintNotSatisfiedError" };
    const msg = getCameraErrorMessage(err);
    expect(msg.toLowerCase()).toContain("cannot be satisfied");
  });

  it("handles unknown generic error with fallback", () => {
    const err = { name: "CustomError", message: "Hardware failure" };
    const msg = getCameraErrorMessage(err);
    expect(msg).toContain("Hardware failure");
  });
});

