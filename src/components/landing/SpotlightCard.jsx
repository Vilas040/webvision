import { useSpotlightGlow } from "../../hooks/useSpotlightGlow.js";

// A card with a soft "spotlight" glow that follows the cursor - a
// radial-gradient glow layer (see .spotlight-card-glow in
// landing-features.css) positioned via two CSS custom properties,
// --x/--y, updated on pointer move (see useSpotlightGlow.js - the same
// hook PrivacyCounter.jsx reuses for its own, differently-laid-out card).
//
// Desktop/mouse only: the pointermove handler bails out immediately on a
// touch device, and the glow layer itself only shows up at all under
// `@media (hover: hover)` in the CSS - both together mean this is fully
// inert (no listener overhead, nothing to see) on a phone or tablet.
export default function SpotlightCard({ className, children }) {
  const { ref, handlePointerMove } = useSpotlightGlow();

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
