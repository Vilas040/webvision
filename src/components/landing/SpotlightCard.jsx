import { useRef } from "react";
import { isTouchDevice } from "../../utils/device.js";

// A card with a soft "spotlight" glow that follows the cursor - a
// radial-gradient glow layer (see .spotlight-card-glow in
// landing-features.css) positioned via two CSS custom properties,
// --x/--y, updated on pointer move. Writing them straight to the DOM
// node (rather than React state) avoids a re-render on every single
// mouse-move event - this is the same "CSS custom property carries a
// per-frame dynamic value" pattern already used elsewhere in this app
// (the fatigue bar's --fill-percent, the slide-to-start handle's
// --handle-offset), not a literal inline style.
//
// Desktop/mouse only: the pointermove handler bails out immediately on a
// touch device, and the glow layer itself only shows up at all under
// `@media (hover: hover)` in the CSS - both together mean this is fully
// inert (no listener overhead, nothing to see) on a phone or tablet.
export default function SpotlightCard({ className, children }) {
  const ref = useRef(null);

  function handlePointerMove(event) {
    if (isTouchDevice()) return;
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty("--x", `${event.clientX - rect.left}px`);
    el.style.setProperty("--y", `${event.clientY - rect.top}px`);
  }

  return (
    <div
      ref={ref}
      className={`spotlight-card${className ? ` ${className}` : ""}`}
      onPointerMove={handlePointerMove}
    >
      <div className="spotlight-card-glow" aria-hidden="true" />
      <div className="spotlight-card-content">{children}</div>
    </div>
  );
}
