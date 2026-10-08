import { useEffect, useId, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";

// A hand-authored pixel-art eye: a 32x18 cell grid, classified into regions
// (outline, sclera, iris, pupil, highlight, lashes, a sleepy "ZZZ") by small
// closed-form math against the grid - computed ONCE at module scope, same
// "static geometry, computed once, not per render" rule this codebase used
// for its mesh. Every region becomes exactly one merged <path> (one unit
// square per cell, concatenated), never one element per cell.
const GRID_W = 32;
const GRID_H = 18;
const EYE_CX = 16;
const EYE_CY = 9;
const EYE_A = 11; // half-width of the almond opening
const TOP_H = 5; // upper lid arc height (taller/rounder)
const BOT_H = 4; // lower lid arc height (shallower, but still tall enough that IRIS_R below doesn't poke through it)
const IRIS_R = 3.4;
const PUPIL_R = 1.3; // kept under the first diagonal ring (dist ~1.58) so the pupil is a clean small block, not a plus
const HIGHLIGHT_CELL = [14, 8];
const LASH_CELLS = [
  [26, 5],
  [27, 4],
  [28, 4],
  [27, 6],
];

// True if cell (x, y)'s center falls inside the almond opening - a simple
// quarter-ellipse boundary per column, asymmetric top/bottom so the upper
// lid arcs higher than the lower one (a normal eye shape, not a lens).
function insideLens(x, y) {
  const dx = x + 0.5 - EYE_CX;
  if (Math.abs(dx) > EYE_A) return false;
  const t = Math.max(0, 1 - (dx / EYE_A) ** 2);
  const topBound = TOP_H * Math.sqrt(t);
  const botBound = BOT_H * Math.sqrt(t);
  const dy = y + 0.5 - EYE_CY;
  return dy >= -topBound && dy <= botBound;
}
// A lens cell is part of the OUTLINE ring if any 4-neighbor falls outside
// the lens - gives a clean 1-cell staircase border for free, no separate
// top/bottom-arc bookkeeping needed.
function isOutlineCell(x, y) {
  if (!insideLens(x, y)) return false;
  return !(insideLens(x - 1, y) && insideLens(x + 1, y) && insideLens(x, y - 1) && insideLens(x, y + 1));
}
function irisDist(x, y) {
  return Math.hypot(x + 0.5 - EYE_CX, y + 0.5 - EYE_CY);
}

// Builds one merged <path> `d` string from a list of integer grid cells -
// each cell becomes its own "M x y h1 v1 h-1 Z" unit-square subpath, same
// "merge many cells into one path" trick this codebase's old mesh visual
// used for its node twinkle groups, just squares instead of circle arcs.
function cellsToPath(cells) {
  return cells.map(([x, y]) => `M${x} ${y} h1 v1 h-1 Z`).join(" ");
}

// Classifies every one of the 32x18 cells exactly once, at module load -
// never recomputed per render, per instance, or per frame.
const navyCells = [];
const scleraCells = [];
const irisCells = [];
for (let y = 0; y < GRID_H; y += 1) {
  for (let x = 0; x < GRID_W; x += 1) {
    if (!insideLens(x, y)) continue;
    if (isOutlineCell(x, y)) {
      navyCells.push([x, y]);
      continue;
    }
    const dist = irisDist(x, y);
    if (dist <= PUPIL_R) {
      navyCells.push([x, y]); // pupil - same dark ink as the outline
    } else if (dist <= IRIS_R) {
      irisCells.push([x, y]);
    } else {
      scleraCells.push([x, y]);
    }
  }
}
navyCells.push(...LASH_CELLS);
const highlightCells = [HIGHLIGHT_CELL];
// Remove the highlight cell from whichever region it landed in, so it
// doesn't get painted over by the iris path drawn after it.
const highlightKey = HIGHLIGHT_CELL.join(",");
const irisCellsFinal = irisCells.filter(([x, y]) => `${x},${y}` !== highlightKey);

// A tiny blocky "Z" glyph (3 wide, 4 tall: top bar, a bold 2-cell-wide
// diagonal step, bottom bar - a single 1-cell-wide diagonal read as a
// symmetric "I" at this size, so the diagonal rows are 2 cells thick
// instead), three of them trailing off above the eye - only shown while
// the mood is "high".
function zGlyph(ox, oy) {
  return [
    [ox, oy],
    [ox + 1, oy],
    [ox + 2, oy],
    [ox + 1, oy + 1],
    [ox + 2, oy + 1],
    [ox, oy + 2],
    [ox + 1, oy + 2],
    [ox, oy + 3],
    [ox + 1, oy + 3],
    [ox + 2, oy + 3],
  ];
}
const zzzCells = [...zGlyph(18, 0), ...zGlyph(22, 0), ...zGlyph(26, 0)];

// A few small, scattered cells (inside the sclera/iris area) that flicker
// off for a frame or two during a glitch - filled with the app's own flat
// surface color so they read as a dropped-out notch, not a new hue.
const DROPOUT_CELLS = [
  [10, 8],
  [20, 10],
  [16, 5],
  [22, 8],
];

const NAVY_PATH = cellsToPath(navyCells);
const SCLERA_PATH = cellsToPath(scleraCells);
const IRIS_PATH = cellsToPath(irisCellsFinal);
const HIGHLIGHT_PATH = cellsToPath(highlightCells);
const ZZZ_PATH = cellsToPath(zzzCells);
const DROPOUT_PATH = cellsToPath(DROPOUT_CELLS);

// The lens's own pixel-staircase silhouette, as one clip-path polygon - used
// to clip the animated blink lid so it always follows the almond opening's
// exact stepped boundary instead of just being a plain rectangle. Built by
// scanning each column's inside rows once, same static-geometry rule as
// everything else here.
function buildLensClipPoints() {
  const topPoints = [];
  const bottomPoints = [];
  for (let x = 0; x < GRID_W; x += 1) {
    let minY = null;
    let maxY = null;
    for (let y = 0; y < GRID_H; y += 1) {
      if (!insideLens(x, y)) continue;
      if (minY === null) minY = y;
      maxY = y;
    }
    if (minY === null) continue;
    topPoints.push([x, minY], [x + 1, minY]);
    bottomPoints.push([x, maxY + 1], [x + 1, maxY + 1]);
  }
  return [...topPoints, ...bottomPoints.reverse()];
}
const LENS_CLIP_POINTS = buildLensClipPoints();

const SLICE_COUNT = 4;

// How long the camera idle panel should wait between its own slow blinks -
// calmer and rarer than the hero's 3-5s cadence.
const BLINK_INTERVAL = { hero: [3000, 5000], idle: [5500, 8500] };
const MOOD_INTERVAL = [5000, 6000];
const BURST_INTERVAL = [8000, 12000];
const BLINK_DURATION_MS = 420;
const BURST_DURATION_MS = 300;

function randomBetween([min, max]) {
  return min + Math.random() * (max - min);
}

const MOOD_SEQUENCE = ["alert", "mild", "high"];

// The pixel-art eye itself: blink (hard-stepped), mood loop (hero variant
// only), and the glitch effects tied to both. `onMoodChange` lets the
// caller (EyeHero.jsx) mirror the current mood onto its own HUD State chip.
export default function PixelEye({ variant = "hero", paused = false, onMoodChange }) {
  const uid = useId();
  const contentId = `pixel-eye-content-${uid}`;
  const lensClipId = `pixel-eye-lens-${uid}`;

  const prefersReducedMotion = useReducedMotion();
  const isHero = variant === "hero";

  const [mood, setMood] = useState("alert");
  const [isBlinking, setIsBlinking] = useState(false);
  const [isBurst, setIsBurst] = useState(false);
  const pendingDoubleBlinkRef = useRef(false);
  // Read inside the scheduler's setTimeout chain, which intentionally
  // doesn't restart on every mood change (see the effect below) - a plain
  // closure over `mood` would go stale, so the latest value is mirrored
  // here too, outside render.
  const moodRef = useRef(mood);
  useEffect(() => {
    moodRef.current = mood;
    if (isHero) onMoodChange?.(mood);
  }, [isHero, mood, onMoodChange]);

  // One recursive setTimeout chain drives blink/mood/burst scheduling -
  // never requestAnimationFrame, and fully torn down (no timer left
  // running at all) whenever paused or reduced-motion is active, which is
  // what keeps this at "almost no CPU" offscreen/hidden/app-open.
  useEffect(() => {
    if (prefersReducedMotion || paused) return undefined;
    let cancelled = false;
    let timeoutId;
    const now = Date.now();
    let nextBlinkAt = now + randomBetween(BLINK_INTERVAL[isHero ? "hero" : "idle"]);
    let nextMoodAt = isHero ? now + randomBetween(MOOD_INTERVAL) : Infinity;
    let nextBurstAt = isHero ? now + randomBetween(BURST_INTERVAL) : now + randomBetween([9000, 15000]);

    function fireBlink() {
      setIsBlinking(true);
      if (Math.random() < 0.18) pendingDoubleBlinkRef.current = true;
      setTimeout(() => {
        if (cancelled) return;
        setIsBlinking(false);
        if (pendingDoubleBlinkRef.current) {
          pendingDoubleBlinkRef.current = false;
          setTimeout(() => {
            if (!cancelled) setIsBlinking(true);
          }, 90);
          setTimeout(() => {
            if (!cancelled) setIsBlinking(false);
          }, 90 + BLINK_DURATION_MS);
        }
      }, BLINK_DURATION_MS);
    }
    function fireBurst() {
      setIsBurst(true);
      setTimeout(() => {
        if (!cancelled) setIsBurst(false);
      }, BURST_DURATION_MS);
    }

    function tick() {
      if (cancelled) return;
      const t = Date.now();
      if (t >= nextBlinkAt && moodRef.current !== "high") {
        fireBlink();
        nextBlinkAt = t + randomBetween(BLINK_INTERVAL[isHero ? "hero" : "idle"]);
      }
      if (isHero && t >= nextMoodAt) {
        setMood((prev) => {
          const nextIndex = (MOOD_SEQUENCE.indexOf(prev) + 1) % MOOD_SEQUENCE.length;
          const next = MOOD_SEQUENCE[nextIndex];
          if (prev === "high") fireBurst(); // snaps open with a glitch burst
          return next;
        });
        nextMoodAt = t + randomBetween(MOOD_INTERVAL);
      }
      if (t >= nextBurstAt) {
        fireBurst();
        nextBurstAt = t + randomBetween(isHero ? BURST_INTERVAL : [9000, 15000]);
      }
      const delay = Math.max(250, Math.min(500, Math.min(nextBlinkAt, nextMoodAt, nextBurstAt) - Date.now()));
      timeoutId = setTimeout(tick, delay);
    }
    timeoutId = setTimeout(tick, 300);
    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
    };
  }, [prefersReducedMotion, paused, isHero]);

  const stageClassName = [
    "pixel-eye-stage",
    `pixel-eye-${variant}`,
    isBlinking && "is-blinking",
    isBurst && "is-burst",
    paused && "is-paused",
  ]
    .filter(Boolean)
    .join(" ");

  // The 5 merged regions, reused as-is for the base render AND (via
  // higher-specificity ghost color rules in landing-hero.css) for the two
  // RGB-split ghost copies below - see the comment at the ghost markup.
  const eyeFace = (
    <>
      <path className="pixel-eye-navy" d={NAVY_PATH} />
      <path className="pixel-eye-sclera" d={SCLERA_PATH} />
      <path className="pixel-eye-violet" d={IRIS_PATH} />
      <path className="pixel-eye-highlight" d={HIGHLIGHT_PATH} />
      {isHero && <path className="pixel-eye-zzz" d={ZZZ_PATH} />}
    </>
  );

  return (
    <div
      className={stageClassName}
      // Always fluid (width: 100%, see .pixel-eye-stage/.pixel-eye-hero/
      // .pixel-eye-idle in landing-hero.css) - the CALLER controls the
      // actual rendered size via a wrapper's own width (.eye-hero for the
      // hero, .eye-hero-camera for the idle panel), same pattern the old
      // mesh's width:100%/aspect-ratio box used.
      data-mood={isHero ? mood : undefined}
      aria-hidden="true"
    >
      <div className="pixel-eye-glow" />

      <svg className="pixel-eye-base" viewBox={`0 0 ${GRID_W} ${GRID_H}`} shapeRendering="crispEdges">
        <defs>
          <clipPath id={lensClipId}>
            <polygon points={LENS_CLIP_POINTS.map(([x, y]) => `${x},${y}`).join(" ")} />
          </clipPath>
        </defs>
        <g id={contentId}>{eyeFace}</g>
        <rect className="pixel-eye-lid" x="0" y="0" width={GRID_W} height={GRID_H} clipPath={`url(#${lensClipId})`} />
      </svg>

      {!prefersReducedMotion && (
        <>
          {/* Two real extra copies of the eye content (not a <use> of the
              base) - an SVG <use>'s shadow tree isn't reachable by an
              outside descendant selector, so a rule like
              ".pixel-eye-ghost-cyan .pixel-eye-navy" silently never
              matches it. Direct duplicate paths (cheap: same 5 precomputed
              string constants, no extra geometry work) let the higher-
              specificity ".pixel-eye-ghost-cyan path" rule win instead. */}
          <svg className="pixel-eye-ghost pixel-eye-ghost-cyan" viewBox={`0 0 ${GRID_W} ${GRID_H}`} aria-hidden="true">
            {eyeFace}
          </svg>
          <svg className="pixel-eye-ghost pixel-eye-ghost-magenta" viewBox={`0 0 ${GRID_W} ${GRID_H}`} aria-hidden="true">
            {eyeFace}
          </svg>
          {Array.from({ length: SLICE_COUNT }).map((_, i) => (
            <svg
              key={i}
              className={`pixel-eye-slice pixel-eye-slice-${i}`}
              viewBox={`0 0 ${GRID_W} ${GRID_H}`}
              style={{ "--slice-delay": `${i * 24}ms`, clipPath: `inset(${(i * 100) / SLICE_COUNT}% 0 ${100 - ((i + 1) * 100) / SLICE_COUNT}% 0)` }}
              aria-hidden="true"
            >
              <use href={`#${contentId}`} />
            </svg>
          ))}
          <svg className="pixel-eye-dropout" viewBox={`0 0 ${GRID_W} ${GRID_H}`} aria-hidden="true">
            <path className="pixel-eye-dropout-path" d={DROPOUT_PATH} />
          </svg>
          <div className="pixel-eye-scanline" />
        </>
      )}
    </div>
  );
}
