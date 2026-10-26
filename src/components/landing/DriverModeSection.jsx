import { useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import SpotlightCard from "./SpotlightCard.jsx";
import { SteeringWheelIcon, DashcamIcon, RouteTelemetryIcon } from "../icons/Icons.jsx";
import { SCROLL_REVEAL_VIEWPORT } from "../../utils/motionViewport.js";
import "../../styles/landing-driver-section.css";

// Driver Mode 3-Horizon Milestone Section:
// Explains Driver Mode's progression from a browser-based Beta prototype (Phase 1)
// to embedded cabin hardware (Phase 2) and a connected trip telemetry companion app (Phase 3).
export default function DriverModeSection({ onOpenDriverSetup }) {
  const prefersReducedMotion = useReducedMotion();
  const [isFloating, setIsFloating] = useState(false);

  return (
    <section className="landing-section driver-section" id="driver-mode">
      <div className="landing-container">
        {/* Section Header */}
        <div className="driver-section-header">
          <span className="driver-section-badge">
            <span className="driver-section-badge-dot" aria-hidden="true" />
            Research &amp; Roadmap
          </span>
          <h2 className="driver-section-title">Driver Mode: The Road Ahead</h2>
          <p className="driver-section-subtitle">
            WebVision Driver Mode brings glanceable, dark-adapted fatigue monitoring to the road.
            Currently an assistive browser prototype—built to evolve into an integrated cabin co-pilot.
          </p>
        </div>

        {/* Milestone Row & Connecting Track */}
        <div className="driver-milestones-row">
          <motion.div
            className="driver-milestones-line"
            initial={{ scaleX: 0 }}
            whileInView={{ scaleX: 1 }}
            viewport={SCROLL_REVEAL_VIEWPORT}
            transition={{ duration: prefersReducedMotion ? 0 : 1, ease: "easeInOut" }}
            style={{ originX: 0 }}
            aria-hidden="true"
          />

          <div className="driver-milestones-grid">
            {/* Phase 01: Live Browser Prototype (The "NOW" Building Space) */}
            <motion.div
              initial={prefersReducedMotion ? false : { opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={SCROLL_REVEAL_VIEWPORT}
              transition={{ duration: prefersReducedMotion ? 0 : 0.5, delay: 0 }}
            >
              <SpotlightCard className="card driver-milestone-card driver-milestone-active">
                <div className="driver-card-topbar">
                  <span className="driver-phase-num">Phase 01</span>
                  <span className="driver-status-pill driver-status-live">
                    <span className="driver-live-dot" aria-hidden="true" />
                    Active Beta
                  </span>
                </div>

                <div className="driver-icon-bubble">
                  <SteeringWheelIcon />
                </div>

                <h3>Dash-Mounted Web HUD</h3>
                <p>
                  A high-contrast peripheral cockpit HUD for dashboard mounts. Detects early
                  signs of micro-sleeps, prolonged closure, and yawning in real time with urgent
                  audio chimes—running 100% locally in your browser with zero video uploaded.
                </p>

                <div className="driver-milestone-tags">
                  <span className="driver-milestone-tag">100% on-device</span>
                  <span className="driver-milestone-tag">Glanceable HUD</span>
                  <span className="driver-milestone-tag">Audio chime alerts</span>
                  <span className="driver-milestone-tag">Zero install</span>
                </div>
              </SpotlightCard>
            </motion.div>

            {/* Phase 02: Embedded In-Cabin Vision (Hardware Roadmap) */}
            <motion.div
              initial={prefersReducedMotion ? false : { opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={SCROLL_REVEAL_VIEWPORT}
              transition={{ duration: prefersReducedMotion ? 0 : 0.5, delay: prefersReducedMotion ? 0 : 0.15 }}
            >
              <SpotlightCard className="card driver-milestone-card">
                <div className="driver-card-topbar">
                  <span className="driver-phase-num">Phase 02</span>
                  <span className="driver-status-pill driver-status-dev">
                    In Development
                  </span>
                </div>

                <div className="driver-icon-bubble">
                  <DashcamIcon />
                </div>

                <h3>Zero-Mount Cabin Vision</h3>
                <p>
                  Eliminating phone mounts entirely. Porting WebVision's lightweight vision model
                  directly onto smart dashcams, rearview mirror modules, and internal vehicle cabin
                  sensors for seamless, ignition-synced monitoring.
                </p>

                <div className="driver-milestone-tags">
                  <span className="driver-milestone-tag">No phone mounting</span>
                  <span className="driver-milestone-tag">Ignition auto-start</span>
                  <span className="driver-milestone-tag">OEM mirror sensors</span>
                  <span className="driver-milestone-tag">On-chip edge NPU</span>
                </div>
              </SpotlightCard>
            </motion.div>

            {/* Phase 03: Connected Telemetry & Fleet Companion */}
            <motion.div
              initial={prefersReducedMotion ? false : { opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={SCROLL_REVEAL_VIEWPORT}
              transition={{ duration: prefersReducedMotion ? 0 : 0.5, delay: prefersReducedMotion ? 0 : 0.3 }}
            >
              <SpotlightCard className="card driver-milestone-card">
                <div className="driver-card-topbar">
                  <span className="driver-phase-num">Phase 03</span>
                  <span className="driver-status-pill driver-status-vision">
                    Ecosystem Vision
                  </span>
                </div>

                <div className="driver-icon-bubble">
                  <RouteTelemetryIcon />
                </div>

                <h3>Trip Telemetry &amp; Companion App</h3>
                <p>
                  A dedicated companion and fleet app that records drive fatigue timelines,
                  highlights fatigue hotspots along repetitive routes, suggests timely rest breaks,
                  and provides secure journey history tracking.
                </p>

                <div className="driver-milestone-tags">
                  <span className="driver-milestone-tag">Trip fatigue logging</span>
                  <span className="driver-milestone-tag">Route risk mapping</span>
                  <span className="driver-milestone-tag">Rest stop pacing</span>
                  <span className="driver-milestone-tag">Fleet safety hub</span>
                </div>
              </SpotlightCard>
            </motion.div>
          </div>
        </div>

        {/* Centered Action Button with Fade-in and Gentle Floating Levitation */}
        <motion.div
          className="driver-section-cta"
          initial={prefersReducedMotion ? false : { opacity: 0 }}
          whileInView={{ opacity: 1 }}
          viewport={SCROLL_REVEAL_VIEWPORT}
          transition={{ duration: prefersReducedMotion ? 0 : 0.6, ease: "easeOut" }}
          onAnimationComplete={() => {
            if (!prefersReducedMotion) setIsFloating(true);
          }}
          onViewportLeave={() => {
            setIsFloating(false);
          }}
        >
          <motion.button
            type="button"
            className="driver-launch-btn"
            onClick={onOpenDriverSetup}
            aria-label="Launch Driver Mode Beta Prototype"
            title="Driver mode is an experimental preview — not a final product"
            animate={isFloating && !prefersReducedMotion ? { y: [0, -5, 0] } : { y: 0 }}
            transition={
              isFloating && !prefersReducedMotion
                ? {
                    duration: 3.6,
                    repeat: Infinity,
                    ease: "easeInOut",
                  }
                : { duration: 0.2 }
            }
            whileHover={prefersReducedMotion ? undefined : { y: -3, transition: { duration: 0.2 } }}
            whileTap={prefersReducedMotion ? undefined : { scale: 0.99 }}
          >
            <span className="driver-launch-beta-chip" aria-hidden="true">
              <span className="driver-launch-dot" />
              BETA
            </span>
            <span className="driver-launch-icon" aria-hidden="true">
              <SteeringWheelIcon />
            </span>
            <span className="driver-launch-content">
              <span className="driver-launch-heading">Launch Driver Mode</span>
              <span className="driver-launch-sub">Experimental Road HUD • Test Live Prototype</span>
            </span>
            <span className="driver-launch-arrow" aria-hidden="true">→</span>
          </motion.button>
        </motion.div>
      </div>
    </section>
  );
}
