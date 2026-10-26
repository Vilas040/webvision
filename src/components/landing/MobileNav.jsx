import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useDelayedUnmount } from "../../utils/useDelayedUnmount.js";
import { MenuIcon, CloseIcon } from "../icons/Icons.jsx";

// Must match the CSS animation duration below (--duration-base, 200ms) -
// this is how long the leaving keyframe gets to actually play before
// useDelayedUnmount removes the sheet/backdrop from the DOM. Hardcoded
// (not read from the CSS variable) because JS can't read a CSS custom
// property without a DOM round-trip, same reasoning as the handful of
// other duration constants already hardcoded elsewhere (e.g.
// SlideToStart.jsx's COMPLETE_ANIMATION_MS).
const SHEET_EXIT_MS = 200;

const MOBILE_NAV_LINKS = [
  { href: "#how-it-works", label: "How it works" },
  { href: "#driver-mode", label: "Driver mode" },
  { href: "#privacy", label: "Privacy" },
];

// The mobile replacement for the plain two-link <nav> (see
// LandingPage.jsx, which renders this and the plain nav side by side and
// lets CSS show exactly one of them per breakpoint - see landing.css).
// Modeled on SettingsDrawer.jsx's popover technique (keyframe entrance +
// a transparent click-outside backdrop + Escape-to-close), with the two
// things that pattern doesn't need for a POPOVER but a primary NAV does:
// an actual exit animation (useDelayedUnmount, same tool AlertToast.jsx
// uses) and closing automatically when a link is tapped.
export default function MobileNav() {
  const [isOpen, setIsOpen] = useState(false);
  const shouldRender = useDelayedUnmount(isOpen, SHEET_EXIT_MS);

  useEffect(() => {
    if (!isOpen) return undefined;
    function handleKeyDown(event) {
      if (event.key === "Escape") setIsOpen(false);
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isOpen]);

  return (
    <div className="mobile-nav">
      <button
        type="button"
        className="mobile-nav-trigger"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-label={isOpen ? "Close menu" : "Open menu"}
        aria-expanded={isOpen}
      >
        {isOpen ? <CloseIcon /> : <MenuIcon />}
      </button>

      {shouldRender && (
        <>
          {/* Portaled to document.body - this is position:fixed, meant to
              dim the real viewport, but App.jsx's .page-enter transition
              wrapper is a containing block for fixed descendants for the
              page's whole lifetime (see the detailed comment on
              .page-enter in transition.css), and .landing's actual
              content is far taller than one screen - so without the
              portal, "inset: 0" would resolve against that whole tall box
              and the backdrop would scroll away with the page instead of
              staying affixed to the screen. The sheet below does NOT need
              this - it's position:absolute anchored to .site-header-
              inner (the shared Header component), a normal
              (non-transformed) ancestor it's still a
              child of, so that anchoring already works correctly. */}
          {createPortal(
            <button
              type="button"
              className={isOpen ? "mobile-nav-backdrop mobile-nav-backdrop-enter" : "mobile-nav-backdrop mobile-nav-backdrop-leaving"}
              aria-label="Close menu"
              tabIndex={-1}
              onClick={() => setIsOpen(false)}
            />,
            document.body
          )}
          <nav
            className={isOpen ? "mobile-nav-sheet mobile-nav-sheet-enter" : "mobile-nav-sheet mobile-nav-sheet-leaving"}
            aria-label="Page sections"
          >
            {MOBILE_NAV_LINKS.map((link) => (
              <a key={link.href} href={link.href} onClick={() => setIsOpen(false)}>
                {link.label}
              </a>
            ))}
          </nav>
        </>
      )}
    </div>
  );
}
