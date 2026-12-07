import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { SteeringWheelIcon, UserIcon } from "../../icons/Icons.jsx";
import { useBodyScrollLock } from "../../../hooks/useBodyScrollLock.js";

// Modal dialog presented before entering Driver mode.
// Supports both fresh setup from landing/navigation and seamless mid-session
// switching when monitoring is already active (via isMidSession).
// Automatically avoids auto-focusing on mobile/touch devices to prevent
// virtual keyboard popups and mobile Safari/Chrome auto-zoom traps.
const TRIP_TYPES = [
  { id: "Commute", label: "Commute" },
  { id: "Highway", label: "Highway" },
  { id: "Ride", label: "Ride" },
  { id: "Commercial", label: "Commercial" },
  { id: "Other", label: "Other" },
];

export const DRIVER_NAME_STORAGE_KEY = "webvision_driver_name";
export const TRIP_TYPE_STORAGE_KEY = "webvision_trip_type";

export default function DriverSetupModal({
  open,
  initialDriverName = "",
  initialTripType = "Commute",
  isMidSession = false,
  onStart,
  onCancel,
}) {
  useBodyScrollLock(open);
  const [driverName, setDriverName] = useState(() => {
    if (initialDriverName) return initialDriverName;
    try {
      return localStorage.getItem(DRIVER_NAME_STORAGE_KEY) || "";
    } catch {
      return "";
    }
  });

  const [tripType, setTripType] = useState(() => {
    if (initialTripType) return initialTripType;
    try {
      return localStorage.getItem(TRIP_TYPE_STORAGE_KEY) || "Commute";
    } catch {
      return "Commute";
    }
  });

  const inputRef = useRef(null);

  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open && initialDriverName && !driverName) {
      setDriverName(initialDriverName);
    }
  }

  useEffect(() => {
    if (open) {
      // Focus the input when opened - only on desktop pointer devices!
      // On mobile/touch devices, auto-focusing on mount forces the virtual
      // keyboard to pop up immediately and causes iOS/Android to auto-zoom.
      const isTouch = typeof window !== "undefined" && (window.matchMedia("(pointer: coarse)").matches || "ontouchstart" in window);
      if (!isTouch) {
        setTimeout(() => {
          inputRef.current?.focus();
          inputRef.current?.select();
        }, 50);
      }
    }
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    function handleKeyDown(e) {
      if (e.key === "Escape") {
        onCancel?.();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onCancel]);

  if (!open) return null;

  function handleSubmit(e) {
    e.preventDefault();
    const resolvedName = driverName.trim() || "Driver";
    try {
      localStorage.setItem(DRIVER_NAME_STORAGE_KEY, resolvedName);
      localStorage.setItem(TRIP_TYPE_STORAGE_KEY, tripType);
    } catch {
      // Storage unavailable, ignore
    }
    onStart({ driverName: resolvedName, tripType });
  }

  return createPortal(
    <div className="driver-setup-portal" role="presentation">
      <button
        type="button"
        className="driver-setup-backdrop"
        aria-label="Close setup modal"
        tabIndex={-1}
        onClick={onCancel}
      />
      <div
        className="driver-setup-modal driver-hud"
        role="dialog"
        aria-labelledby="driver-setup-title"
        aria-describedby="driver-setup-desc"
      >
        <div className="driver-setup-header">
          <div className="driver-setup-badge-row">
            <span className="driver-setup-tag driver-setup-tag-prototype">
              <span className="driver-setup-tag-dot" aria-hidden="true" />
              Experimental Prototype
            </span>
          </div>
          <div className="driver-setup-title-row">
            <div className="driver-setup-icon-bubble">
              <SteeringWheelIcon className="driver-setup-wheel-icon" />
            </div>
            <div>
              <h2 id="driver-setup-title" className="driver-setup-title">
                {isMidSession ? "Switch to Driver Mode" : "Driver Mode Setup"}
              </h2>
              <p id="driver-setup-desc" className="driver-setup-subtitle">
                {isMidSession
                  ? "Active session & calibration continue without interruption"
                  : "Personalize your in-car drowsiness monitoring session"}
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="driver-setup-form">
          <div className="driver-setup-field">
            <label htmlFor="driver-name-input" className="driver-setup-label">
              Driver Name
            </label>
            <div className="driver-setup-input-wrap">
              <UserIcon className="driver-setup-input-icon" />
              <input
                ref={inputRef}
                id="driver-name-input"
                type="text"
                className="driver-setup-input"
                placeholder="Enter driver name (e.g. Alex)"
                value={driverName}
                onChange={(e) => setDriverName(e.target.value)}
                maxLength={40}
                autoComplete="name"
                inputMode="text"
              />
            </div>
          </div>

          <div className="driver-setup-field">
            <label className="driver-setup-label">Trip Type (Optional)</label>
            <div className="driver-setup-chips" role="radiogroup" aria-label="Trip type selection">
              {TRIP_TYPES.map((chip) => {
                const isSelected = tripType === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    className={`driver-setup-chip${isSelected ? " driver-setup-chip-selected" : ""}`}
                    onClick={() => setTripType(chip.id)}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="driver-setup-notice">
            <p className="driver-setup-notice-text">
              {isMidSession ? (
                <>
                  <strong>Session Active:</strong> Camera detection and baseline calibration carry over seamlessly into Driver Mode.
                </>
              ) : (
                <>
                  <strong>Notice:</strong> WebVision Driver Mode is an assistive research prototype and demonstration, not a certified automotive safety product. Always keep your eyes on the road and mount your device before moving.
                </>
              )}
            </p>
          </div>

          <div className="driver-setup-actions">
            <button
              type="button"
              className="btn btn-secondary driver-setup-btn-cancel"
              onClick={onCancel}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary driver-setup-btn-start"
            >
              {isMidSession ? "Switch to Driver HUD →" : "Start Drive →"}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
