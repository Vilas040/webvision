import { useRef } from "react";
import { isTouchDevice } from "../utils/device.js";

// Shared cursor-spotlight pointer tracking - used by SpotlightCard.jsx (the
// bento feature cards, the "how it works" steps) AND PrivacyCounter.jsx,
// which wants the same glow but can't use SpotlightCard's own content
// wrapper (its centered layout doesn't fit that wrapper's flex-start
// column). Writes --x/--y straight to the DOM node instead of React state
// so the glow follows the cursor without a re-render on every mousemove.
//
// Desktop/mouse only: bails out immediately on a touch device, same as the
// glow layer itself only showing up under `@media (hover: hover)` in CSS.
export function useSpotlightGlow() {
  const ref = useRef(null);

  function handlePointerMove(event) {
    if (isTouchDevice()) return;
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty("--x", `${event.clientX - rect.left}px`);
    el.style.setProperty("--y", `${event.clientY - rect.top}px`);
  }

  return { ref, handlePointerMove };
}
