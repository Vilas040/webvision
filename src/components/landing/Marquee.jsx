// What the app actually detects, scrolling past in a slim, looping strip.
const DETECTED_SIGNALS = ["Eye closure", "Blink rate", "PERCLOS", "Yawning", "Head nods"];

// A single "lap" of the marquee's content - a plain array→JSX map, used
// twice below (see the comment on why) instead of writing the same JSX
// out by hand twice.
function MarqueeLap({ hidden }) {
  return (
    <div className="marquee-lap" aria-hidden={hidden || undefined}>
      {DETECTED_SIGNALS.map((signal) => (
        <span className="marquee-item" key={signal}>
          {signal}
        </span>
      ))}
    </div>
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
// second copy is aria-hidden (a screen reader only needs to hear the
// list once, not twice).
export default function Marquee() {
  return (
    <div className="marquee" role="list" aria-label="What WebVision detects">
      <div className="marquee-track">
        <MarqueeLap />
        <MarqueeLap hidden />
      </div>
    </div>
  );
}
