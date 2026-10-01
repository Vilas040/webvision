// Generates the low-poly face mesh used by the landing hero
// (../src/components/landing/FaceMeshHero.jsx). Run with:
//   node scripts/generate-face-mesh.mjs
//
// This is a ONE-OFF, author-time script - it runs on your machine, not in
// the browser. It hand-places ~75 landmark points tracing a front-facing
// face (outline, brows, eyes, nose, cheeks, lips), triangulates all of
// them at once with d3-delaunay, throws away the triangles that fall
// outside the face outline (Delaunay only knows about the convex hull of
// the point cloud, not "this is a face" - without this step you'd get
// stray triangles spanning concave gaps, e.g. bridging the two mouth
// corners straight across the chin), and writes the result as a plain
// JSON file committed to the repo. The app just imports that JSON and
// draws it - no triangulation math ships to the browser at all.
import { Delaunay } from "d3-delaunay";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUTPUT_PATH = path.join(__dirname, "../src/assets/face-mesh-data.json");

// --- Face geometry, in a fixed 360x420 coordinate space -------------------
// (This matches the SVG viewBox FaceMeshHero.jsx renders at - the whole
// picture scales as one unit via `viewBox`, so these numbers never need
// to change for responsiveness.)
const CENTER_X = 180;
const CENTER_Y = 195;

// --- Outer face/jaw outline -------------------------------------------
// An egg/teardrop shape (wider at the forehead, narrower at the chin),
// not a plain ellipse - built from one parametric formula instead of
// hand-typing 26 coordinates: a normal ellipse, except the X radius
// "tapers" down as the angle approaches the bottom (the chin), via
// `taper()`. This is also what `outline` traces for the point-in-polygon
// test below AND the SVG <clipPath> the scan line uses, so the whole
// face mesh and its clip region are always in exact agreement.
const OUTLINE_RX = 108;
const OUTLINE_RY = 150;
const OUTLINE_COUNT = 26;

function taper(angle) {
  // sin(angle) is -1 at the top (angle -90deg) and +1 at the bottom
  // (angle +90deg) with this "start at top, clockwise" convention - so
  // this narrows the X radius by up to 42% only on the bottom half
  // (chin/jaw), leaving the top half (forehead/temples) at full width.
  return 1 - 0.42 * Math.max(0, Math.sin(angle));
}

const outlinePoints = Array.from({ length: OUTLINE_COUNT }, (_, i) => {
  const angle = (i / OUTLINE_COUNT) * Math.PI * 2 - Math.PI / 2;
  return [
    CENTER_X + Math.cos(angle) * OUTLINE_RX * taper(angle),
    CENTER_Y + Math.sin(angle) * OUTLINE_RY,
  ];
});

// --- Eyebrows -------------------------------------------------------------
const browPoints = [
  [112, 158], [128, 151], [148, 150], [166, 156], // left
  [194, 156], [212, 150], [232, 151], [248, 158], // right
];

// --- Eyes -------------------------------------------------------------
// A small 6-point almond outline per eye (angles around a squashed
// ellipse) - reused below for the glowing eye group too, so the
// triangulated mesh and the "real" eye shape line up.
const LEFT_EYE_CENTER = [138, 182];
const RIGHT_EYE_CENTER = [222, 182];
const EYE_RX = 17;
const EYE_RY = 9;
function eyeOutline([cx, cy]) {
  return Array.from({ length: 6 }, (_, i) => {
    const angle = (i / 6) * Math.PI * 2;
    return [cx + Math.cos(angle) * EYE_RX, cy + Math.sin(angle) * EYE_RY];
  });
}
const leftEyePoints = eyeOutline(LEFT_EYE_CENTER);
const rightEyePoints = eyeOutline(RIGHT_EYE_CENTER);

// --- Nose -------------------------------------------------------------
const nosePoints = [
  [180, 172], // bridge top (between the eyes)
  [180, 205], // bridge mid
  [165, 228], // left ala
  [195, 228], // right ala
  [180, 233], // tip
  [171, 225], // left nostril
  [189, 225], // right nostril
];

// --- Cheeks -------------------------------------------------------------
// Fills in the otherwise-empty space between the eyes/nose and the jaw
// outline, for mesh density - not meant to trace any specific feature.
const cheekPoints = [
  [113, 196], [106, 216], [116, 236], [127, 251], // left
  [247, 196], [254, 216], [244, 236], [233, 251], // right
];

// --- Lips -------------------------------------------------------------
const lipPoints = [
  [148, 280], [161, 271], [173, 267], [180, 269], [187, 267], [199, 271], [212, 280], // upper, left to right
  [199, 291], [180, 297], [161, 291], // lower, right to left
];

const ALL_POINTS = [
  ...outlinePoints,
  ...browPoints,
  ...leftEyePoints,
  ...rightEyePoints,
  ...nosePoints,
  ...cheekPoints,
  ...lipPoints,
];
const OUTLINE_INDICES = outlinePoints.map((_, i) => i);

// --- Triangulate, then throw away anything outside the face ---------------
const delaunay = Delaunay.from(ALL_POINTS);
const rawTriangles = delaunay.triangles; // flat [a0,b0,c0, a1,b1,c1, ...] point INDEXES

// Ray-casting point-in-polygon test against the outer outline - standard
// "count how many times a ray from the point crosses the polygon's
// edges" technique, no library needed for ~26 edges.
function isInsideOutline([px, py]) {
  let inside = false;
  for (let i = 0, j = outlinePoints.length - 1; i < outlinePoints.length; j = i++) {
    const [xi, yi] = outlinePoints[i];
    const [xj, yj] = outlinePoints[j];
    const crosses = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi;
    if (crosses) inside = !inside;
  }
  return inside;
}

function distance([x1, y1], [x2, y2]) {
  return Math.hypot(x2 - x1, y2 - y1);
}

const triangles = [];
for (let t = 0; t < rawTriangles.length; t += 3) {
  const [a, b, c] = [rawTriangles[t], rawTriangles[t + 1], rawTriangles[t + 2]];
  const pa = ALL_POINTS[a];
  const pb = ALL_POINTS[b];
  const pc = ALL_POINTS[c];
  const centroid = [(pa[0] + pb[0] + pc[0]) / 3, (pa[1] + pb[1] + pc[1]) / 3];

  // Drop anything whose centroid falls outside the face outline - this is
  // the "removing triangles outside the face outline" step: Delaunay
  // triangulates the point cloud's convex hull, which is NOT the same
  // shape as the face outline (the outline itself is slightly concave in
  // a few places, and points like the lips/nose sit well inside the
  // hull), so without this check you'd get long stray triangles cutting
  // across the face.
  if (!isInsideOutline(centroid)) continue;

  // Second safety net: drop triangles with an unusually long edge (more
  // than 3x a typical edge length) - catches the rare remaining sliver
  // that has its centroid just barely inside the outline but still
  // stretches across unrelated features (e.g. briefly bridging an eye
  // point to a cheek point when the point density thins out).
  const maxEdge = Math.max(distance(pa, pb), distance(pb, pc), distance(pc, pa));
  if (maxEdge > 55) continue;

  triangles.push([a, b, c]);
}

// --- Reduce triangles to a deduplicated edge list --------------------------
// Adjacent triangles share edges - without deduplication every shared
// edge would be drawn twice (once per triangle), which is both wasted
// markup and makes shared edges look twice as bright/opaque as unshared
// ones.
const edgeSet = new Map();
for (const [a, b, c] of triangles) {
  for (const [p1, p2] of [[a, b], [b, c], [c, a]]) {
    const key = p1 < p2 ? `${p1}-${p2}` : `${p2}-${p1}`;
    if (!edgeSet.has(key)) edgeSet.set(key, [Math.min(p1, p2), Math.max(p1, p2)]);
  }
}
const edges = Array.from(edgeSet.values());

const output = {
  points: ALL_POINTS,
  outline: OUTLINE_INDICES,
  triangles,
  edges,
  // The two eye centers, exported so FaceMeshHero.jsx can draw the
  // glowing/blinking eye overlay at the exact same coordinates used to
  // generate the mesh points around them, instead of a second,
  // independently hand-typed copy of the same two numbers.
  leftEye: LEFT_EYE_CENTER,
  rightEye: RIGHT_EYE_CENTER,
  eyeRadiusX: EYE_RX,
  eyeRadiusY: EYE_RY,
  viewWidth: 360,
  viewHeight: 420,
};

writeFileSync(OUTPUT_PATH, JSON.stringify(output));
console.log(
  `Wrote ${OUTPUT_PATH}: ${ALL_POINTS.length} points, ${rawTriangles.length / 3} raw triangles -> ${triangles.length} kept, ${edges.length} unique edges.`
);
