import { useEffect, useState } from "react";

// A tiny hook for elements that need to animate OUT before disappearing
// (used for the fatigue alert banner, and for the landing-page/app-view
// page transition). A plain `{condition && <div>}` can only animate IN -
// once `condition` goes false, React removes the element on the very next
// render, before any CSS transition/animation gets a chance to actually
// play. This hook keeps the element mounted for `exitDurationMs` longer,
// giving it time to run a "leaving" CSS animation first, and only then
// reports that it's safe to stop rendering it.
export function useDelayedUnmount(isOpen, exitDurationMs) {
  const [shouldRender, setShouldRender] = useState(isOpen);

  // One effect handles both directions, symmetrically: whenever isOpen
  // changes, schedule the matching state update via a timer (0ms for
  // "open now", exitDurationMs for "close after the animation"), and
  // clean up that timer if isOpen changes again before it fires. Routing
  // BOTH directions through a timer (rather than setting `shouldRender`
  // straight away for the "open" case) keeps this effect's cleanup
  // reliable - the open side used to be a same-render "adjust state
  // during render" shortcut, but that made the close side's stale timer
  // (scheduled back when this hook first mounted with isOpen=false) not
  // always get cancelled correctly when isOpen flipped true again. A
  // plain setTimeout+clearTimeout pair for both directions doesn't have
  // that problem, at the cost of "open" taking one extra tick (a few
  // milliseconds - not something anyone can actually perceive).
  useEffect(() => {
    if (isOpen) {
      const timeoutId = setTimeout(() => setShouldRender(true), 0);
      return () => clearTimeout(timeoutId);
    }
    const timeoutId = setTimeout(() => setShouldRender(false), exitDurationMs);
    return () => clearTimeout(timeoutId);
  }, [isOpen, exitDurationMs]);

  return shouldRender;
}
