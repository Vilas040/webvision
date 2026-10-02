import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { isTouchDevice } from "../../utils/device.js";
import { useDelayedUnmount } from "../../utils/useDelayedUnmount.js";

// Must match the hover card's own CSS exit animation duration (see
// .marquee-card's leaving state in landing-features.css) - same pattern
// MobileNav.jsx/SHEET_EXIT_MS uses for its portaled popover.
const CARD_EXIT_MS = 150;

// What the app actually detects, scrolling past in a slim, looping strip -
// each word shows a small hover/focus card with a short, plain-English
// explanation (see MarqueeCard below).
const DETECTED_SIGNALS = [
  { keyword: "Eye closure", title: "The 2-second rule", body: "Eyes shut for 2+ seconds trigger a microsleep alarm." },
  { keyword: "Blink rate", title: "Slow blinks, tired mind", body: "Blinks get longer and slower as drowsiness builds." },
  { keyword: "PERCLOS", title: "The drowsiness yardstick", body: "The share of time your eyes stay closed, a research-backed fatigue measure." },
  { keyword: "Yawning", title: "The early warning", body: "Repeated wide yawns often mean your alertness is fading." },
  { keyword: "Head nods", title: "Nodding off", body: "A slow drop of the head below its usual position flags dozing." },
];

// A stable, DOM-id-safe slug for each signal - used both as the React key
// and to link a real item to its own aria-describedby target.
function slugify(keyword) {
  return keyword.toLowerCase().replace(/[^a-z0-9]+/g, "-");
}

const CARD_MAX_WIDTH = 260;
const CARD_VIEWPORT_MARGIN = 12;
const CARD_WORD_GAP = 10;

// The hover/focus card itself - portaled to document.body (same technique
// as MobileNav.jsx) so it can render above/below the hovered word without
// ever affecting the marquee's own layout or its neighbors, and clamped
// inside the viewport. Only ever ONE of these is mounted at a time (the
// Marquee root below tracks a single `card` object), positioned from the
// active word's own getBoundingClientRect() - recomputed only when a new
// word becomes active (the marquee is paused for the whole time a card is
// showing, so the word's position doesn't move under it).
function MarqueeCard({ card, isOpen }) {
  const shouldRender = useDelayedUnmount(isOpen, CARD_EXIT_MS);
  if (!shouldRender || !card) return null;

  const { rect, title, body } = card;
  const left = Math.min(Math.max(rect.left + rect.width / 2, CARD_VIEWPORT_MARGIN + CARD_MAX_WIDTH / 2), window.innerWidth - CARD_VIEWPORT_MARGIN - CARD_MAX_WIDTH / 2);
  const wordCenter = rect.left + rect.width / 2;
  const arrowOffset = wordCenter - left; // how far the word's center sits from the (clamped) card's own center
  const spaceAbove = rect.top;
  const placeBelow = spaceAbove < 120; // not enough room above - flip below instead

  // Purely decorative (never given an id) - the ACTUAL accessible
  // description is the sr-only span rendered inside the word's own
  // button (see MarqueeWord), linked via aria-describedby. This card is
  // just that same text's visual presentation, so it's aria-hidden
  // rather than a second, competing description target.
  // "Above" anchors the card's BOTTOM edge at the word (via the `bottom`
  // property, growing upward from there) - anchoring with `top` instead
  // would position the card's TOP edge at that point, making the whole
  // card extend DOWNWARD through the word rather than sitting above it.
  const verticalStyle = placeBelow
    ? { top: rect.bottom + CARD_WORD_GAP }
    : { bottom: window.innerHeight - rect.top + CARD_WORD_GAP };

  return createPortal(
    <div
      className={`marquee-card${placeBelow ? " marquee-card-below" : " marquee-card-above"}${isOpen ? " is-open" : ""}`}
      style={{
        left,
        ...verticalStyle,
        maxWidth: CARD_MAX_WIDTH,
      }}
      aria-hidden="true"
    >
      <span className="marquee-card-arrow" style={{ "--arrow-offset": `${arrowOffset}px` }} />
      <p className="marquee-card-title">{title}</p>
      <p className="marquee-card-body">{body}</p>
    </div>,
    document.body,
  );
}

// One word in the strip. `interactive` is false for the duplicated loop
// copy that makes the scroll seamless (see Marquee below) - that copy is
// purely decorative, so it's a plain, aria-hidden, unfocusable span
// instead of a real button with its own screen-reader description.
function MarqueeWord({ signal, interactive, isActive, descId, onActivate, onDeactivate, onToggleTouch, registerRef }) {
  if (!interactive) {
    return <span className="marquee-word" aria-hidden="true" tabIndex={-1}>{signal.keyword}</span>;
  }

  return (
    <button
      type="button"
      ref={registerRef}
      className={isActive ? "marquee-word is-active" : "marquee-word"}
      aria-describedby={descId}
      onPointerEnter={(event) => event.pointerType !== "touch" && onActivate()}
      onPointerLeave={(event) => event.pointerType !== "touch" && onDeactivate()}
      onFocus={onActivate}
      onBlur={onDeactivate}
      onClick={onToggleTouch}
    >
      {signal.keyword}
      <span id={descId} className="sr-only">
        {signal.body}
      </span>
    </button>
  );
}

// A slim, continuously-scrolling strip of what WebVision watches for.
// Looping is done with a plain CSS animation (see .marquee-track in
// landing-features.css), not Framer Motion - a CSS `transform:
// translateX` keyframe that runs forever is cheaper than driving the
// same thing from JS, and it's transform-only either way.
//
// The seamless-loop trick: the track renders the same content TWICE side
// by side, then animates exactly one copy's width to the left - the
// instant it finishes, the second (identical) copy is sitting exactly
// where the first one started, so the loop point is invisible. The
// second copy is aria-hidden and unfocusable (a screen reader only needs
// to hear the list once, not twice, and a keyboard user should never be
// able to tab into an invisible duplicate).
export default function Marquee() {
  const rootRef = useRef(null);
  const buttonRefs = useRef(new Map());
  const [isTouch] = useState(() => isTouchDevice());
  // The currently active (hovered/focused/tapped) word's slug, or null.
  const [activeId, setActiveId] = useState(null);
  // The card's last-known content+position - kept around (not cleared)
  // while activeId goes back to null, so MarqueeCard still has something
  // to render during its 150ms fade-out instead of popping away instantly.
  const [card, setCard] = useState(null);

  useEffect(() => {
    if (activeId === null) return;
    const el = buttonRefs.current.get(activeId);
    const signal = DETECTED_SIGNALS.find((s) => slugify(s.keyword) === activeId);
    if (!el || !signal) return;
    setCard({ rect: el.getBoundingClientRect(), title: signal.title, body: signal.body });
  }, [activeId]);

  useEffect(() => {
    if (!isTouch || activeId === null) return undefined;
    // "Tapping elsewhere closes it" - any pointerdown outside the strip
    // clears whichever word is active.
    function handlePointerDown(event) {
      if (rootRef.current && !rootRef.current.contains(event.target)) {
        setActiveId(null);
      }
    }
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [isTouch, activeId]);

  function handleToggleTouch(id) {
    // On desktop, hover/focus already drives activeId - a click there is
    // just a normal focus event, nothing extra to do.
    if (!isTouch) return;
    setActiveId((current) => (current === id ? null : id));
  }

  // Focus/blur fire on touch too (tapping a button focuses it) - gating
  // these here (rather than in MarqueeWord) keeps a tap from racing with
  // itself: focus would set activeId, then the SAME tap's click handler
  // would immediately read that just-set value and toggle it back off,
  // flashing the card open-and-closed within one gesture. Touch relies on
  // handleToggleTouch alone.
  function activateFromFocus(id) {
    if (!isTouch) setActiveId(id);
  }
  function deactivateFromBlur(id) {
    if (!isTouch) setActiveId((current) => (current === id ? null : current));
  }

  function renderLap(interactive) {
    return DETECTED_SIGNALS.map((signal) => {
      const id = slugify(signal.keyword);
      const descId = `marquee-desc-${id}`;
      return (
        <span className="marquee-word-wrap" key={signal.keyword}>
          <MarqueeWord
            signal={signal}
            interactive={interactive}
            isActive={interactive && activeId === id}
            descId={descId}
            onActivate={() => activateFromFocus(id)}
            onDeactivate={() => deactivateFromBlur(id)}
            onToggleTouch={() => handleToggleTouch(id)}
            registerRef={interactive ? (el) => (el ? buttonRefs.current.set(id, el) : buttonRefs.current.delete(id)) : undefined}
          />
          <span className="marquee-separator" aria-hidden="true">
            ◆
          </span>
        </span>
      );
    });
  }

  return (
    <div
      ref={rootRef}
      className={activeId !== null ? "marquee has-active" : "marquee"}
      role="list"
      aria-label="What WebVision detects"
    >
      <div className="marquee-track">
        <div className="marquee-lap">{renderLap(true)}</div>
        <div className="marquee-lap" aria-hidden="true">{renderLap(false)}</div>
      </div>
      <MarqueeCard card={card} isOpen={activeId !== null} />
    </div>
  );
}
