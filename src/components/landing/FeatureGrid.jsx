import { useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import SpotlightCard from "./SpotlightCard.jsx";
import { CameraIcon, HeadIcon, TargetIcon, BellIcon, DownloadIcon, LockIcon } from "../icons/Icons.jsx";
import { SCROLL_REVEAL_VIEWPORT } from "../../utils/motionViewport.js";

// The 6 features shown in a symmetrical 3x2 grid - real capabilities this app
// already has. All cards share an identical structure, equal height, and balanced
// description length for complete visual and informational symmetry.
const FEATURES = [
  {
    icon: CameraIcon,
    title: "Real-time detection",
    body: "Eye aspect ratio, mouth aspect ratio, and PERCLOS are measured live every frame your camera is on.",
  },
  {
    icon: HeadIcon,
    title: "Head pose & gaze",
    body: "Pitch and yaw tracking detect nodding off, drooping posture, and looking away from your workspace.",
  },
  {
    icon: TargetIcon,
    title: "Calibrated to you",
    body: "A ~10 second calibration learns your personal resting blink and posture baseline without guesswork.",
  },
  {
    icon: BellIcon,
    title: "Smart multi-stage alerts",
    body: "Audio chimes, voice warnings, and vibration escalate with cooldowns so real warnings stay clear.",
  },
  {
    icon: DownloadIcon,
    title: "Session history",
    body: "Every session is saved locally with fatigue trend charts, duration analytics, and one-click CSV export.",
  },
  {
    icon: LockIcon,
    title: "100% on-device",
    body: "Face-tracking neural models run entirely in your browser with zero camera video leaving your device.",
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
            className="bento-cell"
          >
            <SpotlightCard className="card feature-card">
              <Icon className="feature-card-icon" />
              <h3 className="feature-card-title">{feature.title}</h3>
              <p className="feature-card-body">{feature.body}</p>
            </SpotlightCard>
          </motion.div>
        );
      })}
    </motion.div>
  );
}
