import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Header from "../Header.jsx";
import ThemeToggle from "../ThemeToggle.jsx";
import AccountMenu from "../auth/AccountMenu.jsx";
import { formatDuration } from "../../utils/format.js";
import {
  CameraIcon,
  ChartIcon,
  ClockIcon,
  SteeringWheelIcon,
  GearIcon,
} from "../icons/Icons.jsx";
import "../../styles/app-shell.css";

// One source of truth for "what pages/actions exist" - mapped to render
// either the sidebar (>=768px) or the bottom tab bar (<768px); CSS shows
// exactly one per breakpoint, same "render twice, hide one" technique
// already used elsewhere in this app (e.g. the compact video-overlay
// gauge vs. the full sidebar gauge, live-gauge.css). `type: "page"` items
// navigate via `onNavigate`; `type: "action"` items (Driver mode,
// Settings) call their own handler instead and never change `activePage`.
const NAV_ITEMS = [
  { id: "live", label: "Live", icon: CameraIcon, type: "page" },
  { id: "analytics", label: "Session analytics", icon: ChartIcon, type: "page" },
  { id: "history", label: "History", icon: ClockIcon, type: "page" },
  { id: "driver-mode", label: "Driver mode", icon: SteeringWheelIcon, type: "action" },
  { id: "settings", label: "Settings", icon: GearIcon, type: "action" },
];

// The bottom tab bar (<768px) only ever holds the 4 items named in the
// redesign spec - Driver mode stays reachable from the in-flow control
// bar under the camera instead (same as desktop), so it doesn't also
// compete for space in the one-row mobile bar.
const BOTTOM_TAB_ITEMS = NAV_ITEMS.filter((item) => item.id !== "driver-mode");

function useSessionClock(sessionStartTime, sessionActive) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!sessionStartTime || !sessionActive) return undefined;
    function tick() {
      setElapsed((Date.now() - sessionStartTime) / 1000);
    }
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [sessionStartTime, sessionActive]);
  return elapsed;
}

// The header's center slot while in the app view - a running session
// timer + a status pill colored by the current fatigue state. Nothing
// here computes fatigue/session state itself, just displays what AppView
// already tracks.
function SessionStatusBar({ sessionActive, sessionStartTime, fatigueState, fatigueStateClass }) {
  const elapsed = useSessionClock(sessionStartTime, sessionActive);
  if (!sessionActive) return null;
  return (
    <div className="session-status-bar">
      <span className="session-status-timer tabular-nums">{formatDuration(elapsed)}</span>
      <span className={`session-status-pill ${fatigueStateClass}`}>{fatigueState}</span>
    </div>
  );
}

function NavButton({ item, active, onClick }) {
  const Icon = item.icon;
  return (
    <button
      type="button"
      className={active ? "app-nav-item app-nav-item-active" : "app-nav-item"}
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      title={item.label}
      data-nav-id={item.id}
    >
      <Icon className="app-nav-icon" />
      <span className="app-nav-label">{item.label}</span>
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
  scrolled,
  isDriverMode,
  sessionActive,
  sessionStartTime,
  fatigueState,
  fatigueStateClass,
  currentUser,
  isGuest,
  children,
}) {
  function handleNavClick(item) {
    if (item.type === "page") onNavigate(item.id);
    else if (item.id === "driver-mode") onOpenDriverMode();
    else if (item.id === "settings") onOpenSettings();
  }

  return (
    <>
      {!isDriverMode && (
        <Header
          onLogoClick={onLogoClick}
          scrolled={scrolled}
          showThemeToggle={false}
          center={
            <>
              <SessionStatusBar
                sessionActive={sessionActive}
                sessionStartTime={sessionStartTime}
                fatigueState={fatigueState}
                fatigueStateClass={fatigueStateClass}
              />
              {/* The sidebar (below) has its own account slot for
                  >=768px; CSS hides this header copy there and shows it
                  only under 768px, where the sidebar itself is replaced
                  by the bottom tab bar - same "render twice, hide one"
                  idiom as the sidebar/bottom-tabs split itself. */}
              <div className="app-header-account-slot">
                <AccountMenu
                  variant="compact"
                  currentUser={currentUser}
                  isGuest={isGuest}
                  onOpenProfile={onOpenProfile}
                  onSignOut={onSignOut}
                  onCreateAccount={onCreateAccount}
                />
              </div>
            </>
          }
        />
      )}

      {!isDriverMode &&
        createPortal(
          <nav className="app-sidebar" aria-label="Main">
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
              <ThemeToggle className="app-sidebar-theme-toggle" />
              <div className="app-sidebar-account-slot">
                <AccountMenu
                  variant="sidebar"
                  currentUser={currentUser}
                  isGuest={isGuest}
                  onOpenProfile={onOpenProfile}
                  onSignOut={onSignOut}
                  onCreateAccount={onCreateAccount}
                  popoverDirection="up"
                />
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

      <div className="app-shell-body">{children}</div>
    </>
  );
}
