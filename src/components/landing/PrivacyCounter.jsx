import { useRef } from "react";
import { motion, useMotionValue, useTransform, useReducedMotion, animate } from "motion/react";
import { LockIcon } from "../icons/Icons.jsx";

// How high the counter starts before animating down to 0 - just a
// number big enough to look like "a lot of data" was being watched,
// then landing permanently on the true figure. Rounded to 6 digits so
// it reads as "bytes" at a glance.
const START_VALUE = 482391;

// A little showmanship around a claim that's actually true: a counter
// that animates DOWN to a permanent "0" the moment it scrolls into view,
// next to a lock icon - "bytes uploaded" really does stay at zero
// forever, since every bit of video processing happens on-device (see
// the Privacy section text elsewhere on this page, and the app's own
// camera code, which never calls fetch()/XHR with any video data).
export default function PrivacyCounter() {
  const prefersReducedMotion = useReducedMotion();
  // A Motion "motion value" - a number Motion can animate smoothly
  // without React re-rendering on every single frame (it updates the DOM
  // text directly, via useTransform below).
  const count = useMotionValue(START_VALUE);
  const rounded = useTransform(count, (value) => Math.round(value).toLocaleString());
  const hasAnimatedRef = useRef(false);

  return (
    <motion.div
      className="privacy-counter"
      onViewportEnter={() => {
        // Only ever plays once - onViewportEnter can fire again if the
        // user scrolls back up and down, and re-counting down each time
        // would feel gimmicky rather than showing a "one true reading".
        if (hasAnimatedRef.current) return;
        hasAnimatedRef.current = true;
        if (prefersReducedMotion) {
          count.set(0);
        } else {
          animate(count, 0, { duration: 1.8, ease: "easeOut" });
        }
      }}
      viewport={{ once: true, amount: 0.6 }}
    >
      <LockIcon className="privacy-counter-lock" />
      <div className="privacy-counter-value tabular-nums">
        <motion.span>{rounded}</motion.span>
      </div>
      <div className="privacy-counter-label">
        <span className="privacy-counter-live-dot" aria-hidden="true" />
        bytes uploaded, ever
      </div>
    </motion.div>
  );
}
