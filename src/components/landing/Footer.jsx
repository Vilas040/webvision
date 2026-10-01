import Logo from "../Logo.jsx";

// A minimal footer - just the logo and one credit line. `[Your name(s)
// here]` is a deliberate placeholder - fill it in with the actual
// student name(s) before this goes anywhere real.
export default function Footer() {
  return (
    <footer className="landing-footer">
      <div className="landing-container landing-footer-inner">
        <Logo size="nav" animated={false} showWordmark={false} />
        <p className="landing-footer-credit">
          WebVision - an MCA final-year project by <strong>[Your name(s) here]</strong>.
        </p>
      </div>
    </footer>
  );
}
