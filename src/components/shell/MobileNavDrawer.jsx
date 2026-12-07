import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import AccountMenu from "../auth/AccountMenu.jsx";
import { CloseIcon } from "../icons/Icons.jsx";
import "../../styles/mobile-nav-drawer.css";

// The <768px nav drawer, opened by the hamburger button Header.jsx renders
// there (see AppShell.jsx's onOpenMobileNav). Covers what the icon-only
// bottom tab bar has no room for - full labeled NAV_ITEMS (including Driver
// mode, which the bottom bar deliberately drops) plus the account slot,
// same content the >=768px sidebar already shows. Modeled on
// SettingsDrawer.jsx's backdrop+portal+Escape pattern, but left-aligned
// (mirrors the sidebar's own side) and extended with the two behaviors a
// nav drawer specifically needs that Settings' drawer doesn't: a focus trap
// (it's the only way to reach navigation while open, so Tab must stay
// inside it) and a body-scroll lock (opening it over page content that's
// often taller than the viewport, unlike Settings' always-short panel).
export default function MobileNavDrawer({
  open,
  onClose,
  items,
  activePage,
  onNavClick,
  currentUser,
  isGuest,
  onOpenProfile,
  onOpenSession,
  onOpenHistory,
  onOpenSettings,
  onSignOut,
  onCreateAccount,
}) {
  const panelRef = useRef(null);

  // Escape-to-close - same convention SettingsDrawer.jsx already uses.
  useEffect(() => {
    if (!open) return undefined;
    function handleKeyDown(event) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  // Close on route change or history navigation
  useEffect(() => {
    if (!open) return undefined;
    function handleRouteChange() {
      onClose();
    }
    window.addEventListener("popstate", handleRouteChange);
    window.addEventListener("hashchange", handleRouteChange);
    return () => {
      window.removeEventListener("popstate", handleRouteChange);
      window.removeEventListener("hashchange", handleRouteChange);
    };
  }, [open, onClose]);

  // Close when activePage changes while drawer is open
  const prevActivePageRef = useRef(activePage);
  useEffect(() => {
    if (prevActivePageRef.current !== activePage) {
      prevActivePageRef.current = activePage;
      if (open) onClose();
    }
  }, [activePage, open, onClose]);

  // Body-scroll lock - the page behind this drawer can be much taller than
  // the viewport (e.g. History/Analytics), so without this the backdrop
  // wouldn't actually stop the page scrolling underneath a touch drag.
  useEffect(() => {
    if (!open) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  // Focus trap - this drawer is the only way to reach navigation while
  // open, so Tab/Shift+Tab must cycle within it instead of escaping to
  // whatever's behind the backdrop. Moves focus inside on open and restores
  // it to whatever had focus before (the hamburger button) on close.
  useEffect(() => {
    if (!open) return undefined;
    const panel = panelRef.current;
    if (!panel) return undefined;
    const previouslyFocused = document.activeElement;

    function focusableElements() {
      return Array.from(
        panel.querySelectorAll('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])')
      );
    }
    focusableElements()[0]?.focus();

    function handleKeyDown(event) {
      if (event.key !== "Tab") return;
      const focusable = focusableElements();
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      previouslyFocused?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  return createPortal(
    <>
      <button
        type="button"
        className="mobile-nav-drawer-backdrop"
        aria-label="Close navigation menu"
        tabIndex={-1}
        onClick={onClose}
      />
      <nav ref={panelRef} className="mobile-nav-drawer" role="dialog" aria-modal="true" aria-label="Navigation">
        <div className="mobile-nav-drawer-header">
          <span className="mobile-nav-drawer-title">Menu</span>
          <button type="button" className="mobile-nav-drawer-close" aria-label="Close navigation menu" onClick={onClose}>
            <CloseIcon />
          </button>
        </div>

        <div className="mobile-nav-drawer-list">
          {items.map((item) => {
            const Icon = item.icon;
            const active = item.type === "page" && activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={active ? "mobile-nav-drawer-item mobile-nav-drawer-item-active" : "mobile-nav-drawer-item"}
                aria-current={active ? "page" : undefined}
                onClick={() => onNavClick(item)}
              >
                <Icon className="mobile-nav-drawer-icon" />
                <span>{item.label}</span>
                {item.badge && <span className="mobile-nav-drawer-badge">{item.badge}</span>}
              </button>
            );
          })}
        </div>

        <div className="mobile-nav-drawer-footer">
          <AccountMenu
            variant="sidebar"
            currentUser={currentUser}
            isGuest={isGuest}
            onOpenProfile={onOpenProfile}
            onOpenSession={onOpenSession}
            onOpenHistory={onOpenHistory}
            onOpenSettings={onOpenSettings}
            onSignOut={onSignOut}
            onCreateAccount={onCreateAccount}
            popoverDirection="up"
          />
        </div>
      </nav>
    </>,
    document.body
  );
}
