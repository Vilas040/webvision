// Purely decorative: a handful of thin, flowing contour lines that sit
// behind the landing hero's heading, drifting very slowly. `aria-hidden`
// because it carries no information - a screen reader should skip it
// entirely. Kept as its own small component (rather than inline in
// LandingPage.jsx) since it's a chunk of SVG markup, not page structure.
export default function HeroArtwork({ className }) {
  return (
    <svg
      className={`hero-artwork${className ? ` ${className}` : ""}`}
      viewBox="0 0 600 600"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <defs>
        {/* stopColor via inline style, not the plain attribute, so it reads
            the theme's --color-accent-from/-to (see Logo.jsx for the same
            fix and the full reasoning). */}
        <linearGradient id="hero-artwork-gradient" x1="0" y1="0" x2="600" y2="600" gradientUnits="userSpaceOnUse">
          <stop offset="0" style={{ stopColor: "var(--color-accent-from)" }} />
          <stop offset="1" style={{ stopColor: "var(--color-accent-to)" }} />
        </linearGradient>
      </defs>
      {/* One <g> so all three lines drift together as a single slow
          transform animation (see .hero-artwork-drift in landing.css) -
          transform only, per the app-wide motion rule. */}
      <g className="hero-artwork-drift" stroke="url(#hero-artwork-gradient)" fill="none" strokeWidth="1.2">
        <path d="M40 380 C 160 260, 260 500, 420 320 S 620 140, 560 40" opacity="0.35" />
        <path d="M20 460 C 180 380, 240 560, 440 420 S 600 260, 580 140" opacity="0.22" />
        <path d="M60 260 C 200 180, 220 380, 420 220 S 560 60, 500 -20" opacity="0.14" />
      </g>
    </svg>
  );
}
