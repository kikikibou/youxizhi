import './cm.js';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { BUILDERS } from '../../three/buildings.js';
import { LOOKS, U, applyLook, buildingMaterials } from './paint.js';
import { brushTexture, leafTexture, ivyTexture } from './textures.js';
import { createSky, createClouds, createHorizon } from './sky.js';
import { createFoliage, createIvy, createDrift } from './foliage.js';
import { createGround, createGrass } from './grass.js';
import { Post } from './post.js';

/*
 * Style B sample: the home page's building in a hand-painted look, with a
 * camera you can move. Not linked from the site; see lab/b/index.html.
 */


const params = new URLSearchParams(location.search);
const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const QUALITY = {
  high: { pr: 2, samples: 4, shadow: 2048, grass: 1, leaves: 1 },
  mid: { pr: 1.5, samples: 2, shadow: 1024, grass: 0.55, leaves: 0.8 },
  low: { pr: 1, samples: 0, shadow: 1024, grass: 0.3, leaves: 0.6 },
};
const phone = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 600;
let quality = params.get('q') in QUALITY ? params.get('q') : phone ? 'mid' : 'high';

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.3, 2000);
const HOME = { pos: new THREE.Vector3(-6, 1.5, 28), target: new THREE.Vector3(6, 15.5, 0) };
camera.position.copy(HOME.pos);

U.uBrush.value = brushTexture();
const leafTex = leafTexture();
const ivyTex = ivyTexture();
applyLook(LOOKS.day, LOOKS.day, 0);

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
const foliage = createFoliage(TREES, leafTex, mats.trunk);
scene.add(foliage.group);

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
  bunch(-29, 2.4, 21.6, 4.62, 12, 4, [2.5, 10]);
  bunch(-25.5, 5.5, 5.0, 2.45, 8, 3, [1.2, 3.4]);
  bunch(8.5, 31, 8.8, -4.95, 8, 3, [1.5, 4.4]);
  bunch(32.6, 36.4, 25, -7.95, 2, 3, [6, 14]);
  bunch(-13.4, -6.6, 25.2, -4.9, 2, 3, [1.5, 3.2]);
}
scene.add(createIvy(ivy, ivyTex));
scene.add(createDrift());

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

/* ------------------------------- camera --------------------------------- */

const controls = new OrbitControls(camera, canvas);
controls.target.copy(HOME.target);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.minDistance = 8;
controls.maxDistance = 95;
controls.minPolarAngle = 0.35;
controls.maxPolarAngle = 2.05;
controls.update();

/* ------------------------------- passes --------------------------------- */

const post = new Post(renderer, { samples: QUALITY[quality].samples });
post.collect(scene);

function applyQuality() {
  const q = QUALITY[quality];
  const pr = Math.min(devicePixelRatio || 1, q.pr);
  renderer.setPixelRatio(pr);
  renderer.setSize(innerWidth, innerHeight, false);
  const w = Math.round(innerWidth * pr);
  const h = Math.round(innerHeight * pr);
  post.setSize(w, h, q.samples);
  if (sun.shadow.mapSize.x !== q.shadow) {
    sun.shadow.mapSize.set(q.shadow, q.shadow);
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
  }
  grass.mesh.geometry.instanceCount = Math.round(grass.count * q.grass);
  foliage.mesh.geometry.instanceCount = Math.round(foliage.count * q.leaves);
  document.querySelectorAll('[data-q]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.q === quality));
}

function resize() {
  camera.aspect = innerWidth / innerHeight;
  // a narrow, upright screen: widen the view so the building still fits
  camera.fov = camera.aspect < 0.8 ? 72 : 58;
  camera.updateProjectionMatrix();
  applyQuality();
}
addEventListener('resize', resize);
resize();

/* ------------------------------- looks ---------------------------------- */

let look = { from: LOOKS.day, to: LOOKS.day, t: 1, name: 'day' };
function setLook(name) {
  const cur = { ...look };
  // (start from wherever the current blend is, as a snapshot)
  const snap = structuredCloneLook(cur);
  look = { from: snap, to: LOOKS[name], t: 0, name };
  document.querySelectorAll('[data-look]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.look === name));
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

function frame(dt) {
  U.uTime.value += dt;
  if (look.t < 1) look.t = Math.min(1, look.t + dt / 1.6);
  const e = look.t * look.t * (3 - 2 * look.t);
  applyLook(look.from, look.to, e);
  sunPos.copy(U.uSunDir.value).multiplyScalar(160).add(SUN_AT);
  sun.position.copy(sunPos);
  controls.update();
  if (camera.position.y < 0.6) camera.position.y = 0.6;
  sky.position.copy(camera.position);
  clouds.sort(camera);
  post.render(scene, camera);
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

/* --------------------------------- UI ----------------------------------- */

document.querySelectorAll('[data-look]').forEach((b) => b.addEventListener('click', () => setLook(b.dataset.look)));
document.querySelectorAll('[data-q]').forEach((b) =>
  b.addEventListener('click', () => {
    quality = b.dataset.q;
    applyQuality();
  }),
);
const inkBtn = document.getElementById('ink');
inkBtn.addEventListener('click', () => {
  post.ink = !post.ink;
  inkBtn.setAttribute('aria-pressed', post.ink);
});
document.getElementById('home').addEventListener('click', () => {
  camera.position.copy(HOME.pos);
  controls.target.copy(HOME.target);
  controls.update();
});
if (phone) document.querySelector('.hint').textContent = '单指拖动转镜头 · 双指缩放和平移';
if (params.get('look') in LOOKS) {
  setLook(params.get('look'));
  look.t = 1;
}

// For checking frames by hand (headless captures): step the scene n frames.
window.__b = {
  renderer,
  scene,
  camera,
  controls,
  post,
  setLook,
  step(n = 1, dt = 1 / 60) {
    for (let i = 0; i < n; i++) frame(dt);
  },
  view(pos, target) {
    camera.position.set(...pos);
    controls.target.set(...target);
    controls.update();
  },
  stats: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles, cards: foliage.count, blades: grass.count, quality }),
};
