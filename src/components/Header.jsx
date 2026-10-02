import Logo from "./Logo.jsx";
import ThemeToggle from "./ThemeToggle.jsx";
import "../styles/header.css";

// The one shared top bar for both the landing page and the app view -
// same logo size, header height, horizontal padding, and sticky
// position in both, so switching between them never produces a visible
// jump (see styles/header.css). `center` holds whatever sits between the
// logo and the theme bulb - the landing page's nav links/mobile menu;
// the app view passes nothing. `onLogoClick`, when given (the app view,
// to return to the landing page), turns the logo into a real button
// instead of a plain mark. `showThemeToggle` defaults on for the landing
// page's own nav bulb - the app view passes false, since it already has
// its own theme toggle overlaid on the camera box (see
// .theme-toggle-on-video in CameraStage.jsx), and showing both at once
// was a duplicate control.
export default function Header({ center, onLogoClick, scrolled = false, showThemeToggle = true }) {
  return (
    <header className={scrolled ? "site-header site-header-scrolled" : "site-header"}>
      <div className="landing-container site-header-inner">
        {onLogoClick ? (
          <button
            type="button"
            className="site-header-logo-btn"
            onClick={onLogoClick}
            aria-label="Back to landing page"
          >
            <Logo size="nav" />
          </button>
        ) : (
          <Logo size="nav" />
        )}
        {center}
        {showThemeToggle && <ThemeToggle />}
      </div>
    </header>
  );
}
