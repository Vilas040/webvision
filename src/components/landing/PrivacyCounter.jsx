import { motion, useMotionValue, useTransform, useReducedMotion, animate } from "motion/react";
import { LockIcon } from "../icons/Icons.jsx";
import { useSpotlightGlow } from "../../hooks/useSpotlightGlow.js";

// How high the counter starts before animating down to 0 - just a
// number big enough to look like "a lot of data" was being watched,
// then landing permanently on the true figure. Rounded to 6 digits so
// it reads as "bytes" at a glance.
const START_VALUE = 482391;

// A little showmanship around a claim that's actually true: a counter
// that animates DOWN to "0" every time it scrolls into view, next to a
// lock icon - "bytes uploaded" really does stay at zero forever, since
// every bit of video processing happens on-device (see the Privacy
// section text elsewhere on this page, and the app's own camera code,
// which never calls fetch()/XHR with any video data). Replays on every
// visit (not just once) so it still makes an impression if someone
// scrolls past it, away, and back again.
export default function PrivacyCounter() {
  const prefersReducedMotion = useReducedMotion();
  // A Motion "motion value" - a number Motion can animate smoothly
  // without React re-rendering on every single frame (it updates the DOM
  // text directly, via useTransform below).
  const count = useMotionValue(START_VALUE);
  const rounded = useTransform(count, (value) => Math.round(value).toLocaleString());
  // The same cursor-spotlight tracking SpotlightCard.jsx uses - reused
  // directly (not via that component) because this card's centered
  // layout doesn't fit SpotlightCard's own flex-start content wrapper.
  const { ref: spotlightRef, handlePointerMove } = useSpotlightGlow();

  return (
    <motion.div
      ref={spotlightRef}
      className="privacy-counter spotlight-card"
      onPointerMove={handlePointerMove}
      onViewportEnter={() => {
        if (prefersReducedMotion) {
          count.set(0);
        } else {
          animate(count, 0, { duration: 1.8, ease: "easeOut" });
        }
      }}
      onViewportLeave={() => {
        // Reset back to the starting number while off-screen (not
        // visible, so no visual jump) - this is what lets the countdown
        // play again in full the next time it scrolls into view, instead
        // of just staying at 0 after the first time.
        count.set(START_VALUE);
      }}
      viewport={{ once: false, amount: 0.4 }}
    >
      <div className="spotlight-card-glow" aria-hidden="true" />
      {/* Everything real lives in this wrapper, positioned above the glow
          layer - see .privacy-counter-content in landing-privacy-cta.css. */}
      <div className="privacy-counter-content">
        <LockIcon className="privacy-counter-lock" />
        {/* The frame is what gives the cqw unit inside .privacy-counter-value
            something non-circular to measure against - see the comment on
            .privacy-counter-value-frame in landing-privacy-cta.css for why
            this needs to be two elements, not one. */}
        <div className="privacy-counter-value-frame">
          <motion.span className="privacy-counter-value tabular-nums">{rounded}</motion.span>
        </div>
        <div className="privacy-counter-label">
          <span className="privacy-counter-live-dot" aria-hidden="true" />
          bytes uploaded, ever
        </div>
      </div>
    </motion.div>
  );
}
