import { useId } from "react";
import "../styles/logo.css";

// Pixel size of the SVG at each of the two places the logo appears - the
// nav bars (landing top bar, app header) and the landing hero. Same
// viewBox either way, so it stays crisp when scaled up.
const SIZES = {
  nav: 28,
  hero: 72,
};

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

  return (
    <span className={`logo logo-${size}${className ? ` ${className}` : ""}`}>
      <svg
        viewBox="0 0 32 32"
        width={px}
        height={px}
        className={animated ? "logo-mark" : "logo-mark logo-mark-paused"}
        role="img"
        aria-label="WebVision logo"
      >
        <defs>
          {/* One shared gradient definition, reused by every stroked/filled
              part below via url(#...) - this is how a gradient (not just
              a flat color) gets applied to an SVG outline. */}
          <linearGradient id={gradientId} x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#a855f7" />
            <stop offset="1" stopColor="#3b82f6" />
          </linearGradient>
        </defs>

        {/* The eye outline - a simple "lens" shape, two curves meeting at
            two points, rather than a plain circle/ellipse. */}
        <path
          d="M4 16 Q16 6 28 16 Q16 26 4 16 Z"
          fill="none"
          stroke={`url(#${gradientId})`}
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        {/* Iris + pupil */}
        <circle cx="16" cy="16" r="4.2" fill="none" stroke={`url(#${gradientId})`} strokeWidth="1.6" />
        <circle cx="16" cy="16" r="1.6" fill={`url(#${gradientId})`} />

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
