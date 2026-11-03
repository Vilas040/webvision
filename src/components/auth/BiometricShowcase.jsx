import { useEffect, useState } from "react";

export default function BiometricShowcase() {
  const [telemetry, setTelemetry] = useState({
    ear: "0.34",
    perclos: "1.8%",
    latency: "14ms",
    status: "OPTIMAL",
  });

  // Subtle realistic telemetry fluctuation to make the terminal feel alive
  useEffect(() => {
    const interval = setInterval(() => {
      const earVal = (0.32 + Math.random() * 0.05).toFixed(2);
      const perclosVal = (1.4 + Math.random() * 0.8).toFixed(1);
      const latencyVal = Math.floor(12 + Math.random() * 6);
      setTelemetry({
        ear: earVal,
        perclos: `${perclosVal}%`,
        latency: `${latencyVal}ms`,
        status: earVal < 0.25 ? "DROWSY" : "OPTIMAL",
      });
    }, 2800);
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="biometric-showcase" aria-hidden="true">
      {/* Active runtime pill */}
      <div className="biometric-runtime-pill">
        <span className="biometric-runtime-dot" />
        <span className="biometric-runtime-text">LOCAL AI RUNTIME</span>
      </div>

      {/* Main headline & narrative */}
      <div className="biometric-showcase-copy">
        <h2 className="biometric-showcase-title">
          Intelligent vision.
          <span className="biometric-showcase-title-accent"> Zero cloud reliance.</span>
        </h2>
        <p className="biometric-showcase-desc">
          Real-time edge fatigue monitoring. 100% on-device.
        </p>
      </div>

      {/* Central Interactive HUD Scanner Graphic */}
      <div className="biometric-hud-stage">
        <div className="biometric-hud-frame">
          {/* Corner brackets */}
          <span className="hud-corner hud-corner-tl" />
          <span className="hud-corner hud-corner-tr" />
          <span className="hud-corner hud-corner-bl" />
          <span className="hud-corner hud-corner-br" />

          {/* SVG Biometric Iris & Targeting Reticle */}
          <div className="biometric-reticle-wrap">
            <svg
              className="biometric-reticle-svg"
              viewBox="0 0 240 240"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              {/* Outer dashed radar ring */}
              <circle
                cx="120"
                cy="120"
                r="105"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeDasharray="4 6"
                className="reticle-ring-outer"
              />

              {/* Counter-rotating segmented ring */}
              <circle
                cx="120"
                cy="120"
                r="88"
                stroke="currentColor"
                strokeWidth="2"
                strokeDasharray="28 16 45 18"
                className="reticle-ring-mid"
              />

              {/* Inner focal boundary */}
              <circle
                cx="120"
                cy="120"
                r="64"
                stroke="currentColor"
                strokeWidth="1.2"
                className="reticle-ring-inner"
              />

              {/* Scanning sweep arc */}
              <path
                d="M 120 120 L 195 76 A 88 88 0 0 0 120 32 Z"
                fill="url(#reticle-scan-gradient)"
                className="reticle-sweep"
              />

              {/* Central stylized eye aperture */}
              <path
                d="M 72 120 C 88 95 152 95 168 120 C 152 145 88 145 72 120 Z"
                stroke="currentColor"
                strokeWidth="2"
                fill="url(#reticle-eye-glow)"
                className="reticle-eye-contour"
              />

              {/* Iris & pupil */}
              <circle cx="120" cy="120" r="18" stroke="currentColor" strokeWidth="2" className="reticle-iris" />
              <circle cx="120" cy="120" r="8" fill="currentColor" className="reticle-pupil" />
              <circle cx="123" cy="117" r="2.5" fill="#ffffff" />

              {/* Crosshair ticks */}
              <line x1="120" y1="8" x2="120" y2="24" stroke="currentColor" strokeWidth="1.5" />
              <line x1="120" y1="216" x2="120" y2="232" stroke="currentColor" strokeWidth="1.5" />
              <line x1="8" y1="120" x2="24" y2="120" stroke="currentColor" strokeWidth="1.5" />
              <line x1="216" y1="120" x2="232" y2="120" stroke="currentColor" strokeWidth="1.5" />

              {/* Gradients */}
              <defs>
                <radialGradient id="reticle-eye-glow" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="var(--color-primary)" stopOpacity="0.35" />
                  <stop offset="100%" stopColor="var(--color-primary)" stopOpacity="0.05" />
                </radialGradient>
                <linearGradient id="reticle-scan-gradient" x1="120" y1="120" x2="195" y2="76" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="var(--color-primary)" stopOpacity="0.02" />
                  <stop offset="100%" stopColor="var(--color-primary)" stopOpacity="0.25" />
                </linearGradient>
              </defs>
            </svg>
          </div>

          {/* Floating real-time telemetry chips */}
          <div className="biometric-chip-slot biometric-chip-tl">
            <span className="chip-label">EAR</span>
            <span className="chip-value">{telemetry.ear}</span>
            <span className="chip-tag chip-tag-good">{telemetry.status}</span>
          </div>

          <div className="biometric-chip-slot biometric-chip-tr">
            <span className="chip-label">PERCLOS</span>
            <span className="chip-value">{telemetry.perclos}</span>
            <span className="chip-tag">RESTED</span>
          </div>

          <div className="biometric-chip-slot biometric-chip-bl">
            <span className="chip-label">INFERENCE</span>
            <span className="chip-value">{telemetry.latency}</span>
            <span className="chip-tag chip-tag-edge">WASM/GPU</span>
          </div>

          <div className="biometric-chip-slot biometric-chip-br">
            <span className="chip-label">TELEMETRY</span>
            <span className="chip-value">0 B</span>
            <span className="chip-tag chip-tag-secure">SANDBOX</span>
          </div>
        </div>
      </div>

      {/* Feature trust pillars */}
      <div className="biometric-trust-grid">
        <div className="biometric-trust-item">
          <div className="biometric-trust-icon">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
              <path d="m9 12 2 2 4-4" />
            </svg>
          </div>
          <div className="biometric-trust-text">
            <strong>Zero Cloud Uploads</strong>
            <span>Processed in local memory</span>
          </div>
        </div>

        <div className="biometric-trust-item">
          <div className="biometric-trust-icon">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75">
              <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
            </svg>
          </div>
          <div className="biometric-trust-text">
            <strong>Instant Detection</strong>
            <span>Sub-50ms edge inference</span>
          </div>
        </div>
      </div>
    </div>
  );
}
