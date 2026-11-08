import { useEffect, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import SlideToStart from "../components/SlideToStart.jsx";
import { LockIcon } from "../components/icons/Icons.jsx";
import Header from "../components/Header.jsx";
import AccountMenu from "../components/auth/AccountMenu.jsx";
import SettingsDrawer from "../components/SettingsDrawer.jsx";
import SessionAnalyticsModal from "../components/modals/SessionAnalyticsModal.jsx";
import HistoryModal from "../components/modals/HistoryModal.jsx";
import ProfileModal from "../components/modals/ProfileModal.jsx";
import { useAuth } from "../hooks/useAuth.js";
import { useSettings } from "../hooks/useSettings.js";
import AuroraBackground from "../components/landing/AuroraBackground.jsx";
import EyeHero from "../components/landing/EyeHero.jsx";
import Marquee from "../components/landing/Marquee.jsx";
import FeatureGrid from "../components/landing/FeatureGrid.jsx";
import SpotlightCard from "../components/landing/SpotlightCard.jsx";
import PrivacyCounter from "../components/landing/PrivacyCounter.jsx";
import Footer from "../components/landing/Footer.jsx";
import MobileNav from "../components/landing/MobileNav.jsx";
import DriverModeSection from "../components/landing/DriverModeSection.jsx";
import DriverSetupModal from "../components/live/driver/DriverSetupModal.jsx";
import { SCROLL_REVEAL_VIEWPORT } from "../utils/motionViewport.js";
import "../styles/landing.css";
import "../styles/landing-hero.css";
import "../styles/landing-features.css";
import "../styles/landing-privacy-cta.css";

const HERO_HEADLINE = "Know you're tired before you feel it";

// The 3-step "how it works" list - a plain array so the JSX below is just
// a .map() instead of three near-identical blocks of markup.
const HOW_IT_WORKS_STEPS = [
  {
    title: "Turn on camera",
    body: "Grant camera access when you're ready - nothing starts until you click.",
  },
  {
    title: "Calibrate",
    body: "A quick ~10 second calibration learns your normal blink and head position.",
  },
  {
    title: "Get alerts",
    body: "WebVision watches for signs of tiredness and gently alerts you when it matters.",
  },
];

// Splits the hero headline into words, each its own animated span that
// fades + rises in with a short stagger between them - a classic "word
// by word reveal". Each word gets its own copy of the purple-blue
// gradient text fill (see .hero-headline-word in landing-hero.css) -
// simpler and more robust than trying to stretch ONE gradient
// continuously across several separately-animated elements, and still
// reads as one cohesive gradient headline since every word shares the
// same two colors in the same direction.
function AnimatedHeadline({ text }) {
  const prefersReducedMotion = useReducedMotion();
  const words = text.split(" ");

  return (
    <motion.h1
      className="hero-headline"
      initial="hidden"
      animate="visible"
      variants={{
        visible: {
          transition: {
            staggerChildren: prefersReducedMotion ? 0 : 0.07,
            delayChildren: prefersReducedMotion ? 0 : 0.1,
          },
        },
      }}
    >
      {/* Spacing between words comes from CSS `gap` (see .hero-headline
          in landing-hero.css), not a literal space character - a space
          typed as the LAST character inside a `display: inline-block`
          span (which this needs to be, for the y-transform below to
          actually apply) gets silently collapsed away by normal CSS
          whitespace rules, which is why an earlier version of this ran
          every word together with no gap at all. */}
      {words.map((word, index) => (
        <motion.span
          key={`${word}-${index}`}
          className="hero-headline-word"
          variants={{
            hidden: { opacity: 0, y: prefersReducedMotion ? 0 : 22 },
            visible: { opacity: 1, y: 0 },
          }}
          transition={{ duration: prefersReducedMotion ? 0 : 0.55, ease: "easeOut" }}
        >
          {word}
        </motion.span>
      ))}
    </motion.h1>
  );
}

// The marketing-free landing page: a hero, a signal marquee, a features
// grid, a 3-step explainer, and a privacy section, then a footer. No
// login, sign-up, or pricing - `onLaunch` is the only way this page does
// anything, and the hero's slide-to-start is the ONLY control that calls
// it (deliberately just one entry point into the app, not several).
export default function LandingPage({ onLaunch, onLaunchDriverMode, onOpenAuth, appOpen = false }) {
  const prefersReducedMotion = useReducedMotion();
  const { currentUser, isGuest, isSignedInOrGuest, signOut } = useAuth();
  // Starts transparent; gains a blurred background once the page has
  // scrolled even a little, so the nav doesn't compete with the hero
  // visually at the very top but stays legible once content scrolls
  // underneath it. A plain boolean (not the scroll position itself) is
  // all the CSS class below needs.
  const [scrolled, setScrolled] = useState(false);
  // One-time read, same pattern as FeatureGrid.jsx - tunes the "how it
  // works" cards' entrance to be calmer on mobile (see the steps map below).
  const [isMobile] = useState(() => window.matchMedia("(max-width: 900px)").matches);
  const [driverSetupOpen, setDriverSetupOpen] = useState(false);
  const [sessionAnalyticsOpen, setSessionAnalyticsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { settingsProps } = useSettings();

  useEffect(() => {
    function handleScroll() {
      const scrollY =
        window.scrollY ||
        document.documentElement?.scrollTop ||
        document.body?.scrollTop ||
        document.getElementById("root")?.scrollTop ||
        0;
      setScrolled(scrollY > 4);
    }
    handleScroll(); // in case the page loads already scrolled (e.g. a hash link)
    window.addEventListener("scroll", handleScroll, { passive: true });
    document.addEventListener("scroll", handleScroll, { passive: true, capture: true });
    return () => {
      window.removeEventListener("scroll", handleScroll);
      document.removeEventListener("scroll", handleScroll, { capture: true });
    };
  }, []);

  return (
    <div className="landing">
      <Header
        scrolled={scrolled}
        center={
          <>
            {/* Exactly one of these two is ever visible - CSS
                (landing.css) shows the plain nav at >=900px and
                MobileNav below that, rather than swapping which one is
                in the JSX tree. */}
            <nav className="landing-nav" aria-label="Page sections">
              <a href="#how-it-works">How it works</a>
              <a href="#driver-mode">Driver mode</a>
              <a href="#privacy">Privacy</a>
            </nav>
            <MobileNav />
            {isSignedInOrGuest ? (
              <AccountMenu
                variant="compact"
                currentUser={currentUser}
                isGuest={isGuest}
                onOpenSession={() => setSessionAnalyticsOpen(true)}
                onOpenHistory={() => setHistoryOpen(true)}
                onOpenSettings={() => setSettingsOpen(true)}
                onOpenProfile={currentUser ? () => setProfileOpen(true) : undefined}
                onSignOut={signOut}
                onCreateAccount={() => onOpenAuth("signup")}
              />
            ) : (
              <button type="button" className="btn btn-secondary auth-header-signin-btn" onClick={() => onOpenAuth("signin")}>
                Sign in
              </button>
            )}
          </>
        }
      />

      {/* --- Hero ------------------------------------------------------- */}
      <section className="hero">
        <AuroraBackground />
        <div className="landing-container hero-inner">
          <div className="hero-copy">
            <AnimatedHeadline text={HERO_HEADLINE} />
            <motion.p
              className="landing-tagline"
              initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.5 }}
            >
              WebVision watches for the early signs of drowsiness - through your webcam, in real
              time.
            </motion.p>
            <motion.p
              className="landing-privacy-note"
              initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.6 }}
            >
              Your video never leaves this device - all detection runs locally in your browser.
            </motion.p>
            {/* Mobile-only stand-in for the paragraph above - CSS
                (landing-hero.css) shows exactly one of the two per
                breakpoint, same "both always mounted" technique as the
                nav above, so collapsing it is a pure CSS swap. */}
            <motion.p
              className="hero-privacy-chip"
              initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.6 }}
            >
              <LockIcon /> On-device, nothing uploaded
            </motion.p>
            {/* hero-slide-wrapper: width:100%; align-self:stretch - see
                the matching comment in landing.css. Without this, .hero-
                copy's align-items: flex-start would let this div shrink
                to fit its content instead of filling the column, which
                is what was collapsing the slide-to-start track down to
                almost nothing. */}
            <motion.div
              className="hero-slide-wrapper"
              initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.7 }}
            >
              <SlideToStart onComplete={onLaunch} />
            </motion.div>
          </div>
          <EyeHero className="hero-visual" paused={appOpen} />
        </div>
      </section>

      {/* --- Signal marquee ----------------------------------------------- */}
      <Marquee />

      {/* --- Features (bento grid) ------------------------------------------ */}
      {/* landing-section-tint-a/b/c: light-mode-only alternating lavender/
          sky/white-to-lilac bands (see landing.css) - no-op in dark mode. */}
      <section className="landing-section landing-section-tint-a">
        <div className="landing-container">
          <h2>What it watches for</h2>
          <FeatureGrid />
        </div>
      </section>

      {/* --- How it works, with a line that draws on scroll ------------------ */}
      <section className="landing-section landing-section-tint-b" id="how-it-works">
        <div className="landing-container">
          <h2>How it works</h2>
          <div className="how-it-works-row">
            {/* The connecting line - scaleX animates 0 -> 1 the first
                time this scrolls into view (transform only), sitting
                behind the 3 step cards. originX: 0 makes it grow from
                left to right instead of from the center. */}
            <motion.div
              className="how-it-works-line"
              initial={{ scaleX: 0 }}
              whileInView={{ scaleX: 1 }}
              viewport={SCROLL_REVEAL_VIEWPORT}
              transition={{ duration: prefersReducedMotion ? 0 : 1, ease: "easeInOut" }}
              style={{ originX: 0 }}
              aria-hidden="true"
            />
            <div className="landing-steps">
              {HOW_IT_WORKS_STEPS.map((step, index) => (
                <motion.div
                  key={step.title}
                  initial={prefersReducedMotion ? false : { opacity: 0, y: isMobile ? 10 : 20 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={SCROLL_REVEAL_VIEWPORT}
                  transition={{
                    duration: prefersReducedMotion ? 0 : isMobile ? 0.35 : 0.5,
                    delay: prefersReducedMotion ? 0 : index * (isMobile ? 0.08 : 0.15),
                  }}
                >
                  <SpotlightCard className="card landing-step">
                    <span className="landing-step-number">{index + 1}</span>
                    <h3>{step.title}</h3>
                    <p>{step.body}</p>
                  </SpotlightCard>
                </motion.div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* --- Driver Mode: Beta Prototype & Roadmap ----------------------- */}
      <DriverModeSection onOpenDriverSetup={() => setDriverSetupOpen(true)} />

      {/* --- Privacy ----------------------------------------------------- */}
      <section className="landing-section landing-section-tint-c" id="privacy">
        <div className="landing-container">
          <h2>Privacy</h2>
          <p>
            WebVision runs the face-tracking model directly in your browser - your camera feed is
            never uploaded or sent to any server. Saved session history (scores, blink counts,
            alerts) stays in this browser's own local storage, on this device, unless you export
            it yourself from the History tab.
          </p>
          <PrivacyCounter />
        </div>
      </section>

      <Footer />
      <DriverSetupModal
        open={driverSetupOpen}
        initialDriverName={currentUser?.fullName || ""}
        onStart={(details) => {
          setDriverSetupOpen(false);
          onLaunchDriverMode?.(details);
        }}
        onCancel={() => setDriverSetupOpen(false)}
      />
      <SettingsDrawer
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        {...settingsProps}
      />
      <SessionAnalyticsModal
        open={sessionAnalyticsOpen}
        onClose={() => setSessionAnalyticsOpen(false)}
        ownerId={currentUser?.id ?? "guest"}
      />
      <HistoryModal
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        ownerId={currentUser?.id ?? "guest"}
      />
      <ProfileModal
        open={profileOpen}
        onClose={() => setProfileOpen(false)}
        onAccountDeleted={signOut}
      />
    </div>
  );
}
