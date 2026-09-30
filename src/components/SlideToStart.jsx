import { useEffect, useRef, useState } from "react";

// How far across the track (as a fraction, 0-1) the handle needs to reach
// before letting go counts as "completed" instead of "snap back".
const COMPLETE_THRESHOLD_RATIO = 0.9;

// A "slide to start" control: drag the round handle to the end of the
// track to call onComplete(). Works with mouse, touch, and pen all
// through the same code (the Pointer Events API unifies them), snaps back
// if released early, and is fully usable from the keyboard (Tab to focus,
// Enter/Space to activate immediately - no dragging required).
export default function SlideToStart({ onComplete }) {
  const trackRef = useRef(null);
  const handleRef = useRef(null);

  // How far (in pixels) the handle has been dragged from the start.
  const [offsetPx, setOffsetPx] = useState(0);
  // The farthest the handle is allowed to travel - the track's width
  // minus the handle's width. Measured from the real DOM elements (not
  // hardcoded) so this works at any screen size. Kept as STATE (not a
  // ref) so it can be read while rendering, to compute the fill bar's
  // width below - this project's lint rules don't allow reading a ref
  // during render.
  const [maxOffset, setMaxOffset] = useState(0);
  // True only while the pointer is actively down and moving. While true,
  // the handle's CSS transition is turned off so it tracks the pointer
  // with zero lag; once false, the transition comes back for a smooth
  // snap-back (or to settle in place).
  const [dragging, setDragging] = useState(false);
  // Where the drag started (the pointer's starting clientX) - only ever
  // read inside this same drag gesture's own event handlers, never during
  // render, so this can safely stay a plain ref.
  const dragStartXRef = useRef(0);

  // Measures the track/handle so we know how far the handle can travel.
  // Runs once on mount, and again whenever the track's size changes (e.g.
  // the window resizing, or a phone rotating) via ResizeObserver.
  useEffect(() => {
    const track = trackRef.current;
    const handle = handleRef.current;
    if (!track || !handle) return undefined;

    function measure() {
      setMaxOffset(Math.max(0, track.clientWidth - handle.clientWidth));
    }
    measure();

    const observer = new ResizeObserver(measure);
    observer.observe(track);
    return () => observer.disconnect();
  }, []);

  function handlePointerDown(event) {
    dragStartXRef.current = event.clientX;
    setDragging(true);
    // Pointer capture routes every further pointermove/pointerup for this
    // gesture to the handle, even if the finger/cursor drifts off it -
    // without this, dragging fast enough to "outrun" the small handle
    // would lose the gesture partway through.
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function handlePointerMove(event) {
    if (!dragging) return;
    const delta = event.clientX - dragStartXRef.current;
    setOffsetPx(Math.max(0, Math.min(delta, maxOffset)));
  }

  function handlePointerUp() {
    if (!dragging) return;
    setDragging(false);
    const reachedEnd = maxOffset > 0 && offsetPx >= maxOffset * COMPLETE_THRESHOLD_RATIO;
    if (reachedEnd) {
      onComplete();
    } else {
      // Released too early - snap back to the start. The transition is
      // active again now that dragging is false, so this animates.
      setOffsetPx(0);
    }
  }

  // Keyboard fallback: Enter/Space fully activates the control right
  // away, instead of trying to simulate a drag one key-press at a time -
  // this is the standard accessible way to operate a drag-style control
  // without a pointer.
  function handleKeyDown(event) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onComplete();
    }
  }

  const fillPercent = maxOffset > 0 ? (offsetPx / maxOffset) * 100 : 0;

  return (
    <div className="slide-to-start" role="group" aria-label="Slide to start">
      <div className="slide-to-start-track" ref={trackRef}>
        {/* Grows behind the handle as it's dragged, so progress is
            visible even before release. --fill-percent is a CSS custom
            property (not a literal style), same pattern already used for
            the fatigue bar's --fill-percent. */}
        <div className="slide-to-start-fill" style={{ "--fill-percent": `${fillPercent}%` }} />
        <span className="slide-to-start-label">Slide to enter &rarr;</span>
        <button
          type="button"
          ref={handleRef}
          className={dragging ? "slide-to-start-handle dragging" : "slide-to-start-handle"}
          style={{ "--handle-offset": `${offsetPx}px` }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onKeyDown={handleKeyDown}
          aria-label="Slide to enter the app"
        >
          &rarr;
        </button>
      </div>
    </div>
  );
}
