import { useEffect, useId, useRef, useState } from "react";
import { motion, useMotionValue, useSpring, useReducedMotion } from "motion/react";
import { isTouchDevice } from "../utils/device.js";
import "../styles/logo.css";

// Pixel size of the SVG at each of the places the logo appears - the app
// view's header (nav), the landing page's own (bigger) top bar
// (landing-nav), and the landing hero. Same viewBox either way, so it
// stays crisp when scaled up. landing-nav's actual rendered size is
// further overridden responsively in logo.css (see .logo-landing-nav) -
// this is just its baseline/desktop value.
const SIZES = {
  nav: 28,
  "landing-nav": 46,
  hero: 72,
};

// How far (in px) the pupil is allowed to drift off-center while
// following the cursor - small and fixed, so it reads as "glancing
// toward the cursor", not a cartoon eyeball chasing it around the
// screen.
const PUPIL_MAX_OFFSET = 2.5;

// The ring of small dots "scanning" around the eye - echoes the green
// landmark dots the app itself draws on your face during detection. Each
// entry is an [x, y] point on a circle of radius 13 around the eye's
// center (16, 16), spaced 45 degrees apart - worked out once by hand
// (13 * cos/sin of 0/45/90.../315 degrees) rather than computed at
// runtime, since these never change.
const SCAN_DOTS = [
  [29, 16],
  [25.2, 25.2],
  [16, 29],
  [6.8, 25.2],
  [3, 16],
  [6.8, 6.8],
  [16, 3],
  [25.2, 6.8],
];

// WebVision's logo: a stylized eye (an almond-shaped outline + iris +
// pupil) with that ring of scan dots around it, in the app's purple-to-
// blue gradient, next to a bold wordmark. Used both small (in the nav
// headers) and large (the landing hero) via the `size` prop.
export default function Logo({ size = "nav", animated = true, showWordmark = true, className }) {
  // useId() gives each <Logo> instance its own unique id suffix, so if
  // more than one logo is ever on the page at once (e.g. during the
  // landing<->app crossfade, briefly), their <linearGradient> ids don't
  // collide - an SVG gradient referenced by a duplicate id can render
  // incorrectly.
  const uid = useId();
  const gradientId = `logo-gradient-${uid}`;
  const px = SIZES[size] ?? SIZES.nav;
  const svgRef = useRef(null);
  const prefersReducedMotion = useReducedMotion();

  // The blink/ring loop (CSS, see .logo-eye/.logo-ring in logo.css) pauses
  // whenever the tab isn't visible - entirely self-contained here so the
  // logo behaves identically no matter which page mounts it, rather than
  // depending on a caller-provided `animated` flag for this (that prop
  // still exists for Footer.jsx's deliberately-static icon mark, see
  // isPaused below).
  const [tabHidden, setTabHidden] = useState(() => document.hidden);
  useEffect(() => {
    function handleVisibilityChange() {
      setTabHidden(document.hidden);
    }
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => document.removeEventListener("visibilitychange", handleVisibilityChange);
  }, []);
  // Reduced motion is also already covered app-wide by the blanket CSS
  // rule in index.css (which explicitly calls out "the logo's rotating
  // ring") - checked again here too so the component's own pause state is
  // explicit and doesn't rely solely on that global rule.
  const isPaused = !animated || tabHidden || prefersReducedMotion;

  // The pupil's cursor-follow offset - a Motion "motion value" (not
  // React state), so it updates every pointermove without triggering a
  // re-render; useSpring eases it toward each new target instead of
  // snapping, same technique as useMagneticHover.js.
  const pupilX = useMotionValue(0);
  const pupilY = useMotionValue(0);
  const pupilSpringX = useSpring(pupilX, { stiffness: 300, damping: 24, mass: 0.4 });
  const pupilSpringY = useSpring(pupilY, { stiffness: 300, damping: 24, mass: 0.4 });

  useEffect(() => {
    // Desktop/mouse only (same guard as useMagneticHover.js), skipped
    // entirely when animated={false} (e.g. Footer.jsx's static icon mark)
    // or under prefers-reduced-motion - never attaches a listener in any
    // of those cases, rather than attaching one that just does nothing.
    if (!animated || prefersReducedMotion) return undefined;
    if (isTouchDevice()) return undefined;
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return undefined;

    function handlePointerMove(event) {
      const svg = svgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      const dx = event.clientX - (rect.left + rect.width / 2);
      const dy = event.clientY - (rect.top + rect.height / 2);
      // Normalized to a FIXED small length, not scaled by distance - the
      // pupil always nudges the same small amount toward the cursor's
      // direction, whether the cursor is right next to the logo or clear
      // across the screen.
      const distance = Math.hypot(dx, dy) || 1;
      pupilX.set((dx / distance) * PUPIL_MAX_OFFSET);
      pupilY.set((dy / distance) * PUPIL_MAX_OFFSET);
    }

    window.addEventListener("pointermove", handlePointerMove);
    return () => window.removeEventListener("pointermove", handlePointerMove);
  }, [animated, prefersReducedMotion, pupilX, pupilY]);

  return (
    <span className={`logo logo-${size}${className ? ` ${className}` : ""}`}>
      <svg
        ref={svgRef}
        viewBox="0 0 32 32"
        width={px}
        height={px}
        className={isPaused ? "logo-mark logo-mark-paused" : "logo-mark"}
        role="img"
        aria-label="WebVision logo"
      >
        <defs>
          {/* One shared gradient definition, reused by every stroked/filled
              part below via url(#...) - this is how a gradient (not just
              a flat color) gets applied to an SVG outline. */}
          {/* stopColor set via inline style (not the plain attribute) so it
              can read the theme's CSS variables - --color-accent-from/-to
              are the same two stops as --gradient-accent, defined per-theme
              in index.css, which an SVG presentation attribute can't see. */}
          <linearGradient id={gradientId} x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
            <stop offset="0" style={{ stopColor: "var(--color-accent-from)" }} />
            <stop offset="1" style={{ stopColor: "var(--color-accent-to)" }} />
          </linearGradient>
        </defs>

        {/* The whole eye - outline + iris + pupil - grouped together so
            the blink (see .logo-eye in styles/logo.css) pinches the
            entire eye shut, not just the iris/pupil inside it. */}
        <g className="logo-eye">
          {/* The eye outline - a simple "lens" shape, two curves meeting
              at two points, rather than a plain circle/ellipse. */}
          <path
            d="M4 16 Q16 6 28 16 Q16 26 4 16 Z"
            fill="none"
            stroke={`url(#${gradientId})`}
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <circle cx="16" cy="16" r="4.2" fill="none" stroke={`url(#${gradientId})`} strokeWidth="1.6" />
          {/* The pupil - a motion.circle so the cursor-follow spring
              above can move it via transform (x/y), never by rewriting
              cx/cy directly. */}
          <motion.circle
            cx="16"
            cy="16"
            r="1.6"
            fill={`url(#${gradientId})`}
            style={{ x: pupilSpringX, y: pupilSpringY }}
          />
        </g>

        {/* The scanning dot ring - this <g> is what actually rotates (see
            .logo-ring in styles/logo.css) - transform only, per the
            app-wide "animate transform/opacity only" rule. */}
        <g className="logo-ring">
          {SCAN_DOTS.map(([x, y]) => (
            <circle key={`${x}-${y}`} cx={x} cy={y} r="1" fill={`url(#${gradientId})`} />
          ))}
        </g>
      </svg>
      {showWordmark && <span className="logo-wordmark">WebVision</span>}
    </span>
  );
}
