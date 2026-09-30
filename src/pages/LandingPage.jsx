import SlideToStart from "../components/SlideToStart.jsx";
import Logo from "../components/Logo.jsx";
import HeroArtwork from "../components/HeroArtwork.jsx";
import "../styles/landing.css";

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

// The marketing-free landing page: a hero, a 3-step explainer, and a
// privacy note. No login, sign-up, or pricing - `onLaunch` is the only
// way this page does anything, and it's called from three places below
// (the top bar button, the slide-to-start control, and nothing else).
export default function LandingPage({ onLaunch }) {
  return (
    <div className="landing">
      <header className="landing-topbar">
        <Logo size="nav" />
        <nav className="landing-nav" aria-label="Page sections">
          <a href="#how-it-works">How it works</a>
          <a href="#privacy">Privacy</a>
        </nav>
        <button type="button" className="btn btn-primary" onClick={onLaunch}>
          Launch app
        </button>
      </header>

      <section className="landing-hero">
        {/* Decorative background artwork - sits behind the text content,
            see .hero-artwork in landing.css for the layering/positioning. */}
        <HeroArtwork />
        <div className="landing-hero-content">
          <Logo size="hero" className="landing-hero-logo" />
          <h1>Know you're tired before you feel it</h1>
          <p className="landing-tagline">
            WebVision watches for the early signs of drowsiness - through your webcam, in real time.
          </p>
          <p className="landing-privacy-note">
            Your video never leaves this device - all detection runs locally in your browser.
          </p>
          <SlideToStart onComplete={onLaunch} />
        </div>
      </section>

      <section className="landing-section" id="how-it-works">
        <h2>How it works</h2>
        <div className="landing-steps">
          {HOW_IT_WORKS_STEPS.map((step, index) => (
            <div className="card landing-step" key={step.title}>
              <span className="landing-step-number">{index + 1}</span>
              <h3>{step.title}</h3>
              <p>{step.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="landing-section" id="privacy">
        <h2>Privacy</h2>
        <p>
          WebVision runs the face-tracking model directly in your browser - your camera feed is
          never uploaded or sent to any server. Saved session history (scores, blink counts,
          alerts) stays in this browser's own local storage, on this device, unless you export it
          yourself from the History tab.
        </p>
      </section>
    </div>
  );
}
