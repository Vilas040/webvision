import { useEffect, useRef, useState } from "react";

// A small, instant-ish custom tooltip: shown ~100ms after hover/focus
// (fast enough to feel immediate, slow enough that moving the mouse across
// several buttons doesn't flash one tooltip per button), hidden on mouse
// leave/blur, and dismissible with Escape while open. Shared by
// ControlButton.jsx and SettingsDrawer.jsx's own gear button, so both get
// the same tooltip behavior without duplicating the timer/Escape logic.
const SHOW_DELAY_MS = 100;

export function useTooltip() {
  const [open, setOpen] = useState(false);
  const timeoutRef = useRef(null);

  function show() {
    clearTimeout(timeoutRef.current);
    timeoutRef.current = setTimeout(() => setOpen(true), SHOW_DELAY_MS);
  }
  function hide() {
    clearTimeout(timeoutRef.current);
    setOpen(false);
  }

  // Escape closes it - only listening while actually open, same pattern
  // SettingsDrawer's own popover already uses for the same reason.
  useEffect(() => {
    if (!open) return undefined;
    function handleKeyDown(event) {
      if (event.key === "Escape") hide();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open]);

  // Clears a pending show-timer if the component unmounts mid-delay.
  useEffect(() => () => clearTimeout(timeoutRef.current), []);

  return {
    open,
    bind: {
      onMouseEnter: show,
      onMouseLeave: hide,
      onFocus: show,
      onBlur: hide,
    },
  };
}
