import Logo from "../Logo.jsx";

// A minimal footer - the small icon-only logo, a thin gradient divider,
// and a two-line credit block (a muted project line, then the larger
// gradient-text byline).
export default function Footer() {
  return (
    <footer className="landing-footer">
      <div className="landing-container landing-footer-inner">
        <Logo size="nav" animated={false} showWordmark={false} />
        <hr className="landing-footer-divider" />
        <p className="landing-footer-credit-line">
          An MCA project at Dayananda Sagar College of Engineering.
        </p>
        <p className="landing-footer-credit-name">Built by Vilas G V</p>
      </div>
    </footer>
  );
}
