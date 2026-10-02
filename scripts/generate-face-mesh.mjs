// Generates the low-poly HEAD mesh used by the landing hero
// (../src/components/landing/FaceMeshHero.jsx). Run with:
//   node scripts/generate-face-mesh.mjs
//
// This is a ONE-OFF, author-time script - it runs on your machine, not in
// the browser, and writes a committed JSON file the app just imports and
// draws (no triangulation/geometry math ships to the browser).
//
// PRIMARY PATH: real face topology, not hand-guessed points. Vertex
// positions come from vendor/canonical-face-model.obj (MediaPipe's
// canonical face model, Apache-2.0, vendored verbatim - see that file's
// header for provenance). The CONNECTIONS between those same 468 vertices
// (which pairs form the "tesselation", which ones trace the face oval,
// lips, eyes, eyebrows) come from @mediapipe/tasks-vision's
// FaceLandmarker.FACE_LANDMARKS_* static connector tables - both are
// index-aligned 1:1 (vertex N in the .obj is landmark N in every
// connector table), which is what lets us mix them.
//
// The face-only topology is then EXTENDED with hand-authored cranium,
// hairline, ear and neck node/edge groups (MediaPipe's model is a face,
// not a head) so the result reads as a head, like the reference image,
// not a mask.
//
// FALLBACK PATH: if the vendored .obj is ever missing, this falls back to
// the ORIGINAL approach - hand-placed points + d3-delaunay triangulation -
// extended with the same cranium/hairline/ear/neck groups, so even the
// fallback reads as a head.
import { Delaunay } from "d3-delaunay";
import { FaceLandmarker } from "@mediapipe/tasks-vision";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUTPUT_PATH = path.join(__dirname, "../src/assets/face-mesh-data.json");
const CANONICAL_MODEL_PATH = path.join(__dirname, "./vendor/canonical-face-model.obj");

// The fixed coordinate space the output is normalized into. Taller than
// the old 360x420 face-only box, to leave room for the cranium dome above
// and the neck below - see normalizeInto() below. The SVG scales this as
// one unit via `viewBox`, so these numbers never need to change for
// responsiveness.
const VIEW_WIDTH = 360;
const VIEW_HEIGHT = 480;
const MARGIN = 26; // keeps the whole head off the very edge of the viewBox

// A tiny deterministic "random" generator (not Math.random()) - same
// input always produces the same output, so regenerating the file twice
// in a row produces an IDENTICAL commit diff, and the "organic-looking"
// jitter below (particle placement, point sizes) is actually reproducible.
function pseudoRandom(seed) {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

// --- Generic connector-list -> ordered chain/cycle tracer -------------
// MediaPipe's FACE_LANDMARKS_* tables are plain {start,end} edge lists,
// not already-ordered point sequences. Every vertex in these particular
// tables has degree <= 2 (each point is used by at most two edges), so
// walking from neighbor to unvisited neighbor always recovers the
// original path - this one generic walk handles the closed loops (face
// oval; each eye; each of the two lip loops) AND the open chains (each
// eyebrow is two separate arcs) with the same code.
function traceChains(connections) {
  const neighbors = new Map();
  function link(a, b) {
    if (!neighbors.has(a)) neighbors.set(a, new Set());
    neighbors.get(a).add(b);
  }
  for (const { start, end } of connections) {
    link(start, end);
    link(end, start);
  }

  const visited = new Set();
  const chains = [];

  function walkFrom(start) {
    const chain = [start];
    visited.add(start);
    let current = start;
    for (;;) {
      const next = [...(neighbors.get(current) ?? [])].find((n) => !visited.has(n));
      if (next === undefined) break;
      chain.push(next);
      visited.add(next);
      current = next;
    }
    return chain;
  }

  // Open chains first: start only from an endpoint (degree 1), so a chain
  // is never accidentally started from its own middle.
  for (const [node, set] of neighbors) {
    if (set.size === 1 && !visited.has(node)) chains.push(walkFrom(node));
  }
  // Whatever's left is pure closed loops (every remaining node has degree
  // 2) - start anywhere, the walk comes back around on its own.
  for (const node of neighbors.keys()) {
    if (!visited.has(node)) chains.push(walkFrom(node));
  }
  return chains;
}

function bboxOf(points) {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}
function bboxArea(points) {
  const { minX, maxX, minY, maxY } = bboxOf(points);
  return (maxX - minX) * (maxY - minY);
}
function centroidOf(points) {
  const n = points.length;
  return [points.reduce((s, [x]) => s + x, 0) / n, points.reduce((s, [, y]) => s + y, 0) / n];
}
function distance([x1, y1], [x2, y2]) {
  return Math.hypot(x2 - x1, y2 - y1);
}

// Flips Y once (model-space Y is up, SVG-space Y is down) and centers the
// given reference box at the origin - scale stays 1:1 model units on
// purpose. This runs BEFORE the cranium/hairline/ear/neck groups are
// hand-authored (as fixed fractions of the face's own size), so all of
// that downstream math only ever has to reason about one consistent,
// un-scaled, already-flipped coordinate space. The actual fit into the
// viewBox happens exactly once, in fitToViewBox() below, after every
// group has been added - fitting earlier (against just the face's own
// bounding box) would leave no room for the cranium/neck that gets
// layered on afterward, pushing them outside the viewBox.
function centerAndFlip(points, refBox) {
  const cx = (refBox.minX + refBox.maxX) / 2;
  const cy = (refBox.minY + refBox.maxY) / 2;
  return points.map(([x, y]) => [x - cx, -(y - cy)]);
}

// The one and only place the FULL assembled point set (face + cranium +
// hairline + ears + neck) gets scaled/translated into
// [MARGIN, VIEW_WIDTH-MARGIN] x [MARGIN, VIEW_HEIGHT-MARGIN]. Returns the
// transform itself (not just the mapped points) so particle positions and
// the eye centers - computed alongside `points` but not stored inside it
// - can be put through the exact same mapping afterward.
function fitToViewBox(points) {
  const { minX, maxX, minY, maxY } = bboxOf(points);
  const scale = Math.min((VIEW_WIDTH - 2 * MARGIN) / (maxX - minX), (VIEW_HEIGHT - 2 * MARGIN) / (maxY - minY));
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const transform = ([x, y]) => [VIEW_WIDTH / 2 + (x - cx) * scale, VIEW_HEIGHT / 2 + (y - cy) * scale];
  return transform;
}

// --- Build the full point set + topology --------------------------------
// Returns { points, pointSize, pointHero, edges, headEdges, meshNodeIndices,
// headNodeIndices, highlightPolylines, lipsOutline, leftEye, rightEye,
// headSilhouette, particles } all in final (already-normalized) SVG space.
function buildFromCanonicalModel() {
  const text = readFileSync(CANONICAL_MODEL_PATH, "utf8");
  const modelPoints = []; // [x, y] per vertex, index == landmark index, z dropped
  for (const line of text.split("\n")) {
    if (!line.startsWith("v ")) continue;
    const [, x, y] = line.trim().split(/\s+/).map(Number);
    modelPoints.push([x, y]);
  }

  const OVAL = traceChains(FaceLandmarker.FACE_LANDMARKS_FACE_OVAL)[0];
  const LIP_LOOPS = traceChains(FaceLandmarker.FACE_LANDMARKS_LIPS);
  const [LIPS_OUTER] = LIP_LOOPS.sort((a, b) => bboxArea(b.map((i) => modelPoints[i])) - bboxArea(a.map((i) => modelPoints[i])));
  const LEFT_EYE = traceChains(FaceLandmarker.FACE_LANDMARKS_LEFT_EYE)[0];
  const RIGHT_EYE = traceChains(FaceLandmarker.FACE_LANDMARKS_RIGHT_EYE)[0];
  const EYEBROWS = [
    ...traceChains(FaceLandmarker.FACE_LANDMARKS_LEFT_EYEBROW),
    ...traceChains(FaceLandmarker.FACE_LANDMARKS_RIGHT_EYEBROW),
  ].flat();
  // A hand-picked centerline chain (top of the bridge, between the brows,
  // down to the tip, to the base) - MediaPipe's own connector tables don't
  // include a "nose" set, so this uses well-known canonical-model indices
  // for that chain instead of inventing coordinates; verified against the
  // vendored .obj (strictly descending Y, x == 0, i.e. a straight
  // centerline down the nose) before committing to it.
  const NOSE_BRIDGE = [168, 6, 197, 195, 5, 4, 1, 19, 94, 2];
  const NOSE_BASE = [129, 98, 97, 2, 326, 327, 358]; // nostril wings, left to right

  const tesselation = FaceLandmarker.FACE_LANDMARKS_TESSELATION;

  // --- Decimate: always keep every feature vertex above; fill the rest
  // of the ~180-260 budget by evenly striding through whatever tesselation
  // vertices are left (mostly cheeks/forehead/jaw fill) - density naturally
  // stays highest around the eyes/nose/mouth since those are ALL kept,
  // and thins out exactly where there's no named feature.
  const mustKeep = new Set([...OVAL, ...LIPS_OUTER, ...LIP_LOOPS.flat(), ...LEFT_EYE, ...RIGHT_EYE, ...EYEBROWS, ...NOSE_BRIDGE, ...NOSE_BASE]);
  const allTesselationIndices = new Set();
  tesselation.forEach(({ start, end }) => {
    allTesselationIndices.add(start);
    allTesselationIndices.add(end);
  });
  const remaining = [...allTesselationIndices].filter((i) => !mustKeep.has(i)).sort((a, b) => a - b);
  const ADDITIONAL_BUDGET = 70; // -> ~mustKeep.size (~150-180) + 70 =~ 220-250 total
  const stride = Math.max(1, Math.ceil(remaining.length / ADDITIONAL_BUDGET));
  const additional = remaining.filter((_, i) => i % stride === 0);
  const keep = new Set([...mustKeep, ...additional]);

  const faceEdges = [];
  const edgeSeen = new Set();
  for (const { start, end } of tesselation) {
    if (!keep.has(start) || !keep.has(end)) continue;
    const key = start < end ? `${start}-${end}` : `${end}-${start}`;
    if (edgeSeen.has(key)) continue;
    edgeSeen.add(key);
    faceEdges.push([start, end]);
  }

  // Remap the kept MediaPipe indices (0-467, sparse after decimation) to a
  // dense 0..N-1 range for the final `points` array - everything computed
  // above (OVAL, LIPS_OUTER, eyes, nose chains, faceEdges) is remapped
  // through the same table so it all stays self-consistent.
  const keptSorted = [...keep].sort((a, b) => a - b);
  const remap = new Map(keptSorted.map((original, i) => [original, i]));
  const facePointsModelSpace = keptSorted.map((i) => modelPoints[i]);

  const refBox = bboxOf(OVAL.map((i) => modelPoints[i]));
  const facePoints = centerAndFlip(facePointsModelSpace, refBox);

  const faceEdgesRemapped = faceEdges.map(([a, b]) => [remap.get(a), remap.get(b)]);
  const remapChain = (chain) => chain.map((i) => remap.get(i));
  const ovalR = remapChain(OVAL);
  const lipsOuterR = remapChain(LIPS_OUTER);
  const leftEyeR = remapChain(LEFT_EYE);
  const rightEyeR = remapChain(RIGHT_EYE);
  const noseBridgeR = remapChain(NOSE_BRIDGE);

  // Per-point size/hero flags - feature vertices (oval/lips/eyes/brows/
  // nose) read slightly larger than plain cheek/forehead fill, each with
  // its own small deterministic jitter so they don't all look identical
  // ("nodes of varied size"). heroPoints get a further explicit bump.
  const featureSet = new Set([...ovalR, ...lipsOuterR, ...leftEyeR, ...rightEyeR, ...noseBridgeR]);
  const pointSize = keptSorted.map((_, i) => (featureSet.has(i) ? 1.6 : 1) + pseudoRandom(i) * 0.6);

  // A handful of indices to render bright/larger: outer eye corners, nose
  // tip, chin, and the two temples (first/last point used as the cranium's
  // attachment - see below) - echoes the reference's "a few bright hero
  // nodes" rather than uniformly bright feature points.
  const chinIndex = ovalR[ovalR.map((i) => facePoints[i][1]).indexOf(Math.max(...ovalR.map((i) => facePoints[i][1])))];
  const noseTipIndex = noseBridgeR[6]; // index 1 in NOSE_BRIDGE's own list = the tip
  const heroPoints = new Set([leftEyeR[0], rightEyeR[0], noseTipIndex, chinIndex]);

  // --- Cranium / hairline / ear / neck -----------------------------------
  // MediaPipe's model is a FACE, not a head - everything below is
  // hand-authored, sparser than the face mesh on purpose, so it reads as
  // supporting structure rather than competing with the face's own density.
  const ovalBox = bboxOf(ovalR.map((i) => facePoints[i]));
  const ovalCenterX = (ovalBox.minX + ovalBox.maxX) / 2;

  // Temple attachment points: the two oval vertices closest to "upper
  // side, one per side" - this is where the cranium dome meets the face,
  // so it's picked FROM the real oval rather than guessed, and the
  // cranium arc below starts/ends exactly on these (no seam/gap).
  function templeAttachment(side) {
    const candidates = ovalR.filter((i) => Math.sign(facePoints[i][0] - ovalCenterX) === side);
    return candidates.reduce((best, i) => {
      const y = facePoints[i][1];
      const targetY = ovalBox.minY + (ovalBox.maxY - ovalBox.minY) * 0.32; // upper third
      return Math.abs(y - targetY) < Math.abs(facePoints[best][1] - targetY) ? i : best;
    });
  }
  const leftTempleIdx = templeAttachment(-1);
  const rightTempleIdx = templeAttachment(1);

  // Springs from the temple height, arcs up to peak at domeTopY (model
  // space Y grows upward here, same convention as the rest of this
  // function - these are all still PRE-normalization coordinates).
  const templeY = (facePoints[leftTempleIdx][1] + facePoints[rightTempleIdx][1]) / 2;
  const domeTopY = ovalBox.minY - (ovalBox.maxY - ovalBox.minY) * 0.42;
  const domeRX = (ovalBox.maxX - ovalBox.minX) * 0.58;
  const craniumPoints = [];
  const CRANIUM_COUNT = 15;
  for (let i = 1; i < CRANIUM_COUNT - 1; i++) {
    const t = i / (CRANIUM_COUNT - 1); // 0..1 left temple -> right temple
    const angle = Math.PI - t * Math.PI; // PI..0, arcing over the top
    craniumPoints.push([ovalCenterX + Math.cos(angle) * domeRX, templeY - Math.sin(angle) * (templeY - domeTopY)]);
  }

  const hairlinePoints = [];
  const HAIRLINE_COUNT = 11;
  const hairlineRX = domeRX * 0.82;
  const hairlineY = templeY - (templeY - domeTopY) * 0.18;
  const hairlineDip = (templeY - domeTopY) * 0.5;
  for (let i = 0; i < HAIRLINE_COUNT; i++) {
    const t = i / (HAIRLINE_COUNT - 1);
    const angle = Math.PI - t * Math.PI;
    hairlinePoints.push([ovalCenterX + Math.cos(angle) * hairlineRX, hairlineY - Math.sin(angle) * hairlineDip]);
  }

  // Sized as FRACTIONS of the oval's own width/height (not fixed units -
  // the canonical model's coordinate space is tiny, roughly -8..8, so a
  // fixed-looking offset like "4" would be half the face's own width).
  const ovalW = ovalBox.maxX - ovalBox.minX;
  const ovalH = ovalBox.maxY - ovalBox.minY;
  function earCluster(side) {
    const attachIdx = side < 0 ? leftTempleIdx : rightTempleIdx;
    const [ax, ay] = facePoints[attachIdx];
    const ew = ovalW * 0.05;
    const eh = ovalH * 0.1;
    return [
      [ax, ay - eh], // top
      [ax + side * ew, ay - eh * 0.15], // outer bulge
      [ax, ay + eh], // bottom
      [ax + side * ew * 0.3, ay + eh * 0.35], // inner notch, pulled back toward the face
    ];
  }
  const leftEarPoints = earCluster(-1);
  const rightEarPoints = earCluster(1);

  const neckPoints = [];
  const neckTopY = ovalBox.maxY;
  const neckDrop = (ovalBox.maxY - ovalBox.minY) * 0.3;
  const neckHalfTop = (ovalBox.maxX - ovalBox.minX) * 0.16;
  const neckHalfBottom = neckHalfTop * 1.2;
  neckPoints.push([ovalCenterX - neckHalfTop, neckTopY], [ovalCenterX + neckHalfTop, neckTopY]);
  neckPoints.push([ovalCenterX - neckHalfBottom, neckTopY + neckDrop], [ovalCenterX + neckHalfBottom, neckTopY + neckDrop]);
  neckPoints.push([ovalCenterX - neckHalfBottom * 0.5, neckTopY + neckDrop], [ovalCenterX + neckHalfBottom * 0.5, neckTopY + neckDrop]);

  // --- Assemble the final, single, dense points array --------------------
  const points = [...facePoints];
  const pushGroup = (pts) => {
    const start = points.length;
    points.push(...pts);
    return pts.map((_, i) => start + i);
  };
  const craniumIdx = pushGroup(craniumPoints);
  const hairlineIdx = pushGroup(hairlinePoints);
  const leftEarIdx = pushGroup(leftEarPoints);
  const rightEarIdx = pushGroup(rightEarPoints);
  const neckIdx = pushGroup(neckPoints);

  const fullPointSize = [...pointSize, ...craniumIdx.map(() => 1.1), ...hairlineIdx.map(() => 1), ...leftEarIdx.map(() => 1.1), ...rightEarIdx.map(() => 1.1), ...neckIdx.map(() => 1)];

  function ringEdges(idxs, closed = false) {
    const out = [];
    for (let i = 0; i < idxs.length - 1; i++) out.push([idxs[i], idxs[i + 1]]);
    if (closed) out.push([idxs[idxs.length - 1], idxs[0]]);
    return out;
  }
  const craniumChain = [leftTempleIdx, ...craniumIdx, rightTempleIdx];
  const headEdges = [
    ...ringEdges(craniumChain),
    ...ringEdges(hairlineIdx),
    ...ringEdges(leftEarIdx, true),
    ...ringEdges(rightEarIdx, true),
    [leftTempleIdx, leftEarIdx[0]],
    [rightTempleIdx, rightEarIdx[0]],
    ...ringEdges(neckIdx.slice(0, 2)),
    ...ringEdges(neckIdx.slice(2, 4)),
    ...ringEdges(neckIdx.slice(4, 6)),
    [neckIdx[0], neckIdx[2]],
    [neckIdx[1], neckIdx[3]],
  ];
  // Hook the neck up to the two lowest points of the jaw (chin area) so it
  // doesn't float disconnected from the face.
  const jawSorted = [...ovalR].sort((a, b) => facePoints[b][1] - facePoints[a][1]);
  headEdges.push([jawSorted[0], neckIdx[0]], [jawSorted[1], neckIdx[1]]);

  // --- Head silhouette (for the scan-line clipPath): cranium arc over the
  // top, then the oval's own "long way" around through the jaw back to
  // the other temple - i.e. the oval MINUS the short arc the cranium just
  // replaced. ---
  const ovalLeftPos = ovalR.indexOf(leftTempleIdx);
  const ovalRightPos = ovalR.indexOf(rightTempleIdx);
  const topMostPos = ovalR.map((i) => facePoints[i][1]).indexOf(Math.min(...ovalR.map((i) => facePoints[i][1])));
  function cyclicSlice(from, to) {
    const out = [];
    let i = from;
    while (i !== to) {
      out.push(ovalR[i]);
      i = (i + 1) % ovalR.length;
    }
    out.push(ovalR[to]);
    return out;
  }
  const arcA = cyclicSlice(ovalLeftPos, ovalRightPos);
  const arcB = cyclicSlice(ovalRightPos, ovalLeftPos);
  const jawArc = arcA.includes(ovalR[topMostPos]) ? arcB : arcA; // the one WITHOUT the forehead top
  const headSilhouette = [leftTempleIdx, ...craniumIdx, rightTempleIdx, ...jawArc.slice(1)];

  // --- Highlighted polylines: nose bridge (already a clean centerline
  // chain) + one cheekbone line, built by snapping to the nearest ACTUAL
  // kept mesh vertex at each step along a straight line between a temple
  // and the jaw - so it's a real diagonal through the existing mesh, not
  // an invented floating stroke. ---
  function nearestKeptTo([tx, ty], excluded) {
    let best = -1;
    let bestDist = Infinity;
    for (let i = 0; i < facePoints.length; i++) {
      if (excluded.has(i)) continue;
      const d = distance(facePoints[i], [tx, ty]);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
    return best;
  }
  function cheekLine(side) {
    const templeIdx = side < 0 ? leftTempleIdx : rightTempleIdx;
    // Target the jaw CORNER on the same side (not the very bottom of the
    // chin, which sits on the centerline) - roughly 80% out toward the
    // oval's own edge, 80% of the way down toward the chin - then snap to
    // whichever real jaw-arc vertex is actually closest to that target.
    const target = [ovalCenterX + side * ovalW * 0.4, ovalBox.maxY - ovalH * 0.2];
    const jawIdx = jawArc.reduce((best, i) => (distance(facePoints[i], target) < distance(facePoints[best], target) ? i : best), jawArc[0]);
    const [tx, ty] = facePoints[templeIdx];
    const [jx, jy] = facePoints[jawIdx];
    const used = new Set([templeIdx]);
    const chain = [templeIdx];
    const STEPS = 5;
    for (let s = 1; s < STEPS; s++) {
      const t = s / STEPS;
      const found = nearestKeptTo([tx + (jx - tx) * t, ty + (jy - ty) * t], used);
      if (found === -1) continue;
      used.add(found);
      chain.push(found);
    }
    chain.push(jawIdx);
    return chain;
  }
  const highlightPolylines = [cheekLine(1), noseBridgeR];

  // --- Ambient particles: a static ring just outside the head silhouette,
  // deterministic placement + deterministic per-particle delay/duration
  // (NOT random per render - fixed, authored once into the committed
  // JSON), replacing the old "random dots above the head". ---
  const silhouettePts = headSilhouette.map((i) => points[i]);
  const silBox = bboxOf(silhouettePts);
  const silCenter = [(silBox.minX + silBox.maxX) / 2, (silBox.minY + silBox.maxY) / 2];
  const silRadius = Math.max(silBox.maxX - silBox.minX, silBox.maxY - silBox.minY) / 2;
  const PARTICLE_COUNT = 26;
  const particles = Array.from({ length: PARTICLE_COUNT }, (_, i) => {
    const angle = (i / PARTICLE_COUNT) * Math.PI * 2 + pseudoRandom(i + 100) * 0.3;
    const radius = silRadius * (1.12 + pseudoRandom(i + 200) * 0.22);
    return {
      x: silCenter[0] + Math.cos(angle) * radius * 0.78, // *0.78 to account for the head's taller-than-wide box
      y: silCenter[1] + Math.sin(angle) * radius,
      delay: Number((pseudoRandom(i + 300) * 6).toFixed(2)),
      duration: Number((4 + pseudoRandom(i + 400) * 3).toFixed(2)),
    };
  });

  // --- Final fit: scale/translate the FULLY assembled point set (face +
  // cranium + hairline + ears + neck) into the viewBox exactly once - see
  // fitToViewBox()'s own comment above for why this has to happen last,
  // not back when `facePoints` was first built. Eye centers and particle
  // positions aren't stored inside `points`, so they're put through the
  // identical transform here too, rather than being computed fresh from
  // already-fitted coordinates (which would require redoing the centroid/
  // ring math in a different scale).
  const fit = fitToViewBox(points);
  const fittedPoints = points.map(fit);
  const fittedParticles = particles.map((p) => {
    const [x, y] = fit([p.x, p.y]);
    return { ...p, x, y };
  });
  const leftEyeCenter = fit(centroidOf(leftEyeR.map((i) => facePoints[i])));
  const rightEyeCenter = fit(centroidOf(rightEyeR.map((i) => facePoints[i])));

  return {
    points: fittedPoints,
    pointSize: fullPointSize,
    edges: faceEdgesRemapped,
    headEdges,
    meshNodeIndices: keptSorted.map((_, i) => i),
    headNodeIndices: [...craniumIdx, ...hairlineIdx, ...leftEarIdx, ...rightEarIdx, ...neckIdx],
    heroNodes: [...heroPoints],
    highlightPolylines,
    lipsOutline: lipsOuterR,
    leftEye: { center: leftEyeCenter, outline: leftEyeR },
    rightEye: { center: rightEyeCenter, outline: rightEyeR },
    headSilhouette,
    particles: fittedParticles,
    viewWidth: VIEW_WIDTH,
    viewHeight: VIEW_HEIGHT,
  };
}

// --- Fallback path: hand-placed points + Delaunay, extended with the same
// cranium/hairline/ear/neck treatment, used only if the vendored canonical
// model file is missing. ---
function buildFromHandPlacedFallback() {
  const CENTER_X = 180;
  const CENTER_Y = 195;
  const OUTLINE_RX = 108;
  const OUTLINE_RY = 150;
  const OUTLINE_COUNT = 26;
  function taper(angle) {
    return 1 - 0.42 * Math.max(0, Math.sin(angle));
  }
  const outlinePoints = Array.from({ length: OUTLINE_COUNT }, (_, i) => {
    const angle = (i / OUTLINE_COUNT) * Math.PI * 2 - Math.PI / 2;
    return [CENTER_X + Math.cos(angle) * OUTLINE_RX * taper(angle), CENTER_Y + Math.sin(angle) * OUTLINE_RY];
  });
  const browPoints = [
    [112, 158], [128, 151], [148, 150], [166, 156],
    [194, 156], [212, 150], [232, 151], [248, 158],
  ];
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
  const nosePoints = [[180, 172], [180, 205], [165, 228], [195, 228], [180, 233], [171, 225], [189, 225]];
  const cheekPoints = [[113, 196], [106, 216], [116, 236], [127, 251], [247, 196], [254, 216], [244, 236], [233, 251]];
  const lipPoints = [[148, 280], [161, 271], [173, 267], [180, 269], [187, 267], [199, 271], [212, 280], [199, 291], [180, 297], [161, 291]];

  const ALL_POINTS = [...outlinePoints, ...browPoints, ...leftEyePoints, ...rightEyePoints, ...nosePoints, ...cheekPoints, ...lipPoints];
  const OUTLINE_INDICES = outlinePoints.map((_, i) => i);
  const LEFT_EYE_INDICES = leftEyePoints.map((_, i) => OUTLINE_COUNT + browPoints.length + i);
  const RIGHT_EYE_INDICES = LEFT_EYE_INDICES.map((i) => i + leftEyePoints.length);
  const LIP_INDICES = lipPoints.map((_, i) => ALL_POINTS.length - lipPoints.length + i);
  const NOSE_TIP_INDEX = OUTLINE_COUNT + browPoints.length + leftEyePoints.length + rightEyePoints.length + 4;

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
  const delaunay = Delaunay.from(ALL_POINTS);
  const rawTriangles = delaunay.triangles;
  const triangles = [];
  for (let t = 0; t < rawTriangles.length; t += 3) {
    const [a, b, c] = [rawTriangles[t], rawTriangles[t + 1], rawTriangles[t + 2]];
    const [pa, pb, pc] = [ALL_POINTS[a], ALL_POINTS[b], ALL_POINTS[c]];
    const centroid = [(pa[0] + pb[0] + pc[0]) / 3, (pa[1] + pb[1] + pc[1]) / 3];
    if (!isInsideOutline(centroid)) continue;
    const maxEdge = Math.max(distance(pa, pb), distance(pb, pc), distance(pc, pa));
    if (maxEdge > 55) continue;
    triangles.push([a, b, c]);
  }
  const edgeSet = new Map();
  for (const [a, b] of triangles.flatMap(([a, b, c]) => [[a, b], [b, c], [c, a]])) {
    const key = a < b ? `${a}-${b}` : `${b}-${a}`;
    if (!edgeSet.has(key)) edgeSet.set(key, [Math.min(a, b), Math.max(a, b)]);
  }
  const edges = [...edgeSet.values()];

  // Same cranium/hairline/ear/neck treatment as the primary path, scaled
  // to this fallback's own coordinate space.
  const ovalBox = bboxOf(OUTLINE_INDICES.map((i) => ALL_POINTS[i]));
  const leftTempleIdx = OUTLINE_INDICES.reduce((best, i) => (ALL_POINTS[i][0] < ALL_POINTS[best][0] ? i : best));
  const rightTempleIdx = OUTLINE_INDICES.reduce((best, i) => (ALL_POINTS[i][0] > ALL_POINTS[best][0] ? i : best));
  const craniumPoints = [];
  const CRANIUM_COUNT = 15;
  const domeTopY = ovalBox.minY - (ovalBox.maxY - ovalBox.minY) * 0.3;
  const domeRX = (ovalBox.maxX - ovalBox.minX) * 0.55;
  for (let i = 1; i < CRANIUM_COUNT - 1; i++) {
    const t = i / (CRANIUM_COUNT - 1);
    const angle = Math.PI - t * Math.PI;
    craniumPoints.push([CENTER_X + Math.cos(angle) * domeRX, ovalBox.minY + Math.sin(angle) * (domeTopY - ovalBox.minY)]);
  }
  const hairlinePoints = [];
  const HAIRLINE_COUNT = 11;
  for (let i = 0; i < HAIRLINE_COUNT; i++) {
    const t = i / (HAIRLINE_COUNT - 1);
    const angle = Math.PI - t * Math.PI;
    hairlinePoints.push([CENTER_X + Math.cos(angle) * domeRX * 0.82, ovalBox.minY + 6 + Math.sin(angle) * (domeTopY - ovalBox.minY) * 0.5]);
  }
  function earCluster(side) {
    const ax = CENTER_X + side * OUTLINE_RX * 0.98;
    const ay = CENTER_Y - 10;
    const ew = OUTLINE_RX * 0.14;
    const eh = OUTLINE_RY * 0.1;
    return [
      [ax, ay - eh],
      [ax + side * ew, ay - eh * 0.15],
      [ax, ay + eh],
      [ax + side * ew * 0.3, ay + eh * 0.35],
    ];
  }
  const leftEarPoints = earCluster(-1);
  const rightEarPoints = earCluster(1);
  const neckTopY = ovalBox.maxY;
  const neckPoints = [
    [CENTER_X - 36, neckTopY], [CENTER_X + 36, neckTopY],
    [CENTER_X - 44, neckTopY + 45], [CENTER_X + 44, neckTopY + 45],
    [CENTER_X - 20, neckTopY + 45], [CENTER_X + 20, neckTopY + 45],
  ];

  const points = [...ALL_POINTS];
  const pushGroup = (pts) => {
    const start = points.length;
    points.push(...pts);
    return pts.map((_, i) => start + i);
  };
  const craniumIdx = pushGroup(craniumPoints);
  const hairlineIdx = pushGroup(hairlinePoints);
  const leftEarIdx = pushGroup(leftEarPoints);
  const rightEarIdx = pushGroup(rightEarPoints);
  const neckIdx = pushGroup(neckPoints);

  function ringEdges(idxs, closed = false) {
    const out = [];
    for (let i = 0; i < idxs.length - 1; i++) out.push([idxs[i], idxs[i + 1]]);
    if (closed) out.push([idxs[idxs.length - 1], idxs[0]]);
    return out;
  }
  const craniumChain = [leftTempleIdx, ...craniumIdx, rightTempleIdx];
  const headEdges = [
    ...ringEdges(craniumChain),
    ...ringEdges(hairlineIdx),
    ...ringEdges(leftEarIdx, true),
    ...ringEdges(rightEarIdx, true),
    [leftTempleIdx, leftEarIdx[0]],
    [rightTempleIdx, rightEarIdx[0]],
    ...ringEdges(neckIdx.slice(0, 2)),
    ...ringEdges(neckIdx.slice(2, 4)),
    [neckIdx[0], neckIdx[2]],
    [neckIdx[1], neckIdx[3]],
  ];
  const chinIdx = OUTLINE_INDICES.reduce((best, i) => (ALL_POINTS[i][1] > ALL_POINTS[best][1] ? i : best));
  headEdges.push([chinIdx, neckIdx[0]], [chinIdx, neckIdx[1]]);

  const bottomHalf = OUTLINE_INDICES.filter((i) => ALL_POINTS[i][1] >= CENTER_Y);
  const headSilhouette = [leftTempleIdx, ...craniumIdx, rightTempleIdx, ...bottomHalf.reverse()];

  const pointSize = points.map((_, i) => (i < ALL_POINTS.length ? 1.6 : 1) + pseudoRandom(i) * 0.6);

  const silBox = bboxOf(headSilhouette.map((i) => points[i]));
  const silCenter = [(silBox.minX + silBox.maxX) / 2, (silBox.minY + silBox.maxY) / 2];
  const silRadius = Math.max(silBox.maxX - silBox.minX, silBox.maxY - silBox.minY) / 2;
  const PARTICLE_COUNT = 26;
  const particles = Array.from({ length: PARTICLE_COUNT }, (_, i) => {
    const angle = (i / PARTICLE_COUNT) * Math.PI * 2 + pseudoRandom(i + 100) * 0.3;
    const radius = silRadius * (1.1 + pseudoRandom(i + 200) * 0.22);
    return {
      x: silCenter[0] + Math.cos(angle) * radius * 0.78,
      y: silCenter[1] + Math.sin(angle) * radius,
      delay: Number((pseudoRandom(i + 300) * 6).toFixed(2)),
      duration: Number((4 + pseudoRandom(i + 400) * 3).toFixed(2)),
    };
  });

  // Same "fit the whole assembled head once, at the end" step as the
  // primary path - see fitToViewBox()'s comment above.
  const fit = fitToViewBox(points);
  const fittedPoints = points.map(fit);
  const fittedParticles = particles.map((p) => {
    const [x, y] = fit([p.x, p.y]);
    return { ...p, x, y };
  });

  return {
    points: fittedPoints,
    pointSize,
    edges,
    headEdges,
    meshNodeIndices: ALL_POINTS.map((_, i) => i),
    headNodeIndices: [...craniumIdx, ...hairlineIdx, ...leftEarIdx, ...rightEarIdx, ...neckIdx],
    heroNodes: [LEFT_EYE_INDICES[0], RIGHT_EYE_INDICES[0], NOSE_TIP_INDEX, chinIdx],
    highlightPolylines: [LIP_INDICES.slice(0, 4), [NOSE_TIP_INDEX, ...nosePoints.map((_, i) => OUTLINE_COUNT + browPoints.length + leftEyePoints.length + rightEyePoints.length + i)]],
    lipsOutline: LIP_INDICES,
    leftEye: { center: fit(LEFT_EYE_CENTER), outline: LEFT_EYE_INDICES },
    rightEye: { center: fit(RIGHT_EYE_CENTER), outline: RIGHT_EYE_INDICES },
    headSilhouette,
    particles: fittedParticles,
    viewWidth: VIEW_WIDTH,
    viewHeight: VIEW_HEIGHT,
  };
}

const output = existsSync(CANONICAL_MODEL_PATH) ? buildFromCanonicalModel() : buildFromHandPlacedFallback();

writeFileSync(OUTPUT_PATH, JSON.stringify(output));
console.log(
  `Wrote ${OUTPUT_PATH}: ${output.points.length} points (${output.meshNodeIndices.length} face + ${output.headNodeIndices.length} head structure), ` +
    `${output.edges.length} face edges, ${output.headEdges.length} head edges, ${output.particles.length} particles. ` +
    `Source: ${existsSync(CANONICAL_MODEL_PATH) ? "canonical face model" : "hand-placed fallback"}.`
);
