import { useEffect, useRef, useState } from "react";
import { UserIcon, SignOutIcon } from "../icons/Icons.jsx";
import { initialsFor } from "./avatarInitials.js";
import "../../styles/auth.css";

// The sidebar's account slot (and, with variant="compact", the same
// component reused in the landing header and the in-app mobile header -
// see AppShell.jsx's "render twice, hide one via CSS" idiom). A signed-in
// user gets an avatar + name/username that opens a Profile/Sign out menu;
// a guest gets a plain "Guest" label and a "Create account" link, with no
// menu to open - there's nothing to show in one.
export default function AccountMenu({
  currentUser,
  isGuest,
  variant = "sidebar",
  onOpenProfile,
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

  if (!currentUser) {
    // Guest - nothing to open a menu for, just the label and the upgrade link.
    return (
      <div className="account-menu">
        <span className="account-menu-trigger account-menu-trigger-static">
          <span className="auth-avatar" aria-hidden="true">
            <UserIcon />
          </span>
          {variant === "sidebar" && <span className="account-menu-guest-label">Guest</span>}
        </span>
        {onCreateAccount && (
          <button type="button" className="account-menu-item" onClick={onCreateAccount}>
            Create account
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="account-menu" ref={rootRef}>
      <button
        type="button"
        className="account-menu-trigger"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="menu"
        aria-expanded={open}
        title={currentUser.fullName}
      >
        <span className="auth-avatar" aria-hidden="true">
          {initialsFor(currentUser.fullName)}
        </span>
        {variant === "sidebar" && (
          <span className="account-menu-identity">
            <span className="account-menu-name">{currentUser.fullName}</span>
            <span className="account-menu-username">@{currentUser.username}</span>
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
          {onOpenProfile && (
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
              Profile
            </button>
          )}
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
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
