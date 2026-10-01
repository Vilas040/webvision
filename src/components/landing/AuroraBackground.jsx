// The landing page's background: 4 large, soft, blurred gradient blobs
// that drift very slowly, a faint grid, and a subtle noise texture.
// Every piece here is purely decorative (aria-hidden) and sits behind
// everything else via CSS (see .aurora-background in landing-hero.css) -
// this component only renders the layers, all the actual positioning/
// coloring/animation is CSS.
//
// A note on performance: each blob's blur is a STATIC filter value - the
// blur itself is never animated (recalculating a blur every frame is
// expensive). Only `transform: translate() rotate()` moves them (see
// .aurora-blob-* in landing-hero.css), which the browser can animate
// cheaply since it just repositions an already-blurred layer.
export default function AuroraBackground() {
  return (
    <div className="aurora-background" aria-hidden="true">
      <div className="aurora-blob aurora-blob-1" />
      <div className="aurora-blob aurora-blob-2" />
      <div className="aurora-blob aurora-blob-3" />
      <div className="aurora-blob aurora-blob-4" />
      <div className="aurora-grid" />
      <NoiseOverlay />
    </div>
  );
}

// A faint grain texture, drawn once with an SVG <feTurbulence> filter
// (a built-in way to generate noise) instead of loading an external
// image file - this never changes/animates, it's just a static texture
// layered on top at very low opacity to stop large flat color areas from
// looking too clean/digital.
function NoiseOverlay() {
  return (
    <svg className="aurora-noise">
      <filter id="aurora-noise-filter">
        <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" stitchTiles="stitch" />
      </filter>
      <rect width="100%" height="100%" filter="url(#aurora-noise-filter)" />
    </svg>
  );
}
