import { useEffect, useRef, useState } from "react";
import { isTouchDevice } from "../../utils/device.js";

// What the app actually detects, scrolling past in a slim, looping strip -
// each keyword flips up (see .marquee-item-flip in landing-features.css)
// to reveal a short, plain-English meaning on hover, keyboard focus, or
// (on touch) a tap.
const DETECTED_SIGNALS = [
  { keyword: "Eye closure", meaning: "Eyes held shut longer than a normal blink" },
  { keyword: "Blink rate", meaning: "How many times you blink each minute" },
  { keyword: "PERCLOS", meaning: "Share of the last minute your eyes were closed" },
  { keyword: "Yawning", meaning: "Mouth held wide open, a classic sign of tiredness" },
  { keyword: "Head nods", meaning: "Your head dropping forward from its normal position" },
];

// A stable, DOM-id-safe slug for each signal - used both as the React key
// and to link a real item to its own aria-describedby target.
function slugify(keyword) {
  return keyword.toLowerCase().replace(/[^a-z0-9]+/g, "-");
}

// One flip cell. Two faces (the keyword, then its meaning) are mounted on
// an invisible "prism" (.marquee-item-flip) that rotates around rotateX -
// see the flip rules in landing-features.css.
//
// `interactive` is false for the duplicated loop copy that makes the
// scroll seamless (see Marquee below) - that copy is purely decorative,
// so it's a plain, aria-hidden, unfocusable div instead of a real button
// with its own screen-reader description.
function MarqueeItem({ signal, interactive, isOpen, onToggle }) {
  if (!interactive) {
    return (
      <div className="marquee-item" aria-hidden="true" tabIndex={-1}>
        <div className="marquee-item-flip">
          <span className="marquee-item-face marquee-item-face-front">{signal.keyword}</span>
          <span className="marquee-item-face marquee-item-face-back">{signal.meaning}</span>
        </div>
      </div>
    );
  }

  const descId = `marquee-desc-${slugify(signal.keyword)}`;

  return (
    <button
      type="button"
      className={isOpen ? "marquee-item is-open" : "marquee-item"}
      aria-describedby={descId}
      onClick={() => onToggle(slugify(signal.keyword))}
    >
      <span className="marquee-item-flip">
        <span className="marquee-item-face marquee-item-face-front">{signal.keyword}</span>
        {/* The decorative visual twin of the description below - hidden
            from the accessibility tree so a screen reader hears the
            meaning exactly once (via aria-describedby), not twice. */}
        <span className="marquee-item-face marquee-item-face-back" aria-hidden="true">
          {signal.meaning}
        </span>
      </span>
      <span id={descId} className="sr-only">
        {signal.meaning}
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
  const [isTouch] = useState(() => isTouchDevice());
  // Which real item (by slug) currently has its meaning open - only ever
  // set on touch, where there's no reliable hover/focus to drive the flip.
  const [openId, setOpenId] = useState(null);

  useEffect(() => {
    if (!isTouch || openId === null) return undefined;
    // "Tapping elsewhere closes it" - any pointerdown outside the strip
    // clears whichever item is open.
    function handlePointerDown(event) {
      if (rootRef.current && !rootRef.current.contains(event.target)) {
        setOpenId(null);
      }
    }
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [isTouch, openId]);

  function handleToggle(id) {
    // On desktop, a click already focuses the button, which flips it via
    // CSS :focus - no extra state needed there.
    if (!isTouch) return;
    setOpenId((current) => (current === id ? null : id));
  }

  return (
    <div
      ref={rootRef}
      className={openId !== null ? "marquee has-open" : "marquee"}
      role="list"
      aria-label="What WebVision detects"
    >
      <div className="marquee-track">
        <div className="marquee-lap">
          {DETECTED_SIGNALS.map((signal) => (
            <MarqueeItem
              key={signal.keyword}
              signal={signal}
              interactive
              isOpen={openId === slugify(signal.keyword)}
              onToggle={handleToggle}
            />
          ))}
        </div>
        <div className="marquee-lap" aria-hidden="true">
          {DETECTED_SIGNALS.map((signal) => (
            <MarqueeItem key={signal.keyword} signal={signal} interactive={false} />
          ))}
        </div>
      </div>
    </div>
  );
}
