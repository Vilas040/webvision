import { useEffect, useRef, useState } from "react";
import { UserIcon, SignOutIcon, ChartIcon, ClockIcon, GearIcon } from "../icons/Icons.jsx";
import { initialsFor } from "./avatarInitials.js";
import "../../styles/auth.css";

// The profile / account menu (available in the landing header, app sidebar,
// and app mobile drawer). A signed-in user or guest gets an avatar trigger
// that opens a unified popover with:
// 1. User identity header (name, username or "Guest User")
// 2. Session analytics, History, and Settings buttons
// 3. Profile button (when signed in)
// 4. Create account link (when guest) or Sign out button (when signed in).
export default function AccountMenu({
  currentUser,
  isGuest,
  variant = "sidebar",
  onOpenProfile,
  onOpenSession,
  onOpenHistory,
  onOpenSettings,
  onSignOut,
  onCreateAccount,
  popoverDirection = "down",
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    function handleClick(event) {
      if (rootRef.current && !rootRef.current.contains(event.target)) setOpen(false);
    }
    function handleKeyDown(event) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", handleClick);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClick);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  if (!currentUser && !isGuest) return null; // callers show their own "Sign in" button in this state

  const displayName = currentUser ? currentUser.fullName : "Guest User";
  const displayHandle = currentUser ? `@${currentUser.username}` : "Local session";

  return (
    <div className="account-menu" ref={rootRef}>
      <button
        type="button"
        className="account-menu-trigger"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="menu"
        aria-expanded={open}
        title={displayName}
      >
        <span className="auth-avatar" aria-hidden="true">
          {currentUser ? initialsFor(currentUser.fullName) : <UserIcon />}
        </span>
        {variant === "sidebar" && (
          <span className="account-menu-identity">
            <span className="account-menu-name">{displayName}</span>
            <span className="account-menu-username">{displayHandle}</span>
          </span>
        )}
      </button>

      {open && (
        <div
          className={
            popoverDirection === "up" ? "account-menu-popover account-menu-popover-up" : "account-menu-popover"
          }
          role="menu"
        >
          {/* Identity Header */}
          <div className="account-menu-header">
            <span className="auth-avatar account-menu-header-avatar" aria-hidden="true">
              {currentUser ? initialsFor(currentUser.fullName) : <UserIcon />}
            </span>
            <div className="account-menu-header-info">
              <span className="account-menu-user-name">{displayName}</span>
              <span className="account-menu-user-handle">{displayHandle}</span>
            </div>
          </div>

          <div className="account-menu-divider" role="separator" />

          {/* Navigation Items */}
          {onOpenSession && (
            <button
              type="button"
              className="account-menu-item"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onOpenSession();
              }}
            >
              <ChartIcon />
              <span>Session analytics</span>
            </button>
          )}

          {onOpenHistory && (
            <button
              type="button"
              className="account-menu-item"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onOpenHistory();
              }}
            >
              <ClockIcon />
              <span>History</span>
            </button>
          )}

          {onOpenSettings && (
            <button
              type="button"
              className="account-menu-item"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onOpenSettings();
              }}
            >
              <GearIcon />
              <span>Settings</span>
            </button>
          )}

          {currentUser && onOpenProfile && (
            <button
              type="button"
              className="account-menu-item"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onOpenProfile();
              }}
            >
              <UserIcon />
              <span>Profile</span>
            </button>
          )}

          {/* Actions Footer */}
          {((currentUser && onSignOut) || (!currentUser && onCreateAccount)) && (
            <div className="account-menu-divider" role="separator" />
          )}

          {!currentUser && onCreateAccount && (
            <button
              type="button"
              className="account-menu-item account-menu-item-primary"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onCreateAccount();
              }}
            >
              <UserIcon />
              <span>Create account</span>
            </button>
          )}

          {currentUser && onSignOut && (
            <button
              type="button"
              className="account-menu-item account-menu-item-danger"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onSignOut();
              }}
            >
              <SignOutIcon />
              <span>Sign out</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
