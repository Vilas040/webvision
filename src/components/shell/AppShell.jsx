import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Header from "../Header.jsx";
import ThemeToggle from "../ThemeToggle.jsx";
import AccountMenu from "../auth/AccountMenu.jsx";
import MobileNavDrawer from "./MobileNavDrawer.jsx";
import {
  HomeIcon,
  CameraIcon,
  ChartIcon,
  ClockIcon,
  SteeringWheelIcon,
  GearIcon,
} from "../icons/Icons.jsx";
import "../../styles/app-shell.css";

// Persisted the same way theme.js persists the user's theme choice - a
// plain localStorage boolean, read once at mount. Only meaningful at
// >=1200px (see .app-sidebar-collapsed in app-shell.css) - below that the
// sidebar is already forced icon-only by the breakpoint itself, so there's
// nothing for this to collapse further.
const SIDEBAR_COLLAPSED_STORAGE_KEY = "webvision.sidebarCollapsed";

function readStoredCollapsed() {
  try {
    return localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

// One source of truth for "what pages/actions exist" - mapped to render
// either the sidebar (>=768px) or the bottom tab bar (<768px); CSS shows
// exactly one per breakpoint, same "render twice, hide one" technique
// already used elsewhere in this app (e.g. the compact video-overlay
// gauge vs. the full sidebar gauge, live-gauge.css). `type: "page"` items
// navigate via `onNavigate`; `type: "action"` items (Home, Driver mode,
// Settings) call their own handler instead and never change `activePage`.
const NAV_ITEMS = [
  { id: "home", label: "Home", shortLabel: "Home", icon: HomeIcon, type: "action" },
  { id: "live", label: "Live", shortLabel: "Live", icon: CameraIcon, type: "page" },
  { id: "analytics", label: "Session analytics", shortLabel: "Analytics", icon: ChartIcon, type: "page" },
  { id: "history", label: "History", shortLabel: "History", icon: ClockIcon, type: "page" },
  { id: "driver-mode", label: "Driver mode", shortLabel: "Driver", icon: SteeringWheelIcon, type: "action", badge: "BETA" },
  { id: "settings", label: "Settings", shortLabel: "Settings", icon: GearIcon, type: "action" },
];

// The bottom tab bar (<768px) only ever holds the 4 items named in the
// redesign spec - Driver mode and Home stay reachable from the in-flow
// controls and the mobile nav drawer, so they don't crowd the mobile tab bar.
const BOTTOM_TAB_ITEMS = NAV_ITEMS.filter((item) => item.id !== "driver-mode" && item.id !== "home");

// One nav item, shared by the sidebar and the bottom tab bar. The
// hover/focus tooltip (`.app-nav-tooltip`) is only ever actually visible
// per CSS while the sidebar is icon-only (768-1199px) or user-collapsed
// (>=1200px, see `collapsed` below) - it's unconditionally rendered here
// (same "render always, let CSS show/hide" idiom as the label itself)
// rather than mounted/unmounted, which is simpler and cheaper than
// tracking hover state in JS.
function NavButton({ item, active, onClick }) {
  const Icon = item.icon;
  return (
    <button
      type="button"
      className={active ? "app-nav-item app-nav-item-active" : "app-nav-item"}
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      data-nav-id={item.id}
    >
      <Icon className="app-nav-icon" />
      <span className="app-nav-label">
        <span>{item.shortLabel || item.label}</span>
        {item.badge && <span className="app-nav-item-badge">{item.badge}</span>}
      </span>
      <span className="app-nav-tooltip" aria-hidden="true">
        {item.label} {item.badge ? `(${item.badge})` : ""}
      </span>
    </button>
  );
}

// The app shell: a slim left sidebar (icons+labels >=1200px, icons only
// 768-1199px) with Live/Session analytics/History/Driver mode/Settings,
// a theme bulb + profile-slot placeholder at the bottom; collapses to a
// bottom tab bar under 768px. Both the sidebar and the bottom bar portal
// straight to document.body (see the detailed comment on this in
// transition.css/driver-mode.css) - required because .page-enter is a
// transform-animated element and becomes the containing block for any
// position:fixed descendant for its entire lifetime, not just its own
// entrance animation. Hidden entirely while Driver mode is active, same
// as the header already was - a full-screen glanceable view has no room
// for navigation chrome, and Driver mode's own Exit button covers getting
// back out.
export default function AppShell({
  activePage,
  onNavigate,
  onOpenSettings,
  onOpenDriverMode,
  onOpenProfile,
  onSignOut,
  onCreateAccount,
  onLogoClick,
  isDriverMode,
  currentUser,
  isGuest,
  children,
}) {
  // Only meaningful at >=1200px - see SIDEBAR_COLLAPSED_STORAGE_KEY's own
  // comment and .app-sidebar-collapsed in app-shell.css.
  const [collapsed, setCollapsed] = useState(readStoredCollapsed);
  // <768px only - the sidebar/bottom-tabs split has no room for a full
  // labeled nav list, so this hamburger-triggered drawer (MobileNavDrawer.jsx)
  // covers it there instead, same NAV_ITEMS as the desktop sidebar.
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, collapsed ? "1" : "0");
    } catch {
      // Storage unavailable (private browsing, quota) - the toggle still
      // works for this session, it just won't be remembered next time.
    }
  }, [collapsed]);

  // Close mobile nav drawer when active page / route changes
  const [prevActivePage, setPrevActivePage] = useState(activePage);
  if (activePage !== prevActivePage) {
    setPrevActivePage(activePage);
    setMobileNavOpen(false);
  }

  function handleNavClick(item) {
    if (item.id === "home") onLogoClick?.();
    else if (item.type === "page") onNavigate(item.id);
    else if (item.id === "driver-mode") onOpenDriverMode();
    else if (item.id === "settings") onOpenSettings();
  }

  return (
    <>
      {!isDriverMode && (
        <Header
          onLogoClick={onLogoClick}
          solid
          showThemeToggle={false}
          alignLogoToSidebar
          sidebarCollapsed={collapsed}
          isMobileNavOpen={mobileNavOpen}
          onToggleNav={() => {
            if (typeof window !== "undefined" && window.innerWidth < 768) {
              setMobileNavOpen((prev) => !prev);
            } else {
              setCollapsed((prev) => !prev);
            }
          }}
          onOpenMobileNav={() => setMobileNavOpen(true)}
          center={
            // The sidebar (below) has its own account slot for >=768px;
            // CSS hides this header copy there and shows it only under
            // 768px, where the sidebar itself is replaced by the bottom
            // tab bar - same "render twice, hide one" idiom as the
            // sidebar/bottom-tabs split itself. The session timer/state
            // pill live in the Live page's own left-column Session card
            // instead of here, so there's no duplicate copy of either.
            <div className="app-header-account-slot">
              <AccountMenu
                variant="compact"
                currentUser={currentUser}
                isGuest={isGuest}
                onOpenProfile={onOpenProfile}
                onOpenSession={() => onNavigate("analytics")}
                onOpenHistory={() => onNavigate("history")}
                onOpenSettings={onOpenSettings}
                onSignOut={onSignOut}
                onCreateAccount={onCreateAccount}
              />
            </div>
          }
        />
      )}

      {!isDriverMode &&
        createPortal(
          <nav className={collapsed ? "app-sidebar app-sidebar-collapsed" : "app-sidebar"} aria-label="Main">
            <div className="app-sidebar-nav">
              {NAV_ITEMS.map((item) => (
                <NavButton
                  key={item.id}
                  item={item}
                  active={item.type === "page" && activePage === item.id}
                  onClick={() => handleNavClick(item)}
                />
              ))}
            </div>
            <div className="app-sidebar-footer">
              <div className="app-sidebar-footer-row">
                <div className="app-sidebar-account-slot">
                  <AccountMenu
                    variant="sidebar"
                    currentUser={currentUser}
                    isGuest={isGuest}
                    onOpenProfile={onOpenProfile}
                    onOpenSession={() => onNavigate("analytics")}
                    onOpenHistory={() => onNavigate("history")}
                    onOpenSettings={onOpenSettings}
                    onSignOut={onSignOut}
                    onCreateAccount={onCreateAccount}
                    popoverDirection="up"
                  />
                </div>
                <ThemeToggle className="app-sidebar-theme-toggle" />
              </div>
            </div>
          </nav>,
          document.body
        )}

      {!isDriverMode &&
        createPortal(
          <nav className="app-bottom-tabs" aria-label="Main">
            {BOTTOM_TAB_ITEMS.map((item) => (
              <NavButton
                key={item.id}
                item={item}
                active={item.type === "page" && activePage === item.id}
                onClick={() => handleNavClick(item)}
              />
            ))}
          </nav>,
          document.body
        )}

      {!isDriverMode && (
        <MobileNavDrawer
          open={mobileNavOpen}
          onClose={() => setMobileNavOpen(false)}
          items={NAV_ITEMS}
          activePage={activePage}
          onNavClick={(item) => {
            handleNavClick(item);
            setMobileNavOpen(false);
          }}
          currentUser={currentUser}
          isGuest={isGuest}
          onOpenProfile={() => {
            onOpenProfile?.();
            setMobileNavOpen(false);
          }}
          onOpenSession={() => {
            onNavigate("analytics");
            setMobileNavOpen(false);
          }}
          onOpenHistory={() => {
            onNavigate("history");
            setMobileNavOpen(false);
          }}
          onOpenSettings={() => {
            onOpenSettings();
            setMobileNavOpen(false);
          }}
          onSignOut={() => {
            onSignOut?.();
            setMobileNavOpen(false);
          }}
          onCreateAccount={() => {
            onCreateAccount?.();
            setMobileNavOpen(false);
          }}
        />
      )}

      <div
        className={
          isDriverMode
            ? "app-shell-body app-shell-body-driver-mode"
            : collapsed
            ? "app-shell-body app-shell-body-sidebar-collapsed"
            : "app-shell-body"
        }
      >
        {children}
      </div>
    </>
  );
}
