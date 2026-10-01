import { motion, useReducedMotion } from "motion/react";
import SlideToStart from "../components/SlideToStart.jsx";
import Logo from "../components/Logo.jsx";
import AuroraBackground from "../components/landing/AuroraBackground.jsx";
import FaceMeshHero from "../components/landing/FaceMeshHero.jsx";
import Marquee from "../components/landing/Marquee.jsx";
import FeatureGrid from "../components/landing/FeatureGrid.jsx";
import PrivacyCounter from "../components/landing/PrivacyCounter.jsx";
import Footer from "../components/landing/Footer.jsx";
import { useMagneticHover } from "../hooks/useMagneticHover.js";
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
// grid, a 3-step explainer, a privacy section, a closing call to action,
// and a footer. No login, sign-up, or pricing - `onLaunch` is the only
// way this page does anything (the top-bar button, both slide-to-enter
// controls, and nothing else all call it).
export default function LandingPage({ onLaunch }) {
  const prefersReducedMotion = useReducedMotion();
  // The magnetic hover effect (desktop/mouse only - see the hook itself)
  // applied to just the two most prominent calls to action, not every
  // button on the page. Destructured into flat variables (rather than
  // passing navCta.ref/navCta.style straight into the JSX below) so
  // there's no nested property access on a ref for the linter to trip
  // over.
  const { ref: navCtaRef, style: navCtaStyle } = useMagneticHover();
  const { ref: finalCtaRef, style: finalCtaStyle } = useMagneticHover();

  return (
    <div className="landing">
      <header className="landing-topbar">
        <div className="landing-container landing-topbar-inner">
          <Logo size="nav" />
          <nav className="landing-nav" aria-label="Page sections">
            <a href="#how-it-works">How it works</a>
            <a href="#privacy">Privacy</a>
          </nav>
          <motion.button
            type="button"
            ref={navCtaRef}
            style={navCtaStyle}
            className="btn btn-primary btn-shine"
            onClick={onLaunch}
          >
            Launch app
          </motion.button>
        </div>
      </header>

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
            <motion.div
              initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.7 }}
            >
              <SlideToStart onComplete={onLaunch} />
            </motion.div>
          </div>
          <FaceMeshHero className="hero-visual" />
        </div>
      </section>

      {/* --- Signal marquee ----------------------------------------------- */}
      <Marquee />

      {/* --- Features (bento grid) ------------------------------------------ */}
      <section className="landing-section">
        <div className="landing-container">
          <h2>What it watches for</h2>
          <FeatureGrid />
        </div>
      </section>

      {/* --- How it works, with a line that draws on scroll ------------------ */}
      <section className="landing-section" id="how-it-works">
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
              viewport={{ once: true, amount: 0.5 }}
              transition={{ duration: prefersReducedMotion ? 0 : 1, ease: "easeInOut" }}
              style={{ originX: 0 }}
              aria-hidden="true"
            />
            <div className="landing-steps">
              {HOW_IT_WORKS_STEPS.map((step, index) => (
                <motion.div
                  className="card landing-step"
                  key={step.title}
                  initial={prefersReducedMotion ? false : { opacity: 0, y: 20 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.4 }}
                  transition={{
                    duration: prefersReducedMotion ? 0 : 0.5,
                    delay: prefersReducedMotion ? 0 : index * 0.15,
                  }}
                >
                  <span className="landing-step-number">{index + 1}</span>
                  <h3>{step.title}</h3>
                  <p>{step.body}</p>
                </motion.div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* --- Privacy ----------------------------------------------------- */}
      <section className="landing-section" id="privacy">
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

      {/* --- Final call to action ------------------------------------------ */}
      <section className="landing-section final-cta">
        <div className="landing-container">
          <h2>Ready when you are</h2>
          <p className="landing-tagline">No account, no setup - just your camera and ten seconds.</p>
          <SlideToStart onComplete={onLaunch} />
          <motion.button
            type="button"
            ref={finalCtaRef}
            style={finalCtaStyle}
            className="btn btn-secondary btn-shine final-cta-button"
            onClick={onLaunch}
          >
            Or just launch the app
          </motion.button>
        </div>
      </section>

      <Footer />
    </div>
  );
}
