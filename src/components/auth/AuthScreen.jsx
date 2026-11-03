import { useState, useRef, useEffect } from "react";
import { motion, AnimatePresence } from "motion/react";
import Header from "../Header.jsx";
import SignInForm from "./SignInForm.jsx";
import SignUpForm from "./SignUpForm.jsx";
import BiometricShowcase from "./BiometricShowcase.jsx";
import AuroraBackground from "../landing/AuroraBackground.jsx";
import { useAuth } from "../../hooks/useAuth.js";
import { useSpotlightGlow } from "../../hooks/useSpotlightGlow.js";
import "../../styles/auth.css";

// Smooth container that crossfades forms and animates height changes
// so the card gracefully resizes rather than snapping or popping abruptly.
function AnimatedAuthTabContent({ tab, children }) {
  const [height, setHeight] = useState("auto");
  const isFirstRender = useRef(true);

  // Directly measure active tab pane on mount and whenever its contents resize
  const handleContentRef = (node) => {
    if (!node) return;
    setHeight(node.offsetHeight);

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.height > 0) {
          setHeight(Math.round(entry.contentRect.height));
        }
      }
    });
    ro.observe(node);
  };

  useEffect(() => {
    const t = setTimeout(() => {
      isFirstRender.current = false;
    }, 50);
    return () => clearTimeout(t);
  }, []);

  return (
    <motion.div
      className="auth-tab-content-area"
      animate={height === "auto" ? {} : { height }}
      transition={
        isFirstRender.current
          ? { duration: 0 }
          : { duration: 0.28, ease: [0.16, 1, 0.3, 1] }
      }
      style={{ overflow: "hidden", position: "relative", width: "100%" }}
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={tab}
          ref={handleContentRef}
          initial={{ opacity: 0, y: 8, filter: "blur(2px)" }}
          animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
          exit={{ opacity: 0, y: -8, filter: "blur(2px)" }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          className="auth-tab-pane"
        >
          {children}
        </motion.div>
      </AnimatePresence>
    </motion.div>
  );
}

// The full-page gate Slide-to-enter/Driver-mode redirect to when nobody
// is signed in or guest yet, and the direct destination for the landing
// header's "Sign in"/"Create account" entry points. onSuccess resumes
// whatever App.jsx was originally navigating to (see App.jsx's
// resumePendingRoute); onCancel (the header's back button) just returns
// to the landing page with nothing changed.
export default function AuthScreen({ initialTab = "signin", onSuccess, onCancel }) {
  const [tab, setTab] = useState(initialTab);
  const { continueAsGuest } = useAuth();
  const { ref: spotlightRef, handlePointerMove } = useSpotlightGlow();

  function handleGuest() {
    continueAsGuest();
    onSuccess();
  }

  return (
    <div className="auth-screen-page">
      <AuroraBackground />
      <Header onLogoClick={onCancel} />
      <main className="auth-screen-body">
        <div className="auth-portal-grid">
          {/* Left Column: Biometric Terminal Showcase */}
          <BiometricShowcase />

          {/* Right Column: Glassmorphic Auth Portal Card */}
          <div
            ref={spotlightRef}
            className="auth-card spotlight-card"
            onPointerMove={handlePointerMove}
          >
            <div className="spotlight-card-glow" aria-hidden="true" />

            {/* Card Header with icon badge & contextual title */}
            <div className="auth-card-header">
              <div className="auth-badge-icon">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={tab}
                    initial={{ opacity: 0, scale: 0.8 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.8 }}
                    transition={{ duration: 0.18 }}
                  >
                    {tab === "signin" ? (
                      <svg
                        viewBox="0 0 24 24"
                        width="22"
                        height="22"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.75"
                        aria-hidden="true"
                      >
                        <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                        <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                      </svg>
                    ) : (
                      <svg
                        viewBox="0 0 24 24"
                        width="22"
                        height="22"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.75"
                        aria-hidden="true"
                      >
                        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                        <circle cx="9" cy="7" r="4" />
                        <line x1="19" y1="8" x2="19" y2="14" />
                        <line x1="22" y1="11" x2="16" y2="11" />
                      </svg>
                    )}
                  </motion.div>
                </AnimatePresence>
              </div>
              <div className="auth-card-title-group">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={tab}
                    initial={{ opacity: 0, y: 3 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -3 }}
                    transition={{ duration: 0.18 }}
                  >
                    <h1 className="auth-card-title">
                      {tab === "signin" ? "Welcome back" : "Create account"}
                    </h1>
                    <p className="auth-card-subtitle">
                      {tab === "signin"
                        ? "Sign in to your local account"
                        : "Stored privately on this device"}
                    </p>
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>

            {/* Segmented Pill Tabs with sliding indicator */}
            <div className="auth-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                className={tab === "signin" ? "auth-tab auth-tab-active" : "auth-tab"}
                aria-selected={tab === "signin"}
                onClick={() => setTab("signin")}
              >
                {tab === "signin" && (
                  <motion.div
                    layoutId="auth-tab-active-indicator"
                    className="auth-tab-active-pill"
                    transition={{ type: "spring", stiffness: 450, damping: 35 }}
                  />
                )}
                <span className="auth-tab-text">Sign in</span>
              </button>
              <button
                type="button"
                role="tab"
                className={tab === "signup" ? "auth-tab auth-tab-active" : "auth-tab"}
                aria-selected={tab === "signup"}
                onClick={() => setTab("signup")}
              >
                {tab === "signup" && (
                  <motion.div
                    layoutId="auth-tab-active-indicator"
                    className="auth-tab-active-pill"
                    transition={{ type: "spring", stiffness: 450, damping: 35 }}
                  />
                )}
                <span className="auth-tab-text">Sign up</span>
              </button>
            </div>

            {/* Active form with smooth crossfade & fluid height resizing */}
            <AnimatedAuthTabContent tab={tab}>
              {tab === "signin" ? <SignInForm onSuccess={onSuccess} /> : <SignUpForm onSuccess={onSuccess} />}
            </AnimatedAuthTabContent>

            {/* Quick Guest Access Card */}
            <div className="auth-guest-row">
              <div className="auth-guest-card">
                <div className="auth-guest-info">
                  <div className="auth-guest-title-wrap">
                    <span className="auth-guest-bolt" aria-hidden="true">⚡</span>
                    <p className="auth-guest-title">Just exploring?</p>
                  </div>
                  <span className="auth-guest-desc">Try live tracking immediately.</span>
                </div>
                <button type="button" className="btn btn-ghost auth-guest-btn" onClick={handleGuest}>
                  Continue as guest
                </button>
              </div>
            </div>

            {/* Privacy Vault Guarantee */}
            <div className="auth-card-footer">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
              </svg>
              <span>100% local-first • Zero server storage</span>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
