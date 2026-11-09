import Logo from "./Logo.jsx";
import ThemeToggle from "./ThemeToggle.jsx";
import { MenuIcon } from "./icons/Icons.jsx";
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
export default function Header({
  center,
  onLogoClick,
  scrolled = false,
  // App-view only: the app view's own content starts immediately under
  // the header (no transparent hero behind it to protect, unlike the
  // landing page), so it always wants a fully opaque background instead
  // of the scroll-driven translucent one below - otherwise content
  // scrolling underneath would show through. A plain, fully opaque
  // background (no blur needed - it's already solid), taking priority
  // over `scrolled` when both are passed.
  solid = false,
  showThemeToggle = true,
  // App-view only: aligns the header bar with the app shell layout
  alignLogoToSidebar = false,
  // App-view only: whether the sidebar is currently collapsed
  sidebarCollapsed = false,
  // App-view only: whether mobile drawer is open
  isMobileNavOpen = false,
  // App-view nav toggle (hamburger button): operates navigation on both desktop and mobile
  onToggleNav,
  onOpenMobileNav,
}) {
  const headerClassName = solid
    ? "site-header site-header-solid"
    : scrolled
    ? "site-header site-header-scrolled"
    : "site-header";

  const handleNavToggle = onToggleNav || onOpenMobileNav;

  const isMobile = typeof window !== "undefined" && window.innerWidth < 768;
  const navAriaLabel = isMobile
    ? isMobileNavOpen
      ? "Close navigation menu"
      : "Open navigation menu"
    : sidebarCollapsed
    ? "Expand sidebar navigation"
    : "Collapse sidebar navigation";
  const navTitle = isMobile
    ? isMobileNavOpen
      ? "Close menu"
      : "Open menu"
    : sidebarCollapsed
    ? "Expand sidebar"
    : "Collapse sidebar";
  const navAriaExpanded = isMobile ? isMobileNavOpen : !sidebarCollapsed;

  return (
    <header className={headerClassName}>
      <div
        className={
          alignLogoToSidebar ? "site-header-inner site-header-inner-app" : "landing-container site-header-inner"
        }
      >
        {handleNavToggle && (
          <button
            type="button"
            className="site-header-nav-toggle"
            onClick={handleNavToggle}
            aria-label={navAriaLabel}
            title={navTitle}
            aria-expanded={navAriaExpanded}
          >
            <MenuIcon />
          </button>
        )}
        {onLogoClick ? (
          <button
            type="button"
            className="site-header-logo-btn"
            onClick={onLogoClick}
            aria-label="Back to landing page"
          >
            <Logo size="nav" showWordmark={true} />
          </button>
        ) : (
          <Logo size="nav" showWordmark={true} />
        )}
        {center}
        {showThemeToggle && (
          <ThemeToggle className={!center ? "site-header-theme-toggle-end" : undefined} />
        )}
      </div>
    </header>
  );
}
