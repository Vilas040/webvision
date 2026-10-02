import { useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import SpotlightCard from "./SpotlightCard.jsx";
import EyeSparkline from "./EyeSparkline.jsx";
import { CameraIcon, TargetIcon, BellIcon, DownloadIcon, LockIcon } from "../icons/Icons.jsx";
import { SCROLL_REVEAL_VIEWPORT } from "../../utils/motionViewport.js";

// The 5 features shown in the bento grid - real capabilities this app
// already has (nothing invented for marketing purposes). `wide` marks the
// one card that spans 2 columns on desktop (see .bento-cell-wide in
// landing-features.css) and gets the little sparkline visual - every
// other card is just the plain default (a single column), there's no
// "small" variant to name any more now that nothing spans rows.
const FEATURES = [
  {
    icon: CameraIcon,
    title: "Real-time detection",
    body: "Eye aspect ratio, mouth aspect ratio, and PERCLOS are all measured live, every frame, the moment your camera turns on.",
    wide: true,
  },
  {
    icon: TargetIcon,
    title: "Calibrated to you",
    body: "A ~10 second calibration learns your own normal blink and head position, instead of a generic one-size-fits-all threshold.",
  },
  {
    icon: BellIcon,
    title: "Smart alerts",
    body: "Sound, vibration, and browser notifications - with cooldowns so a real warning never gets buried in repeats.",
  },
  {
    icon: DownloadIcon,
    title: "Session history",
    body: "Every session is saved locally, with trend charts and a one-click CSV export.",
  },
  {
    icon: LockIcon,
    title: "100% on-device",
    body: "The face-tracking model runs entirely in your browser. No video frame is ever sent anywhere.",
  },
];

// A fade+rise entrance for each card, staggered slightly so they appear
// one after another rather than all at once - transform (y) + opacity
// only, per the app-wide motion rule. The mobile copy below is the same
// animation, just calmer (shorter rise, tighter stagger) - single-column
// cards scrolling past one at a time read as busier than the same motion
// spread across a multi-column grid, so mobile gets a toned-down version
// rather than reusing the desktop one as-is.
const cardVariants = {
  hidden: { opacity: 0, y: 24 },
  visible: { opacity: 1, y: 0 },
};
const cardVariantsMobile = {
  hidden: { opacity: 0, y: 10 },
  visible: { opacity: 1, y: 0 },
};

export default function FeatureGrid() {
  const prefersReducedMotion = useReducedMotion();
  // A one-time read (same pattern as isTouchDevice()/isSmallScreen()
  // elsewhere in this codebase, e.g. AppView.jsx) - not reactive to
  // resizing, which is fine here since it only tunes a one-shot mount
  // animation, not an ongoing layout.
  const [isMobile] = useState(() => window.matchMedia("(max-width: 900px)").matches);

  return (
    <motion.div
      className="bento-grid"
      initial="hidden"
      whileInView="visible"
      viewport={SCROLL_REVEAL_VIEWPORT}
      transition={{ staggerChildren: prefersReducedMotion ? 0 : isMobile ? 0.05 : 0.08 }}
    >
      {FEATURES.map((feature) => {
        const Icon = feature.icon;
        return (
          <motion.div
            key={feature.title}
            variants={prefersReducedMotion ? undefined : isMobile ? cardVariantsMobile : cardVariants}
            transition={{ duration: isMobile ? 0.35 : 0.5, ease: "easeOut" }}
            className={feature.wide ? "bento-cell bento-cell-wide" : "bento-cell"}
          >
            <SpotlightCard className={feature.wide ? "card feature-card feature-card-wide" : "card feature-card"}>
              {/* The wide card's icon/title/body are grouped into their
                  own wrapper so CSS can lay them out as a column next to
                  EyeSparkline (a row, desktop-only - see
                  .feature-card-wide .spotlight-card-content in
                  landing-features.css) without affecting the plain
                  cards, which keep icon/title/body as direct children. */}
              {feature.wide ? (
                <>
                  <div className="feature-card-text">
                    <Icon className="feature-card-icon" />
                    <h3 className="feature-card-title">{feature.title}</h3>
                    <p className="feature-card-body">{feature.body}</p>
                  </div>
                  <EyeSparkline />
                </>
              ) : (
                <>
                  <Icon className="feature-card-icon" />
                  <h3 className="feature-card-title">{feature.title}</h3>
                  <p className="feature-card-body">{feature.body}</p>
                </>
              )}
            </SpotlightCard>
          </motion.div>
        );
      })}
    </motion.div>
  );
}
