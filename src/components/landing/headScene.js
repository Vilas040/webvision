// Pure three.js scene module for the landing hero's glowing 3D head - no
// React/DOM imports beyond the <canvas> it's handed. Dynamically imported
// ONLY by FaceMeshHero.jsx's live (non-reduced-motion, WebGL-capable)
// branch, which is what keeps three.js out of the main app bundle - see
// that file's own comment on the dynamic import.
//
// Model: "Infinite, 3D Head Scan by Lee Perry-Smith", courtesy of
// Infinite-Realities (www.ir-ltd.net / www.triplegangers.com), as shipped
// in three.js's own examples (examples/models/gltf/LeePerrySmith). Licensed
// CC BY 3.0 Unported - see public/models/LICENSE-LeePerrySmith.txt. Only
// the raw geometry is used here (no baked texture/material - the point
// cloud, wireframe and fresnel surface below are all custom-built from the
// mesh's own vertex positions/normals), head + neck only, no shoulders/body.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshSurfaceSampler } from "three/addons/math/MeshSurfaceSampler.js";
import { SimplifyModifier } from "three/addons/modifiers/SimplifyModifier.js";

// Plain root-absolute path (not an import.meta.env-based URL) - this file
// is also loaded directly, unbundled, by scripts/preview-harness/index.html
// (see scripts/generate-head-stills.mjs), which has no Vite env to resolve.
// Works the same way in the real app since public/ is served at the site
// root either way.
const MODEL_URL = "/models/LeePerrySmith.glb";

// Point counts/target wireframe face count per the spec's ranges - "desktop"
// gets the full look, "touch" gets a lighter point cloud and NO wireframe
// layer at all (see buildWireframe below, never called for touch).
const POINT_COUNT_DESKTOP = 10000;
const POINT_COUNT_TOUCH = 2500;
const WIREFRAME_TARGET_FACES = 2200;
const BRIGHT_NODE_COUNT = 220;

// --- Shaders -----------------------------------------------------------
// Dense point cloud: size-attenuated, soft circular sprites, brightened by
// the scan band (world-space Y distance to a moving uScanY line).
const POINTS_VERTEX = /* glsl */ `
  uniform float uSize;
  uniform float uPixelRatio;
  uniform float uScanY;
  uniform float uScanHalfHeight;
  varying float vScanBoost;
  varying float vDepthFade;
  void main() {
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    float dist = abs(worldPosition.y - uScanY);
    vScanBoost = max(0.0, 1.0 - dist / uScanHalfHeight);
    vDepthFade = clamp(1.0 + mvPosition.z * 0.35, 0.35, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    gl_PointSize = uSize * uPixelRatio * (1.0 + vScanBoost * 0.8) * (300.0 / -mvPosition.z);
  }
`;
const POINTS_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  varying float vScanBoost;
  varying float vDepthFade;
  void main() {
    vec2 c = gl_PointCoord - vec2(0.5);
    float d = length(c);
    if (d > 0.5) discard;
    float alpha = (1.0 - smoothstep(0.1, 0.5, d)) * vDepthFade * (0.55 + vScanBoost * 0.45);
    gl_FragColor = vec4(uColor * (1.0 + vScanBoost * 0.6), alpha);
  }
`;

// Wireframe edges: same scan-reactive brightening, flat glowing lines.
const LINES_VERTEX = /* glsl */ `
  uniform float uScanY;
  uniform float uScanHalfHeight;
  varying float vScanBoost;
  void main() {
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    float dist = abs(worldPosition.y - uScanY);
    vScanBoost = max(0.0, 1.0 - dist / uScanHalfHeight);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const LINES_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vScanBoost;
  void main() {
    gl_FragColor = vec4(uColor * (1.0 + vScanBoost * 0.8), uOpacity + vScanBoost * 0.5);
  }
`;

// Dark translucent surface with a fresnel rim glow for volume/silhouette -
// not scan-reactive (the spec only calls for the scan band to brighten
// points/edges, not this base surface).
const SURFACE_VERTEX = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vViewDir;
  void main() {
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPosition.xyz);
    gl_Position = projectionMatrix * mvPosition;
  }
`;
const SURFACE_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uRimColor;
  uniform float uOpacityBase;
  uniform float uRimPower;
  varying vec3 vNormal;
  varying vec3 vViewDir;
  void main() {
    // abs(), not clamp(dot, 0, 1): triangle winding (not this shading
    // normal) is what three.js's FrontSide culling already uses to pick
    // which faces are visible, so a visible fragment's own shading normal
    // can still legitimately dot to a small negative value depending on
    // the source mesh's normal convention - clamping that to 0 first would
    // read as "always facing away", pushing fresnel to its max (1.0)
    // everywhere instead of only at the true silhouette/grazing edges.
    float facing = abs(dot(normalize(vNormal), normalize(vViewDir)));
    float fresnel = pow(1.0 - facing, uRimPower);
    vec3 color = mix(uColor, uRimColor, fresnel);
    float alpha = clamp(uOpacityBase + fresnel * 0.85, 0.0, 1.0);
    gl_FragColor = vec4(color, alpha);
  }
`;

function readCssColor(varName, fallback) {
  const value = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
  return new THREE.Color(value || fallback);
}

// Reads the same --mesh-* tokens FaceMeshHero's old canvas renderer used
// (src/index.css) - dark is already cyan-blue, light is already violet, so
// no new design tokens are needed for this swap.
function readThemeUniforms() {
  const explicitTheme = document.documentElement.dataset.theme;
  const isLight = explicitTheme ? explicitTheme === "light" : !window.matchMedia("(prefers-color-scheme: dark)").matches;
  const point = readCssColor("--mesh-scan-bright", isLight ? "#6d4aff" : "#8be9ff");
  const edge = readCssColor("--mesh-grad-2", isLight ? "#5b7ff5" : "#3b82f6");
  const surface = readCssColor("--mesh-surface", isLight ? "#6d4aff" : "#3b82f6");
  const rim = readCssColor("--mesh-contour", isLight ? "#4a2fd1" : "#8be9ff");
  return { isLight, point, edge, surface, rim };
}

// Loads + normalizes the head geometry once: centered at the origin and
// scaled so its bounding sphere has radius 1, so the rest of this module
// (camera distance, scan-band range) never needs to know the source
// model's native units.
async function loadNormalizedHeadGeometry() {
  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync(MODEL_URL);
  let headMesh = null;
  gltf.scene.traverse((obj) => {
    if (!headMesh && obj.isMesh) headMesh = obj;
  });
  const geometry = headMesh.geometry.clone();
  geometry.center();
  geometry.computeBoundingSphere();
  const scale = 1 / geometry.boundingSphere.radius;
  geometry.scale(scale, scale, scale);
  geometry.computeVertexNormals();
  return geometry;
}

export async function createHeadScene(canvas, { quality = "desktop", preserveDrawingBuffer = false } = {}) {
  const isTouch = quality === "touch";
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer });
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 20);
  camera.position.set(0, 0.05, 3.4);
  camera.lookAt(0, 0, 0);

  const group = new THREE.Group();
  scene.add(group);

  const geometry = await loadNormalizedHeadGeometry();
  const theme = readThemeUniforms();

  // --- (c) base surface - solid-ish, writes depth so the point cloud/
  // wireframe behind the head are naturally hidden (see renderOrder below).
  const surfaceUniforms = {
    uColor: { value: theme.surface.clone().multiplyScalar(0.5) },
    uRimColor: { value: theme.rim.clone() },
    uOpacityBase: { value: theme.isLight ? 0.22 : 0.16 },
    uRimPower: { value: 2.2 },
  };
  const surfaceMaterial = new THREE.ShaderMaterial({
    uniforms: surfaceUniforms,
    vertexShader: SURFACE_VERTEX,
    fragmentShader: SURFACE_FRAGMENT,
    transparent: true,
    depthWrite: true,
  });
  const surfaceMesh = new THREE.Mesh(geometry, surfaceMaterial);
  surfaceMesh.renderOrder = 0;
  group.add(surfaceMesh);

  // --- (a) dense point cloud, sampled across the surface.
  const pointCount = isTouch ? POINT_COUNT_TOUCH : POINT_COUNT_DESKTOP;
  const sampler = new MeshSurfaceSampler(new THREE.Mesh(geometry)).build();
  const pointPositions = new Float32Array(pointCount * 3);
  const samplePos = new THREE.Vector3();
  for (let i = 0; i < pointCount; i++) {
    sampler.sample(samplePos);
    pointPositions[i * 3] = samplePos.x;
    pointPositions[i * 3 + 1] = samplePos.y;
    pointPositions[i * 3 + 2] = samplePos.z;
  }
  const pointsGeometry = new THREE.BufferGeometry();
  pointsGeometry.setAttribute("position", new THREE.BufferAttribute(pointPositions, 3));
  const pointsUniforms = {
    uColor: { value: theme.point.clone() },
    uSize: { value: isTouch ? 3.4 : 2.4 },
    uPixelRatio: { value: renderer.getPixelRatio() },
    uScanY: { value: -10 },
    uScanHalfHeight: { value: 0.32 },
  };
  const pointsMaterial = new THREE.ShaderMaterial({
    uniforms: pointsUniforms,
    vertexShader: POINTS_VERTEX,
    fragmentShader: POINTS_FRAGMENT,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: theme.isLight ? THREE.NormalBlending : THREE.AdditiveBlending,
  });
  const pointCloud = new THREE.Points(pointsGeometry, pointsMaterial);
  pointCloud.renderOrder = 1;
  group.add(pointCloud);

  // --- (b) low-poly wireframe - built async (after the first frame has
  // already painted via the surface+points above) and skipped entirely on
  // touch devices, per the spec. SimplifyModifier is edge-collapse based
  // and can take a noticeable moment on a ~9k-vertex mesh, so it's never
  // run on the main thread's critical first-paint path.
  let wireframeGroup = null;
  let wireframeLineMaterial = null;
  let wireframeNodeMaterial = null;

  function buildWireframe() {
    if (isTouch || wireframeGroup) return;
    const modifier = new SimplifyModifier();
    const vertexCount = geometry.attributes.position.count;
    // Triangles:vertices is ~2:1 for a closed mesh, so this ballpark keeps
    // the simplified mesh inside the spec's 1500-3000 face range.
    const targetVertexCount = Math.max(400, Math.round(WIREFRAME_TARGET_FACES * 0.55));
    const removeCount = Math.max(0, vertexCount - targetVertexCount);
    let simplified;
    try {
      simplified = modifier.modify(geometry.clone(), removeCount);
    } catch {
      return; // simplification is a decorative extra - never fatal if it fails
    }

    const edgesGeometry = new THREE.EdgesGeometry(simplified, 12);
    wireframeLineMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: theme.edge.clone() },
        uOpacity: { value: 0.28 },
        uScanY: { value: -10 },
        uScanHalfHeight: { value: 0.32 },
      },
      vertexShader: LINES_VERTEX,
      fragmentShader: LINES_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: theme.isLight ? THREE.NormalBlending : THREE.AdditiveBlending,
    });
    const lineSegments = new THREE.LineSegments(edgesGeometry, wireframeLineMaterial);

    // Brighter nodes at a sparse subset of the simplified mesh's own
    // vertices - reuses the same point-sprite shader as the dense cloud.
    const simplifiedPositions = simplified.attributes.position;
    const nodeCount = Math.min(BRIGHT_NODE_COUNT, simplifiedPositions.count);
    const step = Math.max(1, Math.floor(simplifiedPositions.count / nodeCount));
    const nodePositions = new Float32Array(nodeCount * 3);
    for (let i = 0; i < nodeCount; i++) {
      const idx = Math.min(simplifiedPositions.count - 1, i * step);
      nodePositions[i * 3] = simplifiedPositions.getX(idx);
      nodePositions[i * 3 + 1] = simplifiedPositions.getY(idx);
      nodePositions[i * 3 + 2] = simplifiedPositions.getZ(idx);
    }
    const nodeGeometry = new THREE.BufferGeometry();
    nodeGeometry.setAttribute("position", new THREE.BufferAttribute(nodePositions, 3));
    wireframeNodeMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: theme.point.clone() },
        uSize: { value: 4.2 },
        uPixelRatio: { value: renderer.getPixelRatio() },
        uScanY: { value: -10 },
        uScanHalfHeight: { value: 0.32 },
      },
      vertexShader: POINTS_VERTEX,
      fragmentShader: POINTS_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: theme.isLight ? THREE.NormalBlending : THREE.AdditiveBlending,
    });
    const nodePoints = new THREE.Points(nodeGeometry, wireframeNodeMaterial);

    wireframeGroup = new THREE.Group();
    wireframeGroup.renderOrder = 2;
    wireframeGroup.add(lineSegments, nodePoints);
    group.add(wireframeGroup);
  }

  if (!isTouch) {
    if (typeof requestIdleCallback === "function") requestIdleCallback(buildWireframe, { timeout: 600 });
    else setTimeout(buildWireframe, 60);
  }

  function setTheme(isLight) {
    const t = readThemeUniforms();
    surfaceUniforms.uColor.value.copy(t.surface).multiplyScalar(0.5);
    surfaceUniforms.uRimColor.value.copy(t.rim);
    surfaceUniforms.uOpacityBase.value = isLight ? 0.22 : 0.16;
    pointsUniforms.uColor.value.copy(t.point);
    pointsMaterial.blending = isLight ? THREE.NormalBlending : THREE.AdditiveBlending;
    if (wireframeLineMaterial) {
      wireframeLineMaterial.uniforms.uColor.value.copy(t.edge);
      wireframeLineMaterial.blending = isLight ? THREE.NormalBlending : THREE.AdditiveBlending;
    }
    if (wireframeNodeMaterial) {
      wireframeNodeMaterial.uniforms.uColor.value.copy(t.point);
      wireframeNodeMaterial.blending = isLight ? THREE.NormalBlending : THREE.AdditiveBlending;
    }
  }

  function update(elapsedS, { yaw = 0, pitch = 0, scanT = null } = {}) {
    group.rotation.y = yaw;
    group.rotation.x = pitch;
    const scanY = scanT === null ? -10 : -1.0 + scanT * 2.0;
    pointsUniforms.uScanY.value = scanY;
    if (wireframeLineMaterial) wireframeLineMaterial.uniforms.uScanY.value = scanY;
    if (wireframeNodeMaterial) wireframeNodeMaterial.uniforms.uScanY.value = scanY;
    renderer.render(scene, camera);
  }

  function resize(width, height, pixelRatio) {
    renderer.setPixelRatio(pixelRatio);
    pointsUniforms.uPixelRatio.value = pixelRatio;
    if (wireframeNodeMaterial) wireframeNodeMaterial.uniforms.uPixelRatio.value = pixelRatio;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }

  function dispose() {
    geometry.dispose();
    surfaceMaterial.dispose();
    pointsGeometry.dispose();
    pointsMaterial.dispose();
    if (wireframeGroup) {
      wireframeGroup.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) obj.material.dispose();
      });
    }
    renderer.dispose();
  }

  return { update, resize, dispose, setTheme };
}
