import './cm.js';
// The site's own fonts and stylesheet (as src/main.js loads them), for the
// home page's overlay drawn by its own ui.js.
import '@fontsource/anton';
import '@fontsource/oswald/500.css';
import '@fontsource/oswald/600.css';
import '@fontsource/oswald/700.css';
import '@fontsource/great-vibes';
import '@fontsource/eb-garamond/400.css';
import '@fontsource/eb-garamond/400-italic.css';
import '@fontsource-variable/noto-sans-sc';
import latinDot from '@fontsource/oswald/files/oswald-latin-500-normal.woff2?url';
import antonExtra from '../../fonts/anton-extra.woff2?url';
import '../../style.css';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { BUILDERS } from '../../three/buildings.js';
import { PaperPlane } from '../../three/props.js';
import { TextBlock, buildCluster, loadFonts, setTextColors, MASK } from '../../three/typography.js';
import { PAGES } from '../../pages.js';
import { paletteById, paletteCss } from '../../palettes.js';
import { renderNav, renderPages, renderFooter } from '../../ui.js';
import { TONES, U, applyLook, buildingMaterials } from './paint.js';
import { brushTexture, leafTexture, ivyTexture } from './textures.js';
import { createSky, createClouds, createHorizon } from './sky.js';
import { createFoliage, createIvy, createDrift } from './foliage.js';
import { createGround, createGrass } from './grass.js';
import { Post } from './post.js';

/*
 * Style B sample: the home page in a hand-painted look, seen as on the site
 * (its camera, its overlay). Not linked from the site; see lab/b/index.html.
 * ?free: a camera you can turn (for checking other angles).
 */

document.fonts.add(new FontFace('Latin Dot', `url(${latinDot}) format('woff2')`, { unicodeRange: 'U+00B7', weight: '100 900' }));
document.fonts.add(new FontFace('Anton Extra', `url(${antonExtra}) format('woff2')`, { unicodeRange: 'U+0391-03A9, U+2190, U+2192', weight: '400' }));


const params = new URLSearchParams(location.search);
const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;

const QUALITY = {
  high: { pr: 2, samples: 4, shadow: 2048, grass: 1, leaves: 1 },
  mid: { pr: 1.25, samples: 2, shadow: 1024, grass: 0.55, leaves: 0.8 },
  low: { pr: 1, samples: 0, shadow: 1024, grass: 0.3, leaves: 0.6 },
};
const phone = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 600;
// (a computer starts at high, a phone at mid)
let quality = params.get('q') in QUALITY ? params.get('q') : phone ? 'mid' : 'high';

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.3, 2000);
const HOME = { pos: new THREE.Vector3(-6, 1.5, 28), target: new THREE.Vector3(6, 15.5, 0) };
camera.position.copy(HOME.pos);

const HOME_SCENE = PAGES.find((p) => p.id === 'home').scene;
// how dark it is, for the lettering's colours (0 day and dusk, 1 night)
for (const t of Object.values(TONES)) {
  t.day.dark = 0;
  t.dusk.dark = 0;
  t.night.dark = 1;
}
// The colour tone: a = the site's (default), b = the sample's first one.
let tone = params.get('tone') === 'b' ? 'b' : 'a';

U.uBrush.value = brushTexture();
const leafTex = leafTexture();
const ivyTex = ivyTexture();
applyLook(TONES[tone].day, TONES[tone].day, 0);

/* ------------------------------ the scene ------------------------------- */

const mats = buildingMaterials();
const building = BUILDERS.home(mats);
building.traverse((o) => {
  if (o.isMesh) o.castShadow = o.receiveShadow = true;
});
scene.add(building);

// The street lamp of the home page (its pole and head; the beam is style A's device).
const lamp = new THREE.Group();
const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.16, 20.3, 14), mats.lamp);
pole.position.y = 10.15;
const head = new THREE.Mesh(new THREE.CylinderGeometry(1.55, 1.35, 0.36, 48), mats.lamp);
head.position.y = 20.12;
const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.65, 0.2, 24), mats.lamp);
cap.position.y = 20.4;
const bulb = new THREE.Mesh(new THREE.CylinderGeometry(1.32, 1.32, 0.08, 48), mats.bulb);
bulb.position.y = 19.9;
const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.62, 0.4, 16), mats.lamp);
foot.position.y = 0.2;
for (const m of [pole, head, cap, bulb, foot]) {
  m.castShadow = m.receiveShadow = true;
  lamp.add(m);
}
lamp.position.set(6.5, 0, 13);
scene.add(lamp);

const ground = createGround();
scene.add(ground);

const sky = createSky();
scene.add(sky);
const clouds = createClouds();
scene.add(clouds.mesh);
scene.add(createHorizon());

// Trees: the home page's three (bigger and leafier here), others framing the
// picture, shrubs along the foot of the building, a few crowns behind it.
const TREES = [
  { x: -21, z: 8, trunk: 3.4, r: 4.4, seed: 1 },
  { x: 36, z: -2, trunk: 4.2, r: 5.2, seed: 2 },
  { x: -27, z: 14, trunk: 3, r: 5, seed: 3 },
  { x: -17, z: 21, trunk: 2.6, r: 4.2, seed: 4 },
  { x: 25, z: 14, trunk: 3.2, r: 4.4, seed: 5 },
  { x: 44, z: 6, trunk: 4, r: 5.5, seed: 6 },
  { x: -38, z: 2, trunk: 4, r: 6, seed: 7 },
  // behind the building, over the low wing's roof
  { x: 20, z: -30, trunk: 7, r: 6.5, seed: 8 },
  { x: 2, z: -34, trunk: 8, r: 7, seed: 9 },
  { x: -40, z: -22, trunk: 6, r: 6.5, seed: 10 },
  { x: 44, z: -24, trunk: 6, r: 6, seed: 11 },
  // shrubs (no trunk) along the building's foot and the lawn's edge
  { x: -25, z: 5.2, trunk: 0, r: 2.3, squash: 0.62, cards: 26, seed: 12 },
  { x: -10, z: 5.5, trunk: 0, r: 1.9, squash: 0.6, cards: 24, seed: 13 },
  { x: 14, z: 0.6, trunk: 0, r: 2.1, squash: 0.62, cards: 24, seed: 14 },
  { x: 27, z: 0.4, trunk: 0, r: 2.4, squash: 0.62, cards: 26, seed: 15 },
  { x: 39, z: 13, trunk: 0, r: 3, squash: 0.65, cards: 30, seed: 16 },
  { x: -33, z: 18, trunk: 0, r: 3.2, squash: 0.65, cards: 30, seed: 17 },
  { x: 12, z: 16.5, trunk: 0, r: 1.8, squash: 0.6, cards: 22, seed: 18 },
  { x: -3, z: 7.2, trunk: 0, r: 1.6, squash: 0.6, cards: 22, seed: 19 },
  { x: 20, z: 3.2, trunk: 0, r: 1.8, squash: 0.6, cards: 22, seed: 20 },
];
// (the site's own three trees apart: the detached manner keeps only those)
const foliage = createFoliage(TREES.slice(0, 3), leafTex, mats.trunk);
scene.add(foliage.group);
const extraTrees = createFoliage(TREES.slice(3), leafTex, mats.trunk);
scene.add(extraTrees.group);

// Ivy hanging from the cantilever, the balcony slab, the terrace and the stair tower.
const ivy = [];
{
  let s = 3;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const run = (x0, x1, y, z, n, len, facing = 'z') => {
    for (let i = 0; i < n; i++) {
      const x = x0 + r() * (x1 - x0);
      ivy.push({ x: facing === 'z' ? x : z, y, z: facing === 'z' ? z : x, w: 1.0 + r() * 0.6, len: len[0] + r() * (len[1] - len[0]), facing });
    }
  };
  // (in bunches: a few strands close together, as ivy grows)
  const bunch = (x0, x1, y, z, groups, per, len) => {
    for (let g = 0; g < groups; g++) {
      const cx = x0 + r() * (x1 - x0);
      run(cx - 0.9, cx + 0.9, y, z, per, len);
    }
  };
  // (none on the cantilever's face: it read as a stain behind the title's "Jeu de")
  bunch(-25.5, 5.5, 5.0, 2.45, 8, 3, [1.2, 3.4]);
  bunch(8.5, 31, 8.8, -4.95, 8, 3, [1.5, 4.4]);
  bunch(32.6, 36.4, 25, -7.95, 2, 3, [6, 14]);
  bunch(-13.4, -6.6, 25.2, -4.9, 2, 3, [1.5, 3.2]);
}
const ivyMesh = createIvy(ivy, ivyTex);
scene.add(ivyMesh);
const drift = createDrift();
scene.add(drift);

const grass = createGrass({
  count: 30000,
  areas: [
    { x0: -26, x1: 32, z0: 12, z1: 34, share: 0.55 },
    // tall grass just in front of the camera, filling the foot of the picture
    { x0: -14, x1: 20, z0: 18, z1: 27, share: 0.22, tall: 1.6 },
    { x0: -60, x1: 75, z0: 12, z1: 70, share: 0.23 },
  ],
  paveEdge: 11.8,
  clear: [-6, 28, 3.2],
});
scene.add(grass.mesh);

// The sun (only its shadows are used: the shading is our own, see paint.js).
const sun = new THREE.DirectionalLight(0xffffff, 0);
sun.castShadow = true;
sun.shadow.camera.left = -62;
sun.shadow.camera.right = 62;
sun.shadow.camera.top = 52;
sun.shadow.camera.bottom = -40;
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 320;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.05;
sun.shadow.radius = 2.5;
const SUN_AT = new THREE.Vector3(4, 6, -2);
sun.target.position.copy(SUN_AT);
scene.add(sun, sun.target);

/* ---------------------- the lamp's beam (as on the site) --------------------- */

// Inside the cone the picture shows the other time of day (post.js).
const LAMP = { x: HOME_SCENE.lamp.p[0], z: HOME_SCENE.lamp.p[1], top: HOME_SCENE.lamp.h - 0.14, r0: 1.25, r1: HOME_SCENE.lamp.h * 0.42 };
const coneGeo = new THREE.CylinderGeometry(LAMP.r0, LAMP.r1, LAMP.top, 72, 1, true);
coneGeo.translate(LAMP.x, LAMP.top / 2, LAMP.z);
const maskScene = new THREE.Scene();
maskScene.add(new THREE.Mesh(coneGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, depthTest: false, depthWrite: false })));
let beamOn = params.get('beam') !== '0';

// The cone's box on screen (in the render's pixels), or the whole frame when
// the camera stands inside or behind it; null when it is off screen.
const beamBox = new THREE.Vector4();
const tmpV = new THREE.Vector3();
const tmpW = new THREE.Vector3();
function coneBox() {
  const w = post.size.x;
  const h = post.size.y;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    for (const [y, r] of [
      [LAMP.top, LAMP.r0],
      [0, LAMP.r1],
    ]) {
      tmpV.set(LAMP.x + Math.cos(a) * r, y, LAMP.z + Math.sin(a) * r);
      if (tmpW.copy(tmpV).applyMatrix4(camera.matrixWorldInverse).z > -camera.near * 2) return beamBox.set(0, 0, w, h);
      tmpV.project(camera);
      x0 = Math.min(x0, tmpV.x);
      x1 = Math.max(x1, tmpV.x);
      y0 = Math.min(y0, tmpV.y);
      y1 = Math.max(y1, tmpV.y);
    }
  }
  const px0 = Math.max(0, Math.floor(((x0 + 1) / 2) * w) - 4);
  const py0 = Math.max(0, Math.floor(((y0 + 1) / 2) * h) - 4);
  const px1 = Math.min(w, Math.ceil(((x1 + 1) / 2) * w) + 4);
  const py1 = Math.min(h, Math.ceil(((y1 + 1) / 2) * h) + 4);
  if (px1 <= px0 || py1 <= py0) return null;
  return beamBox.set(px0, py0, px1 - px0, py1 - py0);
}

/* ------------------------- the paper plane, the lettering ------------------- */

// (seen from below, its underside: the paper is drawn on both sides, as on the site)
const plane = new PaperPlane(HOME_SCENE.plane);
plane.mesh.material = mats.paper;
plane.mesh.userData.maskMaterial = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide });
scene.add(plane.mesh);

const texts = [];
const scheme = paletteById('grapefruit');
setTextColors({ accent: scheme.accent, ink: scheme.ink, light: scheme.light, cream: scheme.cream });
const LETTER_MASK = new THREE.ShaderMaterial({
  uniforms: { map: { value: null } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: 'uniform sampler2D map; varying vec2 vUv; void main() { if (texture2D(map, vUv).a < 0.5) discard; gl_FragColor = vec4(0.5, 0.5, 1.0, 0.5); }',
  side: THREE.DoubleSide,
});
let cluster = null;
(async () => {
  const c = HOME_SCENE.cluster;
  await loadFonts([
    ...HOME_SCENE.texts,
    { t: c.title, f: 'display' },
    { t: c.cn, f: 'cn' },
    { t: c.caps, f: 'caps' },
    { t: (c.script || '') + (c.decor || ''), f: 'script' },
  ]);
  const aniso = renderer.capabilities.getMaxAnisotropy();
  cluster = buildCluster(c, aniso);
  scene.add(cluster.group);
  texts.push(...cluster.blocks);
  for (const spec of HOME_SCENE.texts) {
    const b = new TextBlock(spec, aniso);
    scene.add(b.mesh);
    texts.push(b);
  }
  // In the ink's normal pass the letters say "no ink here", so building
  // edges behind them don't draw over them.
  for (const b of texts) {
    const m = LETTER_MASK.clone();
    m.uniforms.map.value = b.material.uniforms.map.value;
    m.depthTest = b.material.depthTest;
    b.mesh.userData.maskMaterial = m;
  }
  placeCluster();
  post.collect(scene);
  window.__lettered = true;
})();

// As the site does (World.fitClusters): the title moves toward its portrait
// place, and shrinks, as the screen gets narrower.
function placeCluster() {
  if (!cluster) return;
  const c = HOME_SCENE.cluster;
  const t = 1 - THREE.MathUtils.smoothstep(camera.aspect, 0.62, 1.1);
  cluster.group.position.fromArray(c.p);
  cluster.group.scale.setScalar(1);
  if (!c.portrait || t <= 0) return;
  cluster.group.position.lerp(new THREE.Vector3(...c.portrait.p), t);
  cluster.group.scale.setScalar(THREE.MathUtils.lerp(1, c.portrait.scale ?? 1, t));
}

/* ------------------------------- camera --------------------------------- */

// As on the site (World.viewFor / updateCamera): the page's view, its slight
// roll, and a hand-held drift that follows the pointer.
const VIEW = HOME_SCENE.view;
const basePos = new THREE.Vector3(...VIEW.pos);
const baseQuat = new THREE.Quaternion()
  .setFromRotationMatrix(new THREE.Matrix4().lookAt(basePos, new THREE.Vector3(...VIEW.target), new THREE.Vector3(0, 1, 0)))
  .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), VIEW.roll || 0));
const pointer = new THREE.Vector2();
const parallax = new THREE.Vector2();
const qDrift = new THREE.Quaternion();
const eDrift = new THREE.Euler();
addEventListener('pointermove', (e) => pointer.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1));
const damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));
let controls = null;
if (params.has('free')) {
  controls = new OrbitControls(camera, canvas);
  controls.target.copy(HOME.target);
  controls.enableDamping = true;
  controls.update();
}
function updateCamera(dt) {
  if (controls) {
    controls.update();
    if (camera.position.y < 0.6) camera.position.y = 0.6;
    return;
  }
  parallax.x = damp(parallax.x, pointer.x, 2.5, dt);
  parallax.y = damp(parallax.y, pointer.y, 2.5, dt);
  const t = U.uTime.value;
  const sway = Math.sin(t * 0.25) * 0.004;
  qDrift.setFromEuler(eDrift.set(parallax.y * 0.022 + sway, -parallax.x * 0.035, 0, 'YXZ'));
  camera.position.copy(basePos);
  camera.position.y += Math.sin(t * 0.4) * 0.05;
  camera.quaternion.copy(baseQuat).multiply(qDrift);
}

/* ------------------------------- passes --------------------------------- */

const post = new Post(renderer, { samples: QUALITY[quality].samples });
post.collect(scene);
MASK.tMask.value = post.mask.texture;

function applyQuality() {
  const q = QUALITY[quality];
  const pr = Math.min(devicePixelRatio || 1, q.pr);
  renderer.setPixelRatio(pr);
  renderer.setSize(innerWidth, innerHeight, false);
  const w = Math.round(innerWidth * pr);
  const h = Math.round(innerHeight * pr);
  post.setSize(w, h, q.samples);
  // (the lettering finds the beam by its pixel on the mask: same size as the render)
  MASK.tMask.value = post.mask.texture;
  MASK.uMaskRes.value.copy(post.size);
  if (sun.shadow.mapSize.x !== q.shadow) {
    sun.shadow.mapSize.set(q.shadow, q.shadow);
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
  }
  grass.mesh.geometry.instanceCount = Math.round(grass.count * q.grass);
  foliage.mesh.geometry.instanceCount = Math.round(foliage.count * q.leaves);
  extraTrees.mesh.geometry.instanceCount = Math.round(extraTrees.count * q.leaves);
  document.querySelectorAll('[data-mood]').forEach((b) => {
  b.setAttribute('aria-pressed', +b.dataset.mood === mood);
  b.addEventListener('click', () => setMood(+b.dataset.mood));
});
document.querySelectorAll('[data-q]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.q === quality));
}

function resize() {
  camera.aspect = innerWidth / innerHeight;
  // a narrow, upright screen keeps the width of view of a 5:4 one (as the
  // site does, World.adaptFov), up to 92 degrees
  const fov = HOME_SCENE.view.fov;
  camera.fov = camera.aspect >= 1.25 ? fov : Math.min(THREE.MathUtils.radToDeg(2 * Math.atan((Math.tan(THREE.MathUtils.degToRad(fov) / 2) * 1.25) / camera.aspect)), 92);
  camera.updateProjectionMatrix();
  applyQuality();
  placeCluster();
}
addEventListener('resize', resize);
resize();

/* ------------------------------- looks ---------------------------------- */

let look = { from: TONES[tone].day, to: TONES[tone].day, t: 1, e: 1, name: 'day' };
function setLook(name) {
  const cur = { ...look };
  // (start from wherever the current blend is, as a snapshot)
  const snap = structuredCloneLook(cur);
  look = { from: snap, to: TONES[tone][name], t: 0, e: 0, name };
  document.querySelectorAll('[data-look]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.look === name));
  showTheme(name);
}
function setTone(t) {
  tone = t;
  setLook(look.name);
  document.querySelectorAll('[data-tone]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.tone === t));
}
function structuredCloneLook(l) {
  const out = {};
  const a = l.from, b = l.to, t = Math.min(l.t, 1);
  for (const k of Object.keys(b)) {
    const x = a[k], y = b[k];
    if (typeof y === 'number') out[k] = x + (y - x) * t;
    else if (Array.isArray(y)) out[k] = y.map((c, i) => x[i].clone().lerp(c, t));
    else out[k] = x.clone().lerp(y, t);
  }
  return out;
}

/* -------------------------------- loop ---------------------------------- */

let lastT = performance.now();
const fpsEl = document.getElementById('fps');
let acc = 0;
let frames = 0;
const sunPos = new THREE.Vector3();

const lens = new THREE.Vector3(LAMP.x, LAMP.top, LAMP.z);
const beam = {
  maskScene,
  box: null,
  main: () => applyLook(look.from, look.to, look.e),
  // by day or at dusk the beam shows the night; by night, the day
  other: () => {
    const o = TONES[tone][look.name === 'night' ? 'day' : 'night'];
    applyLook(o, o, 0);
    // (as on the site: the night seen through the beam keeps fewer clouds,
    // so by day the beam reads as a deep, clear night)
    if (look.name !== 'night') U.uLayer.value *= 0.35;
  },
};

// The manner: hand-painted (0) or detached (1): still, flat, white and empty
// (only the site's three trees, no ivy, no grass blades or drifting leaves,
// knife-edged shadows, a pale, quiet sky, thin cold lines, less colour).
let mood = params.get('mood') === 'aloof' ? 1 : 0;
U.uAloof.value = mood;
function setMood(m) {
  mood = m;
  document.querySelectorAll('[data-mood]').forEach((b) => b.setAttribute('aria-pressed', +b.dataset.mood === m));
}

let frameNo = 0;
function frame(dt) {
  U.uTime.value += dt;
  const a = U.uAloof;
  if (a.value !== mood) a.value = mood > a.value ? Math.min(mood, a.value + dt / 1.2) : Math.max(mood, a.value - dt / 1.2);
  const busy = a.value < 0.5;
  extraTrees.group.visible = ivyMesh.visible = grass.mesh.visible = drift.visible = busy;
  U.uWind.value = 1 - 0.7 * a.value;
  // the shadows (swaying trees) every other frame
  renderer.shadowMap.needsUpdate = frameNo++ % 2 === 0;
  if (look.t < 1) look.t = Math.min(1, look.t + dt / 1.6);
  look.e = look.t * look.t * (3 - 2 * look.t);
  applyLook(look.from, look.to, look.e);
  const dark = (look.from.dark ?? 0) + ((look.to.dark ?? 0) - (look.from.dark ?? 0)) * look.e;
  sunPos.copy(U.uSunDir.value).multiplyScalar(160).add(SUN_AT);
  sun.position.copy(sunPos);
  updateCamera(dt);
  camera.updateMatrixWorld();
  sky.position.copy(camera.position);
  clouds.mesh.visible = U.uPuffs.value > 0.01;
  if (clouds.mesh.visible) clouds.sort(camera);
  plane.update(U.uTime.value);
  for (const t of texts) t.update(dark, 1);
  // the lens glows: lit inside its own beam by day, brightest at night
  const g = post.mat.uniforms;
  tmpV.copy(lens).applyMatrix4(camera.matrixWorldInverse);
  if (tmpV.z < -1) {
    const dist = -tmpV.z;
    tmpV.copy(lens).project(camera);
    g.uGlowPos.value.set(((tmpV.x + 1) / 2) * post.size.x, ((tmpV.y + 1) / 2) * post.size.y);
    g.uGlowR.value = (1.6 / dist) * (post.size.y / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)));
    g.uGlowK.value = beamOn ? 0.5 + 0.5 * Math.max(dark, U.uNight.value * 0.6) : U.uNight.value * 0.9;
  } else g.uGlowK.value = 0;
  beam.box = beamOn ? coneBox() : null;
  post.render(scene, camera, beam);
}

function loop() {
  const now = performance.now();
  const dt = Math.min((now - lastT) / 1000, 0.1);
  lastT = now;
  frame(dt);
  acc += dt;
  frames++;
  if (acc > 0.5) {
    fpsEl.textContent = `${Math.round(frames / acc)} fps`;
    acc = 0;
    frames = 0;
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

/* ------------------------- the site's overlay --------------------------- */

{
  const style = document.createElement('style');
  style.textContent = paletteCss(scheme);
  document.head.appendChild(style);
  const nav = document.getElementById('nav');
  const stage = document.getElementById('stage');
  renderNav(PAGES, nav);
  renderPages(PAGES, stage);
  const home = PAGES.findIndex((p) => p.id === 'home');
  const page = stage.querySelectorAll('.page')[home];
  page.classList.add('is-active');
  requestAnimationFrame(() => page.classList.add('is-in'));
  setTimeout(() => page.classList.add('is-settled'), 1600);
  nav.querySelectorAll('a').forEach((a) => {
    a.classList.toggle('is-active', a.dataset.nav === 'home');
    // (the other buildings are the site's: go there)
    if (a.dataset.nav !== 'home') a.href = `/#/${a.dataset.nav}`;
    else a.addEventListener('click', (e) => e.preventDefault());
  });
  renderFooter(PAGES[home], document.getElementById('bottom'));
  // (the fine print is fitted to its fonts: again once they have all arrived)
  document.fonts.ready.then(() => renderFooter(PAGES[home], document.getElementById('bottom')));
}
// The site's day / night switch: day and night of the current tone (dusk counts as day).
const dnBtn = document.getElementById('daynight');
function showTheme(name) {
  const night = name === 'night';
  document.documentElement.dataset.theme = night ? 'night' : 'day';
  dnBtn.querySelector('.dn-label').textContent = night ? 'NIGHT' : 'DAY';
}
dnBtn.addEventListener('click', () => setLook(look.name === 'night' ? 'day' : 'night'));

/* --------------------------------- UI ----------------------------------- */

document.querySelectorAll('[data-look]').forEach((b) => b.addEventListener('click', () => setLook(b.dataset.look)));
document.querySelectorAll('[data-tone]').forEach((b) => {
  b.setAttribute('aria-pressed', b.dataset.tone === tone);
  b.addEventListener('click', () => setTone(b.dataset.tone));
});
document.querySelectorAll('[data-mood]').forEach((b) => {
  b.setAttribute('aria-pressed', +b.dataset.mood === mood);
  b.addEventListener('click', () => setMood(+b.dataset.mood));
});
document.querySelectorAll('[data-q]').forEach((b) =>
  b.addEventListener('click', () => {
    quality = b.dataset.q;
    applyQuality();
  }),
);
const beamBtn = document.getElementById('beam');
beamBtn.setAttribute('aria-pressed', beamOn);
beamBtn.addEventListener('click', () => {
  beamOn = !beamOn;
  beamBtn.setAttribute('aria-pressed', beamOn);
});
const inkBtn = document.getElementById('ink');
inkBtn.addEventListener('click', () => {
  post.ink = !post.ink;
  inkBtn.setAttribute('aria-pressed', post.ink);
});
if (params.get('look') in TONES[tone]) {
  setLook(params.get('look'));
  look.t = 1;
}

// For checking frames by hand (headless captures): step the scene n frames.
window.__b = {
  beam,
  renderer,
  scene,
  camera,
  controls,
  post,
  setLook,
  setTone,
  setMood,
  step(n = 1, dt = 1 / 60) {
    for (let i = 0; i < n; i++) frame(dt);
  },
  view(pos, target) {
    if (!controls) return;
    camera.position.set(...pos);
    controls.target.set(...target);
    controls.update();
  },
  stats: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles, cards: foliage.count, blades: grass.count, quality }),
};
