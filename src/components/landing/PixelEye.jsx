import { forwardRef, useEffect, useId, useImperativeHandle, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";

// A hand-authored pixel-art eye: a 72x40 cell grid (fine enough for thin,
// 1-cell lines instead of a thick sticker outline), classified into regions
// (outline, translucent fill, 3-ring iris, pupil, highlight, corner nodes, a
// sleepy "ZZZ") by small closed-form math against the grid - computed ONCE
// at module scope, same "static geometry, computed once, not per render"
// rule this codebase used for its mesh. Every region becomes exactly one
// merged <path> (one unit square per cell, concatenated), never one element
// per cell.
const GRID_W = 72;
const GRID_H = 40;
const EYE_CX = 36;
const EYE_CY = 20; // also the eyelids' hinge row - see the lid-split comment below
const EYE_A = 22; // half-width of the almond lens -> 44 cells wide
const EYE_H = 10; // half-height, symmetric top/bottom -> 20 cells tall
const PLATEAU_HALF_W = 6; // the flat top/bottom segment's half-width (12 cells flat)
const TIP_HALF_H = 1; // half-height the stepped sides taper down to at the pointed tips
const IRIS_OUTER_R = 5.5; // violet ring
const IRIS_INNER_R = 4; // cyan-blue ring/gap
const PUPIL_R = 3; // dark pupil
const HIGHLIGHT_OFFSET_X = 1.6; // the highlight notch's own center, offset up-right from the
const HIGHLIGHT_OFFSET_Y = -1.6; // pupil's center - carved OUT of the pupil disk below, not painted on top
const HIGHLIGHT_R = 1.3;
const GAZE_MAX_X = 12; // cells - pointer-tracking clamp (idle glances stay well under this)
const GAZE_MAX_Y = 6;

// True if cell (x, y)'s center falls inside the almond lens: pointed tips
// at the left/right extremes, stepped diagonal sides rising toward a flat,
// wider top/bottom plateau at the center - mirrored top/bottom (unlike the
// old quarter-ellipse this replaces), so the lid hinge at EYE_CY is exactly
// the shape's own vertical center (see the lid-split comment below for why
// that symmetry is what makes a full blink close to a single line between
// the two tips, with no special-casing needed).
function lensHalfHeight(absDx) {
  if (absDx >= EYE_A) return 0;
  if (absDx <= PLATEAU_HALF_W) return EYE_H;
  const t = (absDx - PLATEAU_HALF_W) / (EYE_A - PLATEAU_HALF_W);
  return EYE_H - t * (EYE_H - TIP_HALF_H);
}
function insideLens(x, y) {
  const absDx = Math.abs(x + 0.5 - EYE_CX);
  if (absDx > EYE_A) return false;
  const dy = y + 0.5 - EYE_CY;
  return Math.abs(dy) <= lensHalfHeight(absDx);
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
// The highlight notch: a small bite taken out of the pupil disk (not
// painted over it), offset up-right from the pupil's own center - reads as
// a glint, same as the reference icon's notch.
function isHighlightCell(x, y) {
  return Math.hypot(x + 0.5 - (EYE_CX + HIGHLIGHT_OFFSET_X), y + 0.5 - (EYE_CY + HIGHLIGHT_OFFSET_Y)) <= HIGHLIGHT_R;
}

// Builds one merged <path> `d` string from a list of integer grid cells -
// each cell becomes its own "M x y h1 v1 h-1 Z" unit-square subpath, same
// "merge many cells into one path" trick this codebase's old mesh visual
// used for its node twinkle groups, just squares instead of circle arcs.
function cellsToPath(cells) {
  return cells.map(([x, y]) => `M${x} ${y} h1 v1 h-1 Z`).join(" ");
}

// The lens's own extremities (left tip, right tip, top/bottom center),
// scanned once directly from insideLens - rather than hand-guessed
// coordinates, so NODE_CELLS/LASH_CELLS below stay correct through any
// later tuning of the shape constants above.
function findLensExtremes() {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let y = 0; y < GRID_H; y += 1) {
    for (let x = 0; x < GRID_W; x += 1) {
      if (!insideLens(x, y)) continue;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
  }
  return { minX, maxX, minY, maxY };
}
const { minX: LENS_MIN_X, maxX: LENS_MAX_X, minY: LENS_MIN_Y, maxY: LENS_MAX_Y } = findLensExtremes();

// A few trailing "lash" strokes off the outer (right) corner - decorative
// ink, painted with the outline's own gradient/glow.
const LASH_CELLS = [
  [LENS_MAX_X - 1, EYE_CY - 9],
  [LENS_MAX_X + 1, EYE_CY - 11],
  [LENS_MAX_X + 3, EYE_CY - 11],
  [LENS_MAX_X + 1, EYE_CY - 7],
];

// Classifies every one of the 72x40 cells exactly once, at module load -
// never recomputed per render, per instance, or per frame.
const outlineCells = [];
const fillCells = [];
const irisOuterCells = [];
const irisInnerCells = [];
const pupilCells = [];
const highlightCells = [];
for (let y = 0; y < GRID_H; y += 1) {
  for (let x = 0; x < GRID_W; x += 1) {
    if (!insideLens(x, y)) continue;
    if (isOutlineCell(x, y)) {
      outlineCells.push([x, y]);
      continue;
    }
    // Fill covers the WHOLE interior (not just the area outside the iris'
    // rest position) - the iris/pupil group is painted on top of it and
    // moves independently for glances/pointer-tracking, so if fill had a
    // hole only at the iris's resting spot, that hole would stay fixed in
    // place and show through as an empty gap the moment the iris moved
    // away from it.
    fillCells.push([x, y]);
    const dist = irisDist(x, y);
    if (dist <= PUPIL_R) {
      (isHighlightCell(x, y) ? highlightCells : pupilCells).push([x, y]);
    } else if (dist <= IRIS_INNER_R) {
      irisInnerCells.push([x, y]);
    } else if (dist <= IRIS_OUTER_R) {
      irisOuterCells.push([x, y]);
    }
  }
}
outlineCells.push(...LASH_CELLS);

// 4 small 2x2 "node" clusters at the lens's own extremities (left tip,
// right tip, top/bottom center) - tiny glowing marks echoing the HUD's own
// corner brackets, always visible (never clipped by the lid).
const NODE_CELLS = [
  [LENS_MIN_X, EYE_CY - 1],
  [LENS_MIN_X + 1, EYE_CY - 1],
  [LENS_MIN_X, EYE_CY],
  [LENS_MIN_X + 1, EYE_CY],
  [LENS_MAX_X - 1, EYE_CY - 1],
  [LENS_MAX_X, EYE_CY - 1],
  [LENS_MAX_X - 1, EYE_CY],
  [LENS_MAX_X, EYE_CY],
  [EYE_CX - 1, LENS_MIN_Y],
  [EYE_CX, LENS_MIN_Y],
  [EYE_CX - 1, LENS_MIN_Y + 1],
  [EYE_CX, LENS_MIN_Y + 1],
  [EYE_CX - 1, LENS_MAX_Y - 1],
  [EYE_CX, LENS_MAX_Y - 1],
  [EYE_CX - 1, LENS_MAX_Y],
  [EYE_CX, LENS_MAX_Y],
];

// A tiny blocky "Z" glyph (3 wide, 4 tall: top bar, a bold 2-cell-wide
// diagonal step, bottom bar) - three of them trailing off above the eye,
// only shown while the mood is "high".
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
const zzzCells = [...zGlyph(44, 0), ...zGlyph(51, 0), ...zGlyph(58, 0)];

// A few small, scattered cells (inside the fill area) that flicker off for
// a frame or two during a glitch - filled with the app's own flat surface
// color so they read as a dropped-out notch, not a new hue.
const DROPOUT_CELLS = [
  [22, 16],
  [48, 24],
  [44, 13],
  [28, 27],
];

const OUTLINE_PATH = cellsToPath(outlineCells);
const FILL_PATH = cellsToPath(fillCells);
const IRIS_OUTER_PATH = cellsToPath(irisOuterCells);
const IRIS_INNER_PATH = cellsToPath(irisInnerCells);
const PUPIL_PATH = cellsToPath(pupilCells);
const HIGHLIGHT_PATH = cellsToPath(highlightCells);
const NODE_PATH = cellsToPath(NODE_CELLS);
const ZZZ_PATH = cellsToPath(zzzCells);
const DROPOUT_PATH = cellsToPath(DROPOUT_CELLS);

// The lens's own pixel-staircase silhouette, as one clip-path polygon -
// used to clip the gaze group (iris/pupil/highlight) so it always stays
// inside the almond opening even when translated for a glance/pointer
// look, instead of poking out past the lid/outline. Built by scanning each
// column's inside rows once, same static-geometry rule as everything else
// here.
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

// Same scan, but split at the hinge row (EYE_CY) - gives the top lid's own
// silhouette (lens ∩ upper half) and the bottom lid's (lens ∩ lower half),
// so each can be clipped+scaled independently (see the lid-split comment
// on the component below).
function buildHalfClipPoints(which) {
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
    const effMinY = which === "top" ? minY : Math.max(minY, EYE_CY);
    const effMaxY = which === "top" ? Math.min(maxY + 1, EYE_CY) : maxY + 1;
    if (effMaxY <= effMinY) continue;
    topPoints.push([x, effMinY], [x + 1, effMinY]);
    bottomPoints.push([x, effMaxY], [x + 1, effMaxY]);
  }
  return [...topPoints, ...bottomPoints.reverse()];
}
const TOP_LID_CLIP_POINTS = buildHalfClipPoints("top");
const BOTTOM_LID_CLIP_POINTS = buildHalfClipPoints("bottom");

// The "lash" line for each lid: a thin 1-cell-tall brighter row sitting
// exactly at that lid's own hinge-most edge (row EYE_CY-1 for the top lid,
// EYE_CY for the bottom), plus a handful of short perpendicular ticks for
// eyelash texture. Each lash path is rendered with the SAME transform
// class as its lid's covering rect (see landing-hero.css) - since it sits
// at that rect's own un-scaled edge, it rides along exactly where the
// visible lid boundary currently is as the lid opens/closes, with no extra
// per-frame math (see the comment on .pixel-eye-lid-top/-bottom in
// landing-hero.css for why the shared transform-origin makes this work).
const LASH_TICK_XS = [20, 28, 44, 52];
function buildLashCells(row, tickRow) {
  const cells = [];
  for (let x = 0; x < GRID_W; x += 1) {
    if (insideLens(x, row)) cells.push([x, row]);
  }
  for (const x of LASH_TICK_XS) {
    if (insideLens(x, tickRow)) cells.push([x, tickRow]);
  }
  return cells;
}
const TOP_LASH_PATH = cellsToPath(buildLashCells(EYE_CY - 1, EYE_CY - 2));
const BOTTOM_LASH_PATH = cellsToPath(buildLashCells(EYE_CY, EYE_CY + 1));

const SLICE_COUNT = 4;

// How long the camera idle panel should wait between its own slow blinks -
// calmer and rarer than the hero's 3-5s cadence.
const BLINK_INTERVAL = { hero: [3000, 5000], idle: [5500, 8500] };
const GLANCE_INTERVAL = [3000, 6000];
const MOOD_INTERVAL = [2000, 2700]; // 3 states -> ~6-8s per full mood loop
const BURST_INTERVAL = [8000, 12000];
const BLINK_DURATION_MS = 360;
const BURST_DURATION_MS = 300;
const GLANCE_HOLD_MS = 1000;
const SACCADE_HOLD_MS = 180;

function randomBetween([min, max]) {
  return min + Math.random() * (max - min);
}
function clampGaze(dx, dy) {
  return [Math.max(-GAZE_MAX_X, Math.min(GAZE_MAX_X, Math.round(dx))), Math.max(-GAZE_MAX_Y, Math.min(GAZE_MAX_Y, Math.round(dy)))];
}

const MOOD_SEQUENCE = ["alert", "mild", "high"];

// The pixel-art eye itself: blink (hard-stepped), idle glances/saccades,
// mood loop (hero variant only), and the glitch effects tied to blink/mood.
// `onMoodChange`/`onLidChange`/`onAction` let the caller (EyeHero.jsx)
// mirror the eye's real state onto its own HUD chips. A forwarded ref
// exposes `setPointerActive`/`setGazeOffset` so EyeHero's OWN pointermove
// listener (it already owns the bounding-box math for its mouse-parallax
// tilt) can drive the iris without this component needing to know
// anything about pointer events itself.
const PixelEye = forwardRef(function PixelEye({ variant = "hero", paused = false, onMoodChange, onLidChange, onAction }, ref) {
  const uid = useId();
  const contentId = `pixel-eye-content-${uid}`;
  const lensClipId = `pixel-eye-lens-${uid}`;
  const topClipId = `pixel-eye-lid-top-clip-${uid}`;
  const bottomClipId = `pixel-eye-lid-bottom-clip-${uid}`;
  const outlineGradId = `pixel-eye-outline-grad-${uid}`;

  const prefersReducedMotion = useReducedMotion();
  const isHero = variant === "hero";

  const stageRef = useRef(null);
  const [mood, setMood] = useState("alert");
  const [isBlinking, setIsBlinking] = useState(false);
  const [isBurst, setIsBurst] = useState(false);
  const [gazeDirection, setGazeDirection] = useState("center");
  const [isTracking, setIsTracking] = useState(false);
  const [actionTag, setActionTag] = useState(null);
  const [cellPx, setCellPx] = useState(null);
  const pendingDoubleBlinkRef = useRef(false);
  const pointerActiveRef = useRef(false);

  // Measures the stage's actually-available width and snaps the rendered
  // SVGs to a whole-number pixel size that's also a whole multiple of
  // GRID_W/GRID_H cells - a fluid width:100% box can land the grid on
  // fractional/half pixels (blur despite shape-rendering: crispEdges
  // below), whole-pixel cells can't. The outer .pixel-eye-stage box stays
  // fluid for layout purposes; only the crisp SVGs themselves (see
  // .pixel-eye-crisp-stack in landing-hero.css) get this explicit size,
  // centered within that box.
  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (!width) return;
      const cell = Math.max(1, Math.floor(width / GRID_W));
      setCellPx((prev) => (prev === cell ? prev : cell));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const svgPxStyle = cellPx ? { width: cellPx * GRID_W, height: cellPx * GRID_H } : undefined;
  // Read inside the scheduler's setTimeout chain, which intentionally
  // doesn't restart on every mood change (see the effect below) - a plain
  // closure over `mood` would go stale, so the latest value is mirrored
  // here too, outside render.
  const moodRef = useRef(mood);
  useEffect(() => {
    moodRef.current = mood;
    if (isHero) onMoodChange?.(mood);
  }, [isHero, mood, onMoodChange]);

  const lidLevel = mood === "high" || isBlinking ? "closed" : mood === "mild" ? "half" : "open";
  useEffect(() => {
    if (isHero) onLidChange?.(lidLevel);
  }, [isHero, lidLevel, onLidChange]);
  useEffect(() => {
    if (isHero) onAction?.(actionTag);
  }, [isHero, actionTag, onAction]);

  // Imperative API for EyeHero's pointer handler - writes the gaze CSS
  // vars directly on the stage div (inherited by every descendant,
  // including the RGB-split ghosts and the <use>-based glitch slices,
  // through normal CSS custom-property inheritance) rather than going
  // through React state, so a throttled pointermove never triggers a
  // re-render here.
  useImperativeHandle(
    ref,
    () => ({
      setPointerActive(active) {
        pointerActiveRef.current = active;
        setIsTracking(active);
        setActionTag(active ? "TRACKING" : null);
      },
      setGazeOffset(dxCells, dyCells) {
        if (!stageRef.current) return;
        const [dx, dy] = clampGaze(dxCells, dyCells);
        stageRef.current.style.setProperty("--gaze-x", dx);
        stageRef.current.style.setProperty("--gaze-y", dy);
      },
    }),
    [],
  );

  // One recursive setTimeout chain drives blink/glance/mood/burst
  // scheduling - never requestAnimationFrame, and fully torn down (no
  // timer left running at all) whenever paused or reduced-motion is
  // active, which is what keeps this at "almost no CPU" offscreen/hidden/
  // app-open.
  useEffect(() => {
    if (prefersReducedMotion || paused) return undefined;
    let cancelled = false;
    let timeoutId;
    const now = Date.now();
    let nextBlinkAt = now + randomBetween(BLINK_INTERVAL[isHero ? "hero" : "idle"]);
    let nextGlanceAt = now + randomBetween(GLANCE_INTERVAL);
    let nextMoodAt = isHero ? now + randomBetween(MOOD_INTERVAL) : Infinity;
    let nextBurstAt = isHero ? now + randomBetween(BURST_INTERVAL) : now + randomBetween([9000, 15000]);

    function ambientTag() {
      return pointerActiveRef.current ? "TRACKING" : null;
    }
    function fireBlink() {
      setIsBlinking(true);
      setActionTag("BLINK");
      if (Math.random() < 0.18) pendingDoubleBlinkRef.current = true;
      setTimeout(() => {
        if (cancelled) return;
        setIsBlinking(false);
        setActionTag(ambientTag());
        if (pendingDoubleBlinkRef.current) {
          pendingDoubleBlinkRef.current = false;
          setTimeout(() => {
            if (!cancelled) {
              setIsBlinking(true);
              setActionTag("BLINK");
            }
          }, 90);
          setTimeout(() => {
            if (!cancelled) {
              setIsBlinking(false);
              setActionTag(ambientTag());
            }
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
    function fireGlance() {
      if (pointerActiveRef.current) return;
      const isSaccade = Math.random() < 0.3;
      const magnitude = isSaccade ? 1 : Math.round(randomBetween([4, 10]));
      const dirX = Math.random() < 0.5 ? -1 : 1;
      const hasVertical = !isSaccade && Math.random() < 0.35;
      const dy = hasVertical ? Math.round(randomBetween([1, 3])) * (Math.random() < 0.5 ? -1 : 1) : 0;
      const [dx, cdy] = clampGaze(magnitude * dirX, dy);
      stageRef.current?.style.setProperty("--gaze-x", dx);
      stageRef.current?.style.setProperty("--gaze-y", cdy);
      if (!isSaccade) {
        setGazeDirection(dx < 0 ? "left" : "right");
        setActionTag(dx < 0 ? "LOOK LEFT" : "LOOK RIGHT");
      }
      setTimeout(
        () => {
          if (cancelled || pointerActiveRef.current) return;
          stageRef.current?.style.setProperty("--gaze-x", 0);
          stageRef.current?.style.setProperty("--gaze-y", 0);
          setGazeDirection("center");
          if (!isSaccade) setActionTag(ambientTag());
        },
        isSaccade ? SACCADE_HOLD_MS : GLANCE_HOLD_MS,
      );
    }

    function tick() {
      if (cancelled) return;
      const t = Date.now();
      if (t >= nextBlinkAt && moodRef.current !== "high") {
        fireBlink();
        nextBlinkAt = t + randomBetween(BLINK_INTERVAL[isHero ? "hero" : "idle"]);
      }
      if (t >= nextGlanceAt && moodRef.current !== "high") {
        fireGlance();
        nextGlanceAt = t + randomBetween(GLANCE_INTERVAL);
      }
      if (isHero && t >= nextMoodAt) {
        setMood((prev) => {
          const nextIndex = (MOOD_SEQUENCE.indexOf(prev) + 1) % MOOD_SEQUENCE.length;
          const next = MOOD_SEQUENCE[nextIndex];
          // Snaps open with a glitch burst, UNLESS the pointer is currently
          // tracking - the mood still advances either way, only the burst
          // itself is held back while the eye should read as calm/focused.
          if (prev === "high" && !pointerActiveRef.current) fireBurst();
          return next;
        });
        nextMoodAt = t + randomBetween(MOOD_INTERVAL);
      }
      if (t >= nextBurstAt) {
        if (!pointerActiveRef.current) fireBurst();
        nextBurstAt = t + randomBetween(isHero ? BURST_INTERVAL : [9000, 15000]);
      }
      const delay = Math.max(150, Math.min(400, Math.min(nextBlinkAt, nextGlanceAt, nextMoodAt, nextBurstAt) - Date.now()));
      timeoutId = setTimeout(tick, delay);
    }
    timeoutId = setTimeout(tick, 300);
    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
    };
  }, [prefersReducedMotion, paused, isHero]);

  const stageClassName = ["pixel-eye-stage", `pixel-eye-${variant}`, isBlinking && "is-blinking", isBurst && "is-burst", paused && "is-paused"]
    .filter(Boolean)
    .join(" ");

  // The 5 merged regions, reused as-is for the base render AND (via
  // higher-specificity ghost color rules in landing-hero.css) for the two
  // RGB-split ghost copies below - see the comment at the ghost markup.
  const eyeFace = (
    <>
      <path className="pixel-eye-fill" d={FILL_PATH} />
      <path className="pixel-eye-outline" d={OUTLINE_PATH} fill={`url(#${outlineGradId})`} />
      <g className="pixel-eye-gaze" style={{ clipPath: `url(#${lensClipId})` }}>
        <path className="pixel-eye-iris-outer" d={IRIS_OUTER_PATH} />
        <path className="pixel-eye-iris-inner" d={IRIS_INNER_PATH} />
        <path className="pixel-eye-pupil" d={PUPIL_PATH} />
        <path className="pixel-eye-highlight" d={HIGHLIGHT_PATH} />
      </g>
      {isHero && <path className="pixel-eye-zzz" d={ZZZ_PATH} />}
    </>
  );

  return (
    <div
      ref={stageRef}
      className={stageClassName}
      // Always fluid (width: 100%, see .pixel-eye-stage/.pixel-eye-hero/
      // .pixel-eye-idle in landing-hero.css) - the CALLER controls the
      // actual rendered size via a wrapper's own width (.eye-hero for the
      // hero, .eye-hero-camera for the idle panel), same pattern the old
      // mesh's width:100%/aspect-ratio box used.
      data-mood={isHero ? mood : undefined}
      data-gaze={gazeDirection}
      data-tracking={isTracking || undefined}
      aria-hidden="true"
    >
      <div className="pixel-eye-glow" />

      {/* Everything crisp (base + the static outline/node glow backdrop +
          the glitch layers) lives in one overflow:hidden stack, sized in
          whole pixels by the ResizeObserver above - kept separate from
          .pixel-eye-glow (just above) so that div's own intentional bleed
          past the stage box is never clipped. */}
      <div className="pixel-eye-crisp-stack">
        {/* A static duplicate of the outline/node paths, glow filters
            applied HERE instead of on the crisp base svg below - a
            drop-shadow filter living inside the same crisp-rendered SVG as
            the moving iris can soften the whole thing, so the glow is kept
            on this separate, never-moving layer instead (same "duplicate
            the precomputed path string" trick as the RGB-split ghosts). */}
        <svg className="pixel-eye-glow-layer" viewBox={`0 0 ${GRID_W} ${GRID_H}`} style={svgPxStyle} aria-hidden="true">
          <path className="pixel-eye-outline-glow" d={OUTLINE_PATH} fill={`url(#${outlineGradId})`} />
          <path className="pixel-eye-nodes-glow" d={NODE_PATH} />
        </svg>

        <svg className="pixel-eye-base" viewBox={`0 0 ${GRID_W} ${GRID_H}`} style={svgPxStyle} shapeRendering="crispEdges">
          <defs>
            <linearGradient id={outlineGradId} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" style={{ stopColor: "var(--eye-outline-from)" }} />
              <stop offset="100%" style={{ stopColor: "var(--eye-outline-to)" }} />
            </linearGradient>
            <clipPath id={lensClipId}>
              <polygon points={LENS_CLIP_POINTS.map(([x, y]) => `${x},${y}`).join(" ")} />
            </clipPath>
            <clipPath id={topClipId}>
              <polygon points={TOP_LID_CLIP_POINTS.map(([x, y]) => `${x},${y}`).join(" ")} />
            </clipPath>
            <clipPath id={bottomClipId}>
              <polygon points={BOTTOM_LID_CLIP_POINTS.map(([x, y]) => `${x},${y}`).join(" ")} />
            </clipPath>
          </defs>
          <g id={contentId}>{eyeFace}</g>

          {/* Two independently-clipped+scaled lid halves (see the comment
              on buildHalfClipPoints above and .pixel-eye-lid-top/-bottom in
              landing-hero.css) - the top descends from y=0, the bottom
              rises from y=GRID_H, meeting at the hinge row when fully
              closed. Each lash path shares its lid's own transform class
              (not wrapped in a <g>) so both animate together without an
              extra nesting level. */}
          <rect
            className="pixel-eye-lid-top"
            x="0"
            y={EYE_CY - EYE_H}
            width={GRID_W}
            height={EYE_H}
            style={{ clipPath: `url(#${topClipId})` }}
          />
          <path className="pixel-eye-lid-top pixel-eye-lid-lash" d={TOP_LASH_PATH} />
          <rect className="pixel-eye-lid-bottom" x="0" y={EYE_CY} width={GRID_W} height={EYE_H} style={{ clipPath: `url(#${bottomClipId})` }} />
          <path className="pixel-eye-lid-bottom pixel-eye-lid-lash" d={BOTTOM_LASH_PATH} />

          <path className="pixel-eye-nodes" d={NODE_PATH} />
        </svg>

        {!prefersReducedMotion && (
          <>
            {/* Two real extra copies of the eye content (not a <use> of the
                base) - an SVG <use>'s shadow tree isn't reachable by an
                outside descendant selector, so a rule like
                ".pixel-eye-ghost-cyan .pixel-eye-fill" would silently never
                match it. Direct duplicate paths (cheap: same precomputed
                string constants, no extra geometry work) let the higher-
                specificity ".pixel-eye-ghost-cyan path" rule win instead. */}
            <svg className="pixel-eye-ghost pixel-eye-ghost-cyan" viewBox={`0 0 ${GRID_W} ${GRID_H}`} style={svgPxStyle} aria-hidden="true">
              {eyeFace}
            </svg>
            <svg className="pixel-eye-ghost pixel-eye-ghost-magenta" viewBox={`0 0 ${GRID_W} ${GRID_H}`} style={svgPxStyle} aria-hidden="true">
              {eyeFace}
            </svg>
            {Array.from({ length: SLICE_COUNT }).map((_, i) => (
              <svg
                key={i}
                className={`pixel-eye-slice pixel-eye-slice-${i}`}
                viewBox={`0 0 ${GRID_W} ${GRID_H}`}
                style={{
                  ...svgPxStyle,
                  "--slice-delay": `${i * 24}ms`,
                  clipPath: `inset(${(i * 100) / SLICE_COUNT}% 0 ${100 - ((i + 1) * 100) / SLICE_COUNT}% 0)`,
                }}
                aria-hidden="true"
              >
                <use href={`#${contentId}`} />
              </svg>
            ))}
            <svg className="pixel-eye-dropout" viewBox={`0 0 ${GRID_W} ${GRID_H}`} style={svgPxStyle} aria-hidden="true">
              <path className="pixel-eye-dropout-path" d={DROPOUT_PATH} />
            </svg>
          </>
        )}
      </div>
    </div>
  );
});

export default PixelEye;
