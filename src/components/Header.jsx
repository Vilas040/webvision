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
  // App-view only: gives the logo button the sidebar's own current
  // width/offset (app-shell.css) so it sits visually above the sidebar
  // column instead of pinned to this shared header's own, different,
  // max-width container. The landing page never passes this.
  alignLogoToSidebar = false,
  // App-view only: whether the sidebar is currently user-collapsed
  // (AppShell.jsx's own `collapsed` state) - narrows the aligned logo
  // button to the rail's 64px width and drops the wordmark, same as the
  // rail itself only ever shows icons once collapsed.
  sidebarCollapsed = false,
  // App-view only, <768px: opens AppShell's MobileNavDrawer. Rendered as a
  // hamburger button before the logo, hidden >=768px via CSS - the landing
  // page never passes this, so it never renders there (it already has its
  // own separate mobile nav sheet).
  onOpenMobileNav,
}) {
  const headerClassName = solid
    ? "site-header site-header-solid"
    : scrolled
    ? "site-header site-header-scrolled"
    : "site-header";
  const logoButtonClassName = [
    "site-header-logo-btn",
    alignLogoToSidebar && "site-header-logo-btn-sidebar-aligned",
    alignLogoToSidebar && sidebarCollapsed && "site-header-logo-btn-sidebar-collapsed",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <header className={headerClassName}>
      <div
        className={
          alignLogoToSidebar ? "site-header-inner site-header-inner-app" : "landing-container site-header-inner"
        }
      >
        {onOpenMobileNav && (
          <button
            type="button"
            className="site-header-mobile-nav-btn"
            onClick={onOpenMobileNav}
            aria-label="Open navigation menu"
          >
            <MenuIcon />
          </button>
        )}
        {onLogoClick ? (
          <button type="button" className={logoButtonClassName} onClick={onLogoClick} aria-label="Back to landing page">
            <Logo size="nav" showWordmark={!(alignLogoToSidebar && sidebarCollapsed)} />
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
