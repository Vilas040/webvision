import { useId } from "react";
import { useTooltip } from "./useTooltip.js";

// One icon button in the control bar, with a custom tooltip (label + short
// description, shown above the button ~100ms after hover/focus, dismissed
// with Escape) and a permanent text label shown instead on touch devices
// (see .icon-btn-touch-label's `@media (hover: none)` rule in
// live-layout.css - CSS decides which of the two applies, no device
// detection in JS needed). `active` highlights the button (used for
// Analytics, to show its panel is open); `danger` tints it for a
// destructive action (Turn off camera).
export default function ControlButton({ icon: Icon, label, description, onClick, danger, active }) {
  const { open, bind } = useTooltip();
  const tooltipId = useId();

  const className = [
    "icon-btn",
    danger && "icon-btn-danger",
    active && "icon-btn-active",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <span className="control-btn-wrap">
      <button
        type="button"
        className={className}
        onClick={onClick}
        aria-label={label}
        aria-pressed={active}
        aria-describedby={open ? tooltipId : undefined}
        {...bind}
      >
        <Icon />
        <span className="icon-btn-touch-label">{label}</span>
      </button>
      {open && (
        <span role="tooltip" id={tooltipId} className="control-btn-tooltip">
          <strong>{label}</strong>
          <span>{description}</span>
        </span>
      )}
    </span>
  );
}
