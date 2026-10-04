// Generates the point-cloud face mesh used by the landing hero
// (../src/components/landing/FaceMeshHero.jsx). Run with:
//   node scripts/generate-face-mesh.mjs
//
// This is a ONE-OFF, author-time script - it runs on your machine, not in
// the browser, and writes a committed JSON file the app just imports and
// draws (no geometry math ships to the browser).
//
// Real face topology only, nothing hand-drawn: vertex positions come from
// vendor/canonical-face-model.obj (MediaPipe's canonical face model,
// Copyright 2020 The MediaPipe Authors, Apache License 2.0 - vendored
// verbatim, see that file's own header for provenance). The CONNECTIONS
// between those same 468 vertices (the "tessellation") come from
// @mediapipe/tasks-vision's FaceLandmarker.FACE_LANDMARKS_TESSELATION
// static connector table - both are index-aligned 1:1 (vertex N in the
// .obj is landmark N in the connector table), which is what lets us mix
// them. Nothing else is drawn: no eyes/lips/nose/neck/outline shapes are
// authored anywhere in this file or in the component that renders this
// data - only these points and these edges.
import { FaceLandmarker } from "@mediapipe/tasks-vision";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUTPUT_PATH = path.join(__dirname, "../src/assets/face-mesh-data.json");
const CANONICAL_MODEL_PATH = path.join(__dirname, "./vendor/canonical-face-model.obj");

// The fixed reference radius the point cloud is normalized into - the
// component's perspective/size math is derived from this one number, so it
// never has to recompute geometry in the browser. Chosen so x/y/z all share
// the same uniform scale (required for the 3D rotation to look correct).
const TARGET_RADIUS = 130;

// Roughly how many points survive on touch devices (see isTouchDevice() in
// src/utils/device.js) - the component picks between the full set and this
// decimated one, never computing a decimation itself.
const TOUCH_POINT_BUDGET = 250;

function bboxOf3(points) {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const zs = points.map(([, , z]) => z);
  return {
    minX: Math.min(...xs), maxX: Math.max(...xs),
    minY: Math.min(...ys), maxY: Math.max(...ys),
    minZ: Math.min(...zs), maxZ: Math.max(...zs),
  };
}

// --- 1. Parse the 468 canonical vertex positions (index == landmark index) ---
const text = readFileSync(CANONICAL_MODEL_PATH, "utf8");
const rawPoints = [];
for (const line of text.split("\n")) {
  if (!line.startsWith("v ")) continue;
  const [, x, y, z] = line.trim().split(/\s+/).map(Number);
  rawPoints.push([x, y, z]);
}

// --- 2. Center at the cloud's own centroid, flip Y (model-space Y is up,
// screen-space Y is down), then uniformly scale x/y/z together so the face
// spans TARGET_RADIUS - a single shared scale factor keeps 3D proportions
// correct for the rotation math downstream, unlike a per-axis fit. ---
const box = bboxOf3(rawPoints);
const cx = (box.minX + box.maxX) / 2;
const cy = (box.minY + box.maxY) / 2;
const cz = (box.minZ + box.maxZ) / 2;
const centered = rawPoints.map(([x, y, z]) => [x - cx, -(y - cy), z - cz]);
const centeredBox = bboxOf3(centered);
const halfSpan = Math.max(centeredBox.maxX - centeredBox.minX, centeredBox.maxY - centeredBox.minY) / 2;
const scale = TARGET_RADIUS / halfSpan;
const points = centered.map(([x, y, z]) => [x * scale, y * scale, z * scale]);

// --- 3. Real tessellation edges only, deduped (MediaPipe's connector table
// lists each triangle's edges separately, so the same edge appears from
// multiple adjacent triangles). ---
const edgeSeen = new Set();
const edges = [];
for (const { start, end } of FaceLandmarker.FACE_LANDMARKS_TESSELATION) {
  const key = start < end ? `${start}-${end}` : `${end}-${start}`;
  if (edgeSeen.has(key)) continue;
  edgeSeen.add(key);
  edges.push([start, end]);
}

// --- 4. A decimated index set for touch devices - evenly strided, so
// density stays uniform across the face rather than favoring any region. ---
const stride = Math.max(1, Math.round(points.length / TOUCH_POINT_BUDGET));
const touchIndices = points.map((_, i) => i).filter((i) => i % stride === 0);

const output = { points, edges, touchIndices, radius: TARGET_RADIUS };

writeFileSync(OUTPUT_PATH, JSON.stringify(output));
console.log(
  `Wrote ${OUTPUT_PATH}: ${points.length} points, ${edges.length} tessellation edges, ` +
    `${touchIndices.length} touch-decimated points. Source: MediaPipe canonical face model (Apache-2.0).`
);
