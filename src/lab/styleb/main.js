import './cm.js';
// The site's own fonts and stylesheet (as src/main.js loads them), for the
// pages' overlay drawn by its own ui.js.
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
import { SlideDevice, RibbonDevice, BeaconDevice } from '../../three/devices.js';
import { Ribbon } from '../../three/props.js';
import { buildDetails, rng, mazeRoute, mazeChest } from '../../three/details.js';
import { createRoute } from '../../three/route.js';
import { createChest } from '../../three/chest.js';
import { PoemInk } from '../../poemink.js';
import { TextBlock, buildCluster, loadFonts, setTextColors, MASK } from '../../three/typography.js';
import { PAGES } from '../../pages.js';
import { paletteById, paletteCss } from '../../palettes.js';
import { renderNav, renderPages, renderFooter, passHtml } from '../../ui.js';
import { TONES, U, applyLook, buildingMaterials, solidMaterial } from './paint.js';
import { brushTexture, leafTexture, ivyTexture } from './textures.js';
import { createSky, createClouds, createHorizon } from './sky.js';
import { createFoliage, createIvy, createDrift } from './foliage.js';
import { createGround, createGrass } from './grass.js';
import { Post } from './post.js';
import { createSkyline } from './skyline.js';
import { createSea } from './sea.js';
import { inSea } from '../../three/sea.js';

/*
 * Style B sample: the site's five pages in a hand-painted look,
 * standing on the plaza where they stand on the site, seen and switched as on
 * the site (src/three/World.js, src/app.js): the same views, the same camera
 * flight between them, the same day / night change, the same overlay. Not
 * linked from the site; see lab/b/index.html.
 *   #/debate   start on the debate page
 *   ?still     land at once (no flight in from above)
 *   ?free      a camera you can turn (for checking other angles)
 */

document.fonts.add(new FontFace('Latin Dot', `url(${latinDot}) format('woff2')`, { unicodeRange: 'U+00B7', weight: '100 900' }));
document.fonts.add(new FontFace('Anton Extra', `url(${antonExtra}) format('woff2')`, { unicodeRange: 'U+0391-03A9, U+2190, U+2192', weight: '400' }));

const params = new URLSearchParams(location.search);
const PLAZA_RADIUS = 56;
const UP = new THREE.Vector3(0, 1, 0);
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));

/* --------------------------- each page's dressing --------------------------- */

// In the page's building's own frame: painted trees (r: crown radius, trunk:
// below the crown; no trunk: a shrub), ivy (bunches hanging from an edge
// facing the plaza: x0, x1, top y, face z, groups, strands each, lengths),
// grass areas. The first `own` trees are the site's own (the detached manner
// keeps only those).
const SPECS = {
  home: {
    own: 3,
    trees: [
      { x: -21, z: 8, trunk: 3.4, r: 4.4, seed: 1 },
      { x: 36, z: -2, trunk: 4.2, r: 5.2, seed: 2 },
      { x: -27, z: 14, trunk: 3, r: 5, seed: 3 },
      { x: -17, z: 21, trunk: 2.6, r: 4.2, seed: 4 },
      { x: 25, z: 14, trunk: 3.2, r: 4.4, seed: 5 },
      { x: 44, z: 6, trunk: 4, r: 5.5, seed: 6 },
      { x: -38, z: 2, trunk: 4, r: 6, seed: 7 },
      { x: 20, z: -30, trunk: 7, r: 6.5, seed: 8 },
      { x: 2, z: -34, trunk: 8, r: 7, seed: 9 },
      { x: -40, z: -22, trunk: 6, r: 6.5, seed: 10 },
      { x: 44, z: -24, trunk: 6, r: 6, seed: 11 },
      { x: -25, z: 5.2, trunk: 0, r: 2.3, squash: 0.62, cards: 26, seed: 12 },
      { x: -10, z: 5.5, trunk: 0, r: 1.9, squash: 0.6, cards: 24, seed: 13 },
      { x: 14, z: 0.6, trunk: 0, r: 2.1, squash: 0.62, cards: 24, seed: 14 },
      { x: 27, z: 0.4, trunk: 0, r: 2.4, squash: 0.62, cards: 26, seed: 15 },
      { x: 39, z: 13, trunk: 0, r: 3, squash: 0.65, cards: 30, seed: 16 },
      { x: -33, z: 18, trunk: 0, r: 3.2, squash: 0.65, cards: 30, seed: 17 },
      { x: 12, z: 16.5, trunk: 0, r: 1.8, squash: 0.6, cards: 22, seed: 18 },
      { x: -3, z: 7.2, trunk: 0, r: 1.6, squash: 0.6, cards: 22, seed: 19 },
      { x: 20, z: 3.2, trunk: 0, r: 1.8, squash: 0.6, cards: 22, seed: 20 },
    ],
    // (none on the cantilever's face: it read as a stain behind the title's "Jeu de")
    ivy: [
      [-25.5, 5.5, 5.0, 2.45, 8, 3, [1.2, 3.4]],
      [8.5, 31, 8.8, -4.95, 8, 3, [1.5, 4.4]],
      [32.6, 36.4, 25, -7.95, 2, 3, [6, 14]],
      [-13.4, -6.6, 25.2, -4.9, 2, 3, [1.5, 3.2]],
    ],
    grass: [
      { x0: -26, x1: 32, z0: 12, z1: 34, share: 0.55 },
      { x0: -14, x1: 20, z0: 18, z1: 27, share: 0.22, tall: 1.6 },
      { x0: -40, x1: 45, z0: 12, z1: 40, share: 0.23 },
    ],
  },
  debate: {
    own: 2,
    trees: [
      { x: -24, z: 7, trunk: 3.5, r: 4.6, seed: 31 },
      { x: 26, z: 8, trunk: 3.2, r: 4.2, seed: 32 },
      { x: -31, z: 15, trunk: 3, r: 4.8, seed: 33 },
      { x: 33, z: 15, trunk: 3.2, r: 5, seed: 34 },
      { x: -34, z: -4, trunk: 5, r: 6, seed: 35 },
      { x: 34, z: -6, trunk: 4.5, r: 5.6, seed: 36 },
      { x: 1, z: -30, trunk: 8, r: 7, seed: 37 },
      { x: -28, z: -30, trunk: 7, r: 6.5, seed: 38 },
      { x: 30, z: -28, trunk: 7, r: 6.5, seed: 39 },
      { x: -22.5, z: 1.5, trunk: 0, r: 2.2, squash: 0.62, cards: 26, seed: 40 },
      { x: -4.5, z: 1.2, trunk: 0, r: 1.7, squash: 0.6, cards: 22, seed: 41 },
      { x: 24.5, z: 2, trunk: 0, r: 2.3, squash: 0.62, cards: 26, seed: 42 },
      { x: -17, z: 15.5, trunk: 0, r: 2.6, squash: 0.62, cards: 26, seed: 43 },
      { x: 17, z: 15.5, trunk: 0, r: 2.4, squash: 0.62, cards: 24, seed: 44 },
    ],
    ivy: [
      [-19.5, -6.5, 5.2, -1.38, 6, 3, [1.2, 3.2]],
      [-19.6, -15.6, 19.25, -2.98, 3, 3, [1.5, 4.5]],
      [13, 21.5, 28.4, -0.64, 4, 3, [3, 9]],
    ],
    grass: [
      { x0: -30, x1: 32, z0: 14, z1: 36, share: 0.6 },
      { x0: -20, x1: 8, z0: 20, z1: 29, share: 0.2, tall: 1.5 },
      { x0: -40, x1: 45, z0: 14, z1: 40, share: 0.2 },
    ],
  },
  // (the hedge maze, its gates and planting, and the clipped cubes are the
  // site's own, details.js; painted here in the leaf tones)
  puzzle: {
    own: 2,
    trees: [
      { x: -22, z: 7, trunk: 3.4, r: 4.6, seed: 71 },
      { x: 44, z: 6, trunk: 3.2, r: 4.2, seed: 72 },
      { x: -30, z: 14, trunk: 3, r: 4.8, seed: 73 },
      { x: 40, z: 15, trunk: 3.2, r: 4.6, seed: 74 },
      { x: -32, z: -6, trunk: 5, r: 6, seed: 75 },
      { x: 44, z: -14, trunk: 5, r: 5.8, seed: 76 },
      { x: 2, z: -34, trunk: 8, r: 7, seed: 77 },
      { x: 26, z: -30, trunk: 7, r: 6.5, seed: 78 },
      { x: -24, z: -30, trunk: 7, r: 6.5, seed: 79 },
      { x: 16, z: 1.5, trunk: 0, r: 2, squash: 0.62, cards: 24, seed: 80 },
      { x: 38.5, z: -3.5, trunk: 0, r: 2.2, squash: 0.62, cards: 24, seed: 81 },
      { x: 30, z: 16, trunk: 0, r: 2.6, squash: 0.62, cards: 26, seed: 82 },
      { x: -18, z: 16, trunk: 0, r: 2.6, squash: 0.62, cards: 26, seed: 83 },
    ],
    // (only at the low wing's right end: its maze relief stays clear)
    ivy: [[30.5, 36.5, 11.2, -5.78, 3, 3, [1.5, 4.5]]],
    grass: [
      { x0: -26, x1: 40, z0: 13, z1: 36, share: 0.6 },
      { x0: 6, x1: 30, z0: 19, z1: 28, share: 0.2, tall: 1.5 },
      { x0: -40, x1: 48, z0: 13, z1: 40, share: 0.2 },
    ],
  },
  // (the balloons at the ticket booth, the bunting and the flower bed round
  // the wheel's base are the site's own, details.js)
  games: {
    own: 2,
    trees: [
      // (the site's two, at about its size: bigger, they hid the wheel's foot and the balloons)
      { x: -44, z: 6, trunk: 2.8, r: 3.2, seed: 91 },
      { x: 32, z: 8, trunk: 2.8, r: 3.2, seed: 92 },
      { x: 38, z: -10, trunk: 4.5, r: 5.6, seed: 93 },
      { x: -54, z: -12, trunk: 5, r: 6, seed: 94 },
      { x: 4, z: -42, trunk: 8, r: 7, seed: 95 },
      { x: -20, z: -38, trunk: 7, r: 6.5, seed: 96 },
      { x: 42, z: -30, trunk: 7, r: 6.5, seed: 97 },
      { x: 26, z: 20, trunk: 3, r: 4, seed: 98 },
      { x: 17, z: 4, trunk: 0, r: 2.2, squash: 0.62, cards: 24, seed: 99 },
      { x: 6, z: 9, trunk: 0, r: 2, squash: 0.62, cards: 24, seed: 100 },
      { x: 27, z: 1, trunk: 0, r: 2.4, squash: 0.62, cards: 26, seed: 101 },
      { x: -30, z: 16, trunk: 0, r: 2.8, squash: 0.62, cards: 26, seed: 102 },
    ],
    // (the drum is round: no ivy hangs well from it)
    ivy: [],
    grass: [
      { x0: -40, x1: 30, z0: 13, z1: 36, share: 0.6 },
      { x0: -24, x1: 2, z0: 19, z1: 28, share: 0.2, tall: 1.5 },
      { x0: -50, x1: 44, z0: 13, z1: 40, share: 0.2 },
    ],
  },
  // (out on the pier: the island's cushions, the planters and the lifebuoy
  // are the site's own, details.js; no trees, as on the site)
  about: { own: 0, trees: [], ivy: [], grass: [] },
};
const LAB_IDS = Object.keys(SPECS);

/* ------------------------------- renderer ---------------------------------- */

const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;

const QUALITY = {
  high: { pr: 2, samples: 4, shadow: 2048, grass: 1, leaves: 1 },
  // (mid: the screen's own resolution, as high: drawn coarser and stretched,
  // edges and lines looked jagged; 2x antialiasing instead of 4x)
  mid: { pr: 2, samples: 2, shadow: 1024, grass: 0.55, leaves: 0.8 },
  low: { pr: 1, samples: 0, shadow: 1024, grass: 0.3, leaves: 0.6 },
};
const phone = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 600;
// (a computer starts at high, a phone at mid)
let quality = params.get('q') in QUALITY ? params.get('q') : phone ? 'mid' : 'high';
// (for measuring: ?pr= ?samples= ?shadow= ?grass= ?leaves= override the quality's own)
for (const k of ['pr', 'samples', 'shadow', 'grass', 'leaves']) if (params.has(k)) for (const q of Object.values(QUALITY)) q[k] = +params.get(k);
if (params.get('ink') === '0') queueMicrotask(() => (post.ink = false));

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.3, 2000);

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

const mats = buildingMaterials();
const scheme = paletteById('grapefruit');
setTextColors({ accent: scheme.accent, ink: scheme.ink, light: scheme.light, cream: scheme.cream });

/* ------------------------------ the plaza ---------------------------------- */

scene.add(createGround());
const sky = createSky();
scene.add(sky);
const clouds = createClouds();
scene.add(clouds.mesh);
// (the site's distant city blocks, where they stand on the site)
scene.add(createSkyline(PAGES));
// (a few parts keep the site's own materials, e.g. the bin's labels: they are
// lit by these; everything else is shaded by paint.js)
scene.add(new THREE.HemisphereLight(0xffffff, 0xd8c8c0, 1.6));

/* ------------------------------ the sites ---------------------------------- */

// As World.buildSites: page i's building on the plaza's rim, facing its middle.
const sites = [];
const ivy = [];
const clear = [];
// (per building: its own trees, its other trees and shrubs, its grass; each
// skipped when out of sight)
const plantings = [];
const maskScene = new THREE.Scene();
const LETTER_MASK = new THREE.ShaderMaterial({
  uniforms: { map: { value: null } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: 'uniform sampler2D map; varying vec2 vUv; void main() { if (texture2D(map, vUv).a < 0.5) discard; gl_FragColor = vec4(0.5, 0.5, 1.0, 0.5); }',
  side: THREE.DoubleSide,
});
const tmpV = new THREE.Vector3();
const tmpW = new THREE.Vector3();
let lampSite = null;
let post = null; // (set below; the sites' screen boxes read its size)
let beamOn = params.get('beam') !== '0';

function viewFor(group, v) {
  const pos = new THREE.Vector3(...v.pos).applyMatrix4(group.matrixWorld);
  const target = new THREE.Vector3(...v.target).applyMatrix4(group.matrixWorld);
  const quat = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(pos, target, UP));
  quat.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), v.roll || 0));
  return { pos, quat, fov: v.fov };
}

const detailR = rng(20261118); // (World.buildDetails: one sequence over the pages, in order)
for (const id of LAB_IDS) {
  const i = PAGES.findIndex((p) => p.id === id);
  const page = PAGES[i];
  const sc = page.scene;
  const spec = SPECS[id];
  const a = -(i / PAGES.length) * Math.PI * 2;
  const group = new THREE.Group();
  group.position.set(Math.sin(a) * PLAZA_RADIUS, 0, Math.cos(a) * PLAZA_RADIUS);
  group.rotation.y = a + Math.PI;
  group.updateMatrixWorld();
  scene.add(group);
  const m = group.matrixWorld;
  const toWorld = (x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(m);

  const building = BUILDERS[page.building](mats);
  // The builder's own low-poly trees (the debate towers' sky gardens) give
  // way to painted ones in the same places.
  const lowPoly = new Set();
  building.traverse((o) => {
    if (o.isMesh && o.material === mats.leaf) lowPoly.add(o.parent);
  });
  const ownTrees = [];
  const extraTrees = [];
  for (const g of lowPoly) {
    const p = toWorld(g.position.x, g.position.y, g.position.z);
    extraTrees.push({ x: p.x, y: p.y, z: p.z, trunk: 3 * g.scale.x, r: 3.6 * g.scale.x, seed: 60 + i * 10 + extraTrees.length, cards: 30 });
    g.parent.remove(g);
  }
  building.traverse((o) => {
    if (o.isMesh) o.castShadow = o.receiveShadow = true;
  });
  group.add(building);
  // The site's own planting round each building (details.js: flower boxes,
  // planters, beds, the 问答 maze, the 消遣 balloons and bunting, the roof
  // round the helipad...), painted in the leaf tones, as on the site.
  const details = buildDetails({ page }, { R: detailR, mats });
  if (details) {
    details.traverse((o) => {
      if (o.isMesh) o.receiveShadow = true;
    });
    group.add(details);
  }

  // painted trees, ivy, grass: in the plaza's frame
  spec.trees.forEach((t, k) => {
    const p = toWorld(t.x, 0, t.z);
    (k < spec.own ? ownTrees : extraTrees).push({ ...t, x: p.x, z: p.z });
  });
  {
    let s = 3 + i * 101;
    const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (const [x0, x1, y, z, groups, per, len] of spec.ivy) {
      for (let g = 0; g < groups; g++) {
        const cx = x0 + r() * (x1 - x0);
        for (let n = 0; n < per; n++) {
          const p = toWorld(cx - 0.9 + r() * 1.8, y, z);
          ivy.push({ x: p.x, y, z: p.z, w: 1.0 + r() * 0.6, len: len[0] + r() * (len[1] - len[0]), heading: group.rotation.y });
        }
      }
    }
  }
  const view = viewFor(group, sc.view);
  clear.push([view.pos.x, view.pos.z, 3.2]);
  plantings.push({ ownTrees, extraTrees, grass: spec.grass.map((area) => ({ ...area, m })) });

  const site = { id, i, page, sc, group, view, building, activity: 0, texts: [], cluster: null, plane: null, glowAt: null, glowR: 1.6, box: () => null, update: () => {}, setReveal: () => {} };

  if (sc.lamp) {
    // the home page's street lamp (its pole and head) and its beam: inside
    // its cone the other time of day
    const h = sc.lamp.h;
    const lamp = new THREE.Group();
    for (const [g, mat, y] of [
      [new THREE.CylinderGeometry(0.1, 0.16, h + 0.3, 14), mats.lamp, (h + 0.3) / 2],
      [new THREE.CylinderGeometry(1.55, 1.35, 0.36, 48), mats.lamp, h + 0.12],
      [new THREE.CylinderGeometry(0.45, 0.65, 0.2, 24), mats.lamp, h + 0.4],
      [new THREE.CylinderGeometry(1.32, 1.32, 0.08, 48), mats.bulb, h - 0.1],
      [new THREE.CylinderGeometry(0.5, 0.62, 0.4, 16), mats.lamp, 0.2],
    ]) {
      const mesh = new THREE.Mesh(g, mat);
      mesh.position.y = y;
      mesh.castShadow = mesh.receiveShadow = true;
      lamp.add(mesh);
    }
    lamp.position.set(sc.lamp.p[0], 0, sc.lamp.p[1]);
    group.add(lamp);
    lampSite = site;
    const top = h - 0.14;
    const r0 = 1.25;
    const r1 = h * 0.42;
    const at = toWorld(sc.lamp.p[0], 0, sc.lamp.p[1]);
    U.uLampTop.value.set(at.x, top, at.z, r0);
    U.uLampR.value = r1;
    site.glowAt = new THREE.Vector3(at.x, top, at.z);
    const cone = new THREE.CylinderGeometry(r0, r1, top, 72, 1, true);
    cone.translate(at.x, top / 2, at.z);
    const mask = new THREE.Mesh(cone, new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, depthTest: false, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending }));
    maskScene.add(mask);
    site.setReveal = (v) => {
      mask.material.color.setScalar(v);
      mask.visible = v > 0.002;
    };
    // The cone's box on screen (render pixels), the whole frame when the
    // camera stands inside or behind it; null when it is off screen.
    site.box = (out) => {
      const w = post.size.x;
      const hh = post.size.y;
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      for (let k = 0; k < 24; k++) {
        const ang = (k / 24) * Math.PI * 2;
        for (const [y, r] of [
          [top, r0],
          [0, r1],
        ]) {
          tmpV.set(at.x + Math.cos(ang) * r, y, at.z + Math.sin(ang) * r);
          if (tmpW.copy(tmpV).applyMatrix4(camera.matrixWorldInverse).z > -camera.near * 2) return out.set(0, 0, w, hh);
          tmpV.project(camera);
          x0 = Math.min(x0, tmpV.x);
          x1 = Math.max(x1, tmpV.x);
          y0 = Math.min(y0, tmpV.y);
          y1 = Math.max(y1, tmpV.y);
        }
      }
      const px0 = Math.max(0, Math.floor(((x0 + 1) / 2) * w) - 4);
      const py0 = Math.max(0, Math.floor(((y0 + 1) / 2) * hh) - 4);
      const px1 = Math.min(w, Math.ceil(((x1 + 1) / 2) * w) + 4);
      const py1 = Math.min(hh, Math.ceil(((y1 + 1) / 2) * hh) + 4);
      if (px1 <= px0 || py1 <= py0) return null;
      return out.set(px0, py0, px1 - px0, py1 - py0);
    };
  } else if (sc.device?.type === 'split') {
    // As the site's SplitDevice: a line through the gap, rocking slowly like a
    // balance and pushed to and fro between the towers; the `side` of it
    // shows the other time.
    const cfg = { sway: 0.06, period: 13, push: 3.6, pushPeriod: 19, side: sc.device.side ?? 1 };
    const S = {
      uOrigin: { value: new THREE.Vector2() },
      uDir: { value: new THREE.Vector2(0, 1) },
      uSide: { value: cfg.side },
      uRes: { value: new THREE.Vector2(1, 1) },
      uReveal: { value: 0 },
    };
    const mask = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        uniforms: S,
        vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: /* glsl */ `
          uniform vec2 uOrigin;
          uniform vec2 uDir;
          uniform float uSide;
          uniform vec2 uRes;
          uniform float uReveal;
          void main() {
            vec2 uv = gl_FragCoord.xy / uRes;
            vec2 p = vec2((uv.x * 2.0 - 1.0) * uRes.x / uRes.y, uv.y * 2.0 - 1.0) - uOrigin;
            float d = (p.x * uDir.y - p.y * uDir.x) * uSide; // > 0: the revealed side
            gl_FragColor = vec4(vec3(clamp(d * uRes.y * 0.5 + 0.5, 0.0, 1.0) * uReveal), 1.0);
          }`,
        depthTest: false,
        depthWrite: false,
        transparent: true,
        blending: THREE.AdditiveBlending,
      }),
    );
    mask.frustumCulled = false;
    maskScene.add(mask);
    const P = new THREE.Vector3(...sc.device.p);
    const origin = new THREE.Vector3();
    site.glowAt = origin;
    site.glowR = 1.4;
    let on = false;
    site.setReveal = (v) => {
      S.uReveal.value = on ? v : 0;
      mask.visible = on && v > 0.002;
    };
    site.update = (t) => {
      const pw = (Math.PI * 2) / cfg.pushPeriod;
      const shift = cfg.push * (Math.sin(t * pw) * 0.8 + Math.sin(t * pw * 2.7 + 0.5) * 0.2);
      origin.copy(P);
      origin.x += shift;
      origin.applyMatrix4(group.matrixWorld);
      on = tmpW.copy(origin).applyMatrix4(camera.matrixWorldInverse).z < -camera.near;
      const o = tmpV.copy(origin).project(camera);
      const w = (Math.PI * 2) / cfg.period;
      const tilt = cfg.sway * (Math.sin(t * w) * 0.85 + Math.sin(t * w * 2.3 + 1.1) * 0.15);
      S.uOrigin.value.set(o.x * camera.aspect, o.y);
      S.uDir.value.set(-Math.sin(tilt), Math.cos(tilt));
      S.uRes.value.copy(post.size);
      // the line itself (post.js), as strong as the reveal
      const g = post.mat.uniforms;
      if (on && site.activity > 0.002 && beamOn) {
        g.uSplitOn.value = site.activity;
        g.uSplitO.value.copy(S.uOrigin.value);
        g.uSplitD.value.copy(S.uDir.value);
      }
    };
    // The revealed side's box on screen (as SplitDevice.screenBox).
    site.box = (out) => {
      if (!on) return null;
      const size = post.size;
      const asp = camera.aspect;
      const o = S.uOrigin.value;
      const d = S.uDir.value;
      if (Math.abs(d.y) < 0.2) return out.set(0, 0, size.x, size.y);
      const xs = [-1, 1].map((y) => ((o.x + (d.x * (y - o.y)) / d.y) / asp) * 0.5 + 0.5);
      const right = d.y * S.uSide.value > 0;
      const x0 = right ? Math.max(0, Math.floor(Math.min(...xs) * size.x) - 3) : 0;
      const x1 = right ? size.x : Math.min(size.x, Math.ceil(Math.max(...xs) * size.x) + 3);
      return out.set(x0, 0, Math.max(1, x1 - x0), size.y);
    };
  }

  if (sc.device?.type === 'slide') {
    // The site's own SlideDevice: four tiles sliding like a 15-puzzle on a
    // grid before the cube, each showing the other time. Its masks drawn into
    // the reveal mask here (no punch: the other time is drawn in the tiles'
    // box on screen, as for the lamp).
    const device = new SlideDevice(mats.orange, sc.device);
    device.group.remove(device.punch);
    device.mask.traverse((o) => o.layers.set(0));
    const holder = new THREE.Group();
    holder.matrixAutoUpdate = false;
    holder.matrix.copy(group.matrixWorld);
    holder.add(device.group);
    maskScene.add(holder);
    let dt0 = 0;
    site.update = (t) => {
      const dt = Math.max(0, Math.min(0.1, t - dt0));
      dt0 = t;
      device.update(t, dt, U.uNight.value, site.activity);
      holder.updateMatrixWorld(true);
    };
    site.setReveal = (v) => device.setReveal(v);
    // The tiles' box on screen: their corners projected (the whole frame if one is behind the camera).
    const half = sc.device.cell / 2;
    const corner = new THREE.Vector3();
    site.box = (out) => {
      const w = post.size.x;
      const hh = post.size.y;
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      for (const tile of device.tiles) {
        for (const [dx, dy] of [
          [-half, -half],
          [half, -half],
          [-half, half],
          [half, half],
        ]) {
          corner.set(dx, dy, 0).applyMatrix4(tile.mask.matrixWorld);
          if (tmpW.copy(corner).applyMatrix4(camera.matrixWorldInverse).z > -camera.near * 2) return out.set(0, 0, w, hh);
          corner.project(camera);
          x0 = Math.min(x0, corner.x);
          x1 = Math.max(x1, corner.x);
          y0 = Math.min(y0, corner.y);
          y1 = Math.max(y1, corner.y);
        }
      }
      const px0 = Math.max(0, Math.floor(((x0 + 1) / 2) * w) - 4);
      const py0 = Math.max(0, Math.floor(((y0 + 1) / 2) * hh) - 4);
      const px1 = Math.min(w, Math.ceil(((x1 + 1) / 2) * w) + 4);
      const py1 = Math.min(hh, Math.ceil(((y1 + 1) / 2) * hh) + 4);
      if (px1 <= px0 || py1 <= py0) return null;
      return out.set(px0, py0, px1 - px0, py1 - py0);
    };
  }

  if (sc.sea) group.add(createSea());
  if (sc.ribbon) {
    // (the site's little streamer by the lighthouse, in the accent)
    const rib = new Ribbon(mats.ribbon, sc.ribbon);
    rib.mesh.position.set(...sc.ribbon.p);
    rib.mesh.rotation.set(...sc.ribbon.r);
    group.add(rib.mesh);
    site.ribbon = rib;
  }
  if (sc.device?.type === 'beacon') {
    // The site's own BeaconDevice: the lighthouse's beam, a wedge on the
    // screen turning like a clock hand; inside it the other time. Its mask
    // drawn into the reveal mask here; its halo over the picture.
    const device = new BeaconDevice(sc.device);
    device.group.remove(device.punch);
    device.group.remove(device.halo);
    device.mask.traverse((o) => o.layers.set(0));
    scene.add(device.halo);
    const holder = new THREE.Group();
    holder.matrixAutoUpdate = false;
    holder.matrix.copy(group.matrixWorld);
    holder.add(device.group);
    maskScene.add(holder);
    let dt0 = 0;
    site.glowAt = new THREE.Vector3(...sc.device.p).applyMatrix4(group.matrixWorld);
    site.glowR = 2.2;
    site.update = (t) => {
      const dt = Math.max(0, Math.min(0.1, t - dt0));
      dt0 = t;
      holder.updateMatrixWorld(true);
      device.update(t, dt, U.uNight.value, site.activity, camera);
      device.applyTime(U.uNight.value, beamOn ? site.activity : 0);
    };
    site.setReveal = (v) => device.setReveal(v * device.fade);
    site.box = (out) => (device.fade > 0.002 ? device.screenBox(post.size, out) : null);
  }
  if (sc.device?.type === 'ribbons') {
    // The site's own RibbonDevice: two wide ribbons of the other time waving
    // through the park. Its masks drawn into the reveal mask here (no punch:
    // the other time is drawn in the ribbons' box on screen).
    const device = new RibbonDevice(sc.device);
    device.group.remove(device.punch);
    device.mask.traverse((o) => o.layers.set(0));
    const holder = new THREE.Group();
    holder.matrixAutoUpdate = false;
    holder.matrix.copy(group.matrixWorld);
    holder.add(device.group);
    maskScene.add(holder);
    let dt0 = 0;
    site.update = (t) => {
      const dt = Math.max(0, Math.min(0.1, t - dt0));
      dt0 = t;
      device.update(t, dt, U.uNight.value, site.activity);
      holder.updateMatrixWorld(true);
    };
    site.setReveal = (v) => device.setReveal(v);
    // The ribbons' box on screen: the corners of their bounds (the whole frame if one is behind the camera).
    const corner = new THREE.Vector3();
    const bound = new THREE.Box3();
    site.box = (out) => {
      const w = post.size.x;
      const hh = post.size.y;
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      for (const r of device.ribbons) {
        bound.copy(r.band.geometry.boundingBox);
        const mw = device.mask.children[device.ribbons.indexOf(r)].matrixWorld;
        for (let k = 0; k < 8; k++) {
          corner.set(k & 1 ? bound.max.x : bound.min.x, k & 2 ? bound.max.y : bound.min.y, k & 4 ? bound.max.z : bound.min.z).applyMatrix4(mw);
          if (tmpW.copy(corner).applyMatrix4(camera.matrixWorldInverse).z > -camera.near * 2) return out.set(0, 0, w, hh);
          corner.project(camera);
          x0 = Math.min(x0, corner.x);
          x1 = Math.max(x1, corner.x);
          y0 = Math.min(y0, corner.y);
          y1 = Math.max(y1, corner.y);
        }
      }
      const px0 = Math.max(0, Math.floor(((x0 + 1) / 2) * w) - 4);
      const py0 = Math.max(0, Math.floor(((y0 + 1) / 2) * hh) - 4);
      const px1 = Math.min(w, Math.ceil(((x1 + 1) / 2) * w) + 4);
      const py1 = Math.min(hh, Math.ceil(((y1 + 1) / 2) * hh) + 4);
      if (px1 <= px0 || py1 <= py0) return null;
      return out.set(px0, py0, px1 - px0, py1 - py0);
    };
  }

  // the home page's paper plane (both sides of the paper, as on the site)
  if (sc.plane) {
    site.plane = new PaperPlane(sc.plane);
    site.plane.mesh.material = mats.paper;
    site.plane.mesh.userData.maskMaterial = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide });
    group.add(site.plane.mesh);
  }
  // A close-up's route on the ground (the way through the 问答 hedge maze) and
  // its hidden chest, as World.buildSites; there only at the close-up.
  site.routes = [];
  site.chests = [];
  site.grounds = [];
  for (const card of page.cards) {
    if (card.spot?.route === 'maze') {
      const [x, , z] = card.spot.dive;
      const route = createRoute(mazeRoute([x, z + 0.35]));
      group.add(route.group);
      site.routes.push({ spot: card.spot, route, t: 0, speed: 0 });
    }
    if (card.spot?.chest === 'maze') {
      const chest = createChest(mats);
      // (its wood and iron painted like the rest; the gold and gems keep their glow)
      chest.group.traverse((o) => {
        const m = o.material;
        if (o.isMesh && m?.isMeshStandardMaterial && m.emissive.getHex() === 0) o.material = solidMaterial(m.color.getHex());
      });
      const at = mazeChest();
      chest.group.position.set(at.x, 0.035, at.z);
      chest.group.rotation.y = at.rotY;
      chest.group.visible = false;
      group.add(chest.group);
      site.chests.push({ spot: card.spot, chest });
    }
  }
  sites.push(site);
}

// The far hills all round, but where the sea is (open to the horizon, as on the site).
{
  const seaSite = sites.find((s) => s.sc.sea);
  const toSea = seaSite ? seaSite.group.matrixWorld.clone().invert() : null;
  const v = new THREE.Vector3();
  scene.add(createHorizon((x, z) => !!toSea && inSea(v.set(x, 0, z).applyMatrix4(toSea).x, v.z)));
}

const ownFoliage = [];
const extraFoliage = [];
const grasses = [];
plantings.forEach((p, k) => {
  if (p.ownTrees.length) ownFoliage.push(createFoliage(p.ownTrees, leafTex, mats.trunk));
  if (p.extraTrees.length) extraFoliage.push(createFoliage(p.extraTrees, leafTex, mats.trunk));
  if (p.grass.length) grasses.push(createGrass({ count: 10000, areas: p.grass, paveR: 43.5, clear, seed: 7 + k }));
});
for (const f of [...ownFoliage, ...extraFoliage]) scene.add(f.group);
for (const g of grasses) scene.add(g.mesh);
// (shuffled, so the middle manner keeps an even half of the strands)
{
  let s = 11;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let k = ivy.length - 1; k > 0; k--) {
    const j = Math.floor(r() * (k + 1));
    [ivy[k], ivy[j]] = [ivy[j], ivy[k]];
  }
}
const ivyMesh = createIvy(ivy, ivyTex);
scene.add(ivyMesh);
const drift = createDrift(80);
scene.add(drift);


/* ------------------------------ the lettering ------------------------------ */

const lettered = (async () => {
  const all = sites.flatMap((s) => [
    ...s.sc.texts,
    { t: s.sc.cluster.title, f: 'display' },
    { t: (s.sc.cluster.cn || '') + (s.sc.cluster.of || ''), f: 'cn' },
    { t: s.sc.cluster.of || '', f: 'display' },
    { t: s.sc.cluster.caps || '', f: 'caps' },
    { t: (s.sc.cluster.script || '') + (s.sc.cluster.decor || ''), f: 'script' },
    ...s.page.cards.flatMap((c) => c.spot?.ground?.items || []),
  ]);
  await loadFonts(all);
  const aniso = renderer.capabilities.getMaxAnisotropy();
  for (const s of sites) {
    s.cluster = buildCluster(s.sc.cluster, aniso);
    s.group.add(s.cluster.group);
    s.texts.push(...s.cluster.blocks);
    for (const spec of s.sc.texts) {
      const b = new TextBlock(spec, aniso);
      s.group.add(b.mesh);
      s.texts.push(b);
    }
    // In the ink's normal pass the letters say "no ink here", so building
    // edges behind them don't draw over them.
    for (const b of s.texts) {
      const mm = LETTER_MASK.clone();
      mm.uniforms.map.value = b.material.uniforms.map.value;
      mm.depthTest = b.material.depthTest;
      b.mesh.userData.maskMaterial = mm;
    }
  }
  // Lettering laid flat on the ground round a card's close-up (spot.ground),
  // shown only while the camera is there, as on the site.
  for (const s of sites) {
    for (const card of s.page.cards) {
      const gr = card.spot?.ground;
      if (!gr) continue;
      const holder = new THREE.Group();
      const blocks = gr.items.map((it) => {
        const b = new TextBlock({ ...it, p: [it.at[0], 0, -it.at[1]], r: [-Math.PI / 2, 0, it.turn || 0] }, aniso);
        if (it.under) b.mesh.renderOrder = 5;
        const mm = LETTER_MASK.clone();
        mm.uniforms.map.value = b.material.uniforms.map.value;
        b.mesh.userData.maskMaterial = mm;
        holder.add(b.mesh);
        return b;
      });
      s.group.add(holder);
      s.grounds.push({ spot: card.spot, ground: gr, group: holder, blocks, shown: 0 });
    }
  }
  fitClusters();
  post.collect(scene);
  window.__lettered = true;
})();

// As World.fitClusters: a title moves toward its portrait place, and
// shrinks, as the screen gets narrower.
function fitClusters() {
  const t = 1 - THREE.MathUtils.smoothstep(camera.aspect, 0.62, 1.1);
  for (const s of sites) {
    if (!s.cluster) continue;
    const c = s.sc.cluster;
    s.cluster.group.position.fromArray(c.p);
    s.cluster.group.scale.setScalar(1);
    if (!c.portrait || t <= 0) continue;
    s.cluster.group.position.lerp(new THREE.Vector3(...c.portrait.p), t);
    s.cluster.group.scale.setScalar(THREE.MathUtils.lerp(1, c.portrait.scale ?? 1, t));
  }
}

/* ------------------------------- camera ----------------------------------- */

// As World: the flight between views, the hand-held drift that follows the pointer.
const basePos = new THREE.Vector3();
const baseQuat = new THREE.Quaternion();
let baseFov = 58;
let flight = null;
let active = 0;
const pointer = new THREE.Vector2();
const parallax = new THREE.Vector2();
const qDrift = new THREE.Quaternion();
const eDrift = new THREE.Euler();
addEventListener('pointermove', (e) => pointer.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1));
let controls = null;
if (params.has('free')) {
  controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
}

function jumpTo(k) {
  const v = sites[k].view;
  active = k;
  basePos.copy(v.pos);
  baseQuat.copy(v.quat);
  baseFov = v.fov;
  flight = null;
  sites.forEach((s, i) => (s.activity = i === k ? 1 : 0));
}
function fly(from, to, mid, duration) {
  if (flight) flight.resolve();
  return new Promise((resolve) => {
    flight = { from, to, mid, t: 0, duration, resolve };
  });
}
function flyTo(k, duration = 2.8) {
  closeUp = null; // (back from a close-up, if the camera was at one)
  const to = sites[k].view;
  const from = { pos: basePos.clone(), quat: baseQuat.clone(), fov: baseFov };
  const mid = from.pos.clone().add(to.pos).multiplyScalar(0.5);
  const dist = from.pos.distanceTo(to.pos);
  mid.lerp(new THREE.Vector3(0, mid.y, 0), 0.25);
  mid.y += 5 + dist * 0.12;
  active = k;
  return fly(from, to, mid, duration * (0.75 + Math.min(dist, 110) / 440));
}
// (the first arrival: from high over the plaza, down to the page)
function intro(k) {
  const v = sites[k].view;
  basePos.copy(v.pos).lerp(new THREE.Vector3(0, v.pos.y, 0), 0.55);
  basePos.y += 34;
  baseQuat.setFromRotationMatrix(new THREE.Matrix4().lookAt(basePos, sites[k].group.position.clone().setY(10), UP));
  baseFov = v.fov + 8;
  sites.forEach((s) => (s.activity = 0));
  return flyTo(k, 3.6);
}
const progress = () => (flight ? flight.t : 1);

let closeUp = null; // { spot, k (site), tall, cabin, ride, last }
function closeUpFor(k, spot) {
  const tall = camera.aspect < 0.9 && !!spot.portrait;
  const prev = closeUp?.spot === spot ? closeUp : null;
  const wheel = sites[k].building.userData.wheel;
  const cabin = spot.ride ? (prev?.cabin ?? wheel.nearest(spot.ride.start, time)) : -1;
  return (closeUp = { spot, k, tall, cabin, ride: !!spot.ride, last: null });
}
function rideOrigin(c, out) {
  return c.ride ? sites[c.k].building.userData.wheel.cabinAt(c.cabin, time, out) : null;
}
// (a view in a site's frame, from an origin in it: a ride's cabin)
function viewAt(group, v, origin) {
  const pos = new THREE.Vector3(...v.pos);
  const target = new THREE.Vector3(...v.target);
  if (origin) {
    pos.add(origin);
    target.add(origin);
  }
  group.localToWorld(pos);
  group.localToWorld(target);
  const quat = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(pos, target, UP));
  quat.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), v.roll || 0));
  return { pos, quat, fov: v.fov };
}
function spotView(c) {
  return viewAt(sites[c.k].group, c.tall ? c.spot.portrait : c.spot.view, rideOrigin(c, new THREE.Vector3()));
}
function diveTarget(c) {
  const v = new THREE.Vector3(...c.spot.dive);
  if (c.ride) v.add(rideOrigin(c, new THREE.Vector3()));
  return sites[c.k].group.localToWorld(v);
}
// At a ride's close-up the camera moves with its cabin (World.followRide).
const rideNow = new THREE.Vector3();
const rideStep = new THREE.Vector3();
function followRide() {
  const c = closeUp;
  if (!c?.ride) return;
  const now = sites[c.k].group.localToWorld(rideOrigin(c, rideNow));
  const d = c.last ? rideStep.copy(now).sub(c.last) : rideStep.set(0, 0, 0);
  c.last = (c.last || new THREE.Vector3()).copy(now);
  const f = flight;
  if (!f) basePos.add(d);
  else if (f.carry) {
    f.from.pos.addScaledVector(d, f.carry[0]);
    f.mid.addScaledVector(d, f.carry[1]);
    f.to.pos.addScaledVector(d, f.carry[2]);
  }
}
function flyToSpot(k, spot, duration = 3.4) {
  const c = closeUpFor(k, spot);
  const to = spotView(c);
  const from = { pos: basePos.clone(), quat: baseQuat.clone(), fov: baseFov };
  const mid = from.pos.clone().lerp(to.pos, 0.3);
  mid.y = to.pos.y + 4;
  const fl = fly(from, to, mid, duration);
  flight.carry = [0, 0.5, 1];
  return fl;
}
function dive(duration = 1.5) {
  const c = closeUp;
  const from = { pos: basePos.clone(), quat: baseQuat.clone(), fov: baseFov };
  const target = diveTarget(c);
  const g = sites[c.k].group;
  const pos = c.spot.diveAt ? g.localToWorld(new THREE.Vector3(...c.spot.diveAt)) : from.pos.clone().sub(target).setLength(2.6).add(target);
  const quat = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(pos, target, UP));
  const to = { pos, quat, fov: baseFov - 6 };
  const mid = c.spot.diveVia ? g.localToWorld(new THREE.Vector3(...c.spot.diveVia)) : from.pos.clone().lerp(pos, 0.5);
  const fl = fly(from, to, mid, duration);
  flight.carry = [1, 1, 1];
  return fl;
}
function adaptFov(fov) {
  const ref = 1.25;
  if (camera.aspect >= ref) return fov;
  const half = Math.atan((Math.tan(THREE.MathUtils.degToRad(fov) / 2) * ref) / camera.aspect);
  return Math.min(THREE.MathUtils.radToDeg(half * 2), 92);
}
function updateCamera(dt, t) {
  followRide();
  if (controls) {
    controls.update();
    if (camera.position.y < 0.6) camera.position.y = 0.6;
    return;
  }
  const f = flight;
  if (f) {
    f.t = Math.min(1, f.t + dt / f.duration);
    const e = easeInOut(f.t);
    const p0 = f.from.pos;
    const p1 = f.to.pos;
    const k = 1 - e;
    basePos.set(
      k * k * p0.x + 2 * k * e * f.mid.x + e * e * p1.x,
      k * k * p0.y + 2 * k * e * f.mid.y + e * e * p1.y,
      k * k * p0.z + 2 * k * e * f.mid.z + e * e * p1.z,
    );
    baseQuat.slerpQuaternions(f.from.quat, f.to.quat, e);
    baseFov = THREE.MathUtils.lerp(f.from.fov, f.to.fov, e) + Math.sin(e * Math.PI) * 6;
    if (f.t >= 1) {
      flight = null;
      f.resolve();
    }
  }
  parallax.x = damp(parallax.x, pointer.x, 2.5, dt);
  parallax.y = damp(parallax.y, pointer.y, 2.5, dt);
  const sway = Math.sin(t * 0.25) * 0.004;
  qDrift.setFromEuler(eDrift.set(parallax.y * 0.022 + sway, -parallax.x * 0.035, 0, 'YXZ'));
  camera.position.copy(basePos);
  camera.position.y += Math.sin(t * 0.4) * 0.05;
  camera.quaternion.copy(baseQuat).multiply(qDrift);
  const fov = adaptFov(baseFov);
  if (fov !== camera.fov) {
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }
}

/* --------------------------------- the sun --------------------------------- */

// As World.updateSun: the sun swings with the camera's heading (behind it and
// to one side), so every facade is lit; while the camera travels, shadows
// sweep across the plaza like passing hours. Its height: the look's (paint.js).
const sun = new THREE.DirectionalLight(0xffffff, 1.4);
sun.castShadow = true;
sun.shadow.camera.left = -66;
sun.shadow.camera.right = 66;
sun.shadow.camera.top = 60;
sun.shadow.camera.bottom = -44;
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 360;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.05;
sun.shadow.radius = 2.5;
scene.add(sun, sun.target);
const sunDir = new THREE.Vector3();
const lastSun = new THREE.Vector3();
let sunMoved = true;
function updateSun() {
  const fwd = tmpV.set(0, 0, -1).applyQuaternion(controls ? camera.quaternion : baseQuat);
  const yaw = Math.atan2(fwd.x, fwd.z) + Math.PI + 0.85;
  const elev = U.uElev.value;
  sunDir.set(Math.sin(yaw) * Math.cos(elev), Math.sin(elev), Math.cos(yaw) * Math.cos(elev));
  fwd.y = 0;
  fwd.normalize();
  const focus = tmpW.copy(controls ? camera.position : basePos).addScaledVector(fwd, 28).setY(0);
  sun.position.copy(sunDir).multiplyScalar(180).add(focus);
  sun.target.position.copy(focus);
  sun.target.updateMatrixWorld();
  sunMoved = lastSun.distanceToSquared(sun.position) > 1e-8;
  lastSun.copy(sun.position);
  U.uSunDir.value.copy(sunDir);
}

/* ------------------------------- passes --------------------------------- */

post = new Post(renderer, { samples: QUALITY[quality].samples });
post.collect(scene);
post.mat.uniforms.uSplitCol.value.set(scheme.accent);
MASK.tMask.value = post.mask.texture;

function applyQuality() {
  const q = QUALITY[quality];
  const pr = Math.min(devicePixelRatio || 1, q.pr);
  renderer.setPixelRatio(pr);
  renderer.setSize(innerWidth, innerHeight, false);
  post.setSize(Math.round(innerWidth * pr), Math.round(innerHeight * pr), q.samples);
  // (the lettering finds the reveal by its pixel on the mask: same size as the render)
  MASK.tMask.value = post.mask.texture;
  MASK.uMaskRes.value.copy(post.size);
  if (sun.shadow.mapSize.x !== q.shadow) {
    sun.shadow.mapSize.set(q.shadow, q.shadow);
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
  }
  for (const f of [...ownFoliage, ...extraFoliage]) f.mesh.geometry.instanceCount = Math.round(f.count * q.leaves);
  document.querySelectorAll('[data-q]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.q === quality));
}
function resize() {
  camera.aspect = innerWidth / innerHeight;
  camera.fov = adaptFov(baseFov);
  camera.updateProjectionMatrix();
  applyQuality();
  fitClusters();
}
addEventListener('resize', resize);

/* ------------------------- time of day, manner, walls ---------------------- */

// As the site: the time of day eases over (World.night: damp at 2.2/s), and
// while it changes a soft haze swells over the bright parts (updatePost).
let look = { from: TONES[tone].day, to: TONES[tone].day, e: 1, name: 'day' };
function setLook(name) {
  look = { from: snapshotLook(look), to: TONES[tone][name], e: 0, name };
  document.querySelectorAll('[data-look]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.look === name));
  showTheme(name);
}
function setTone(t) {
  tone = t;
  setLook(look.name);
  document.querySelectorAll('[data-tone]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.tone === t));
}
function snapshotLook(l) {
  const out = {};
  const a = l.from;
  const b = l.to;
  const t = Math.min(l.e, 1);
  for (const k of Object.keys(b)) {
    const x = a[k];
    const y = b[k];
    if (typeof y === 'number') out[k] = x + (y - x) * t;
    else if (Array.isArray(y)) out[k] = y.map((c, i) => x[i].clone().lerp(c, t));
    else out[k] = x.clone().lerp(y, t);
  }
  return out;
}

// The manner: 0 hand-painted, 0.5 in between (the default), 1 detached (still,
// flat, white and empty: only the site's own trees, no ivy, grass blades or
// drifting leaves, knife-edged shadows, a pale, quiet sky, thin cold lines).
// In between keeps every tree, half the ivy, grass and leaves, half-crisp shadows.
const MOODS = { paint: 0, mid: 0.5, aloof: 1 };
let mood = MOODS[params.get('mood')] ?? 0.5;
U.uAloof.value = mood;
function setMood(m) {
  mood = m;
  document.querySelectorAll('[data-mood]').forEach((b) => b.setAttribute('aria-pressed', +b.dataset.mood === m));
}

// The walls' surface (paint.js uWall): 0 tiles, 1 plain (the default), 2 panels, 3 boards, 4 fair-faced concrete
const WALLS = { tile: 0, plain: 1, panel: 2, board: 3, tie: 4 };
U.uWall.value = WALLS[params.get('wall')] ?? 1;
function setWall(w) {
  U.uWall.value = w;
  document.querySelectorAll('[data-wall]').forEach((b) => b.setAttribute('aria-pressed', +b.dataset.wall === w));
}

/* -------------------------------- frame ---------------------------------- */

const revealBox = new THREE.Vector4();
const beam = {
  maskScene,
  box: null,
  main: () => {
    applyLook(look.from, look.to, look.e);
    U.uSunDir.value.copy(sunDir);
  },
  // by day or at dusk the reveal shows the night; by night, the day (the sun
  // stays where it is: one shadow map serves both)
  other: () => {
    const o = TONES[tone][look.name === 'night' ? 'day' : 'night'];
    applyLook(o, o, 0);
    U.uSunDir.value.copy(sunDir);
    // (as on the site: the night seen through the reveal keeps fewer clouds)
    if (look.name !== 'night') U.uLayer.value *= 0.35;
  },
};

let time = 0;
let frameNo = 0;
function frame(dt) {
  time += dt;
  U.uTime.value = time;
  const t = time;
  // the manner eases over
  const a = U.uAloof;
  if (a.value !== mood) a.value = mood > a.value ? Math.min(mood, a.value + dt / 1.2) : Math.max(mood, a.value - dt / 1.2);
  const busy = 1 - a.value;
  const q = QUALITY[quality];
  for (const f of extraFoliage) f.group.visible = a.value < 0.75;
  for (const g of grasses) {
    g.mesh.geometry.instanceCount = Math.round(g.count * q.grass * busy);
    g.mesh.visible = busy > 0.01;
  }
  ivyMesh.geometry.instanceCount = Math.round(ivy.length * busy);
  drift.geometry.instanceCount = Math.round(drift.userData.count * busy);
  ivyMesh.visible = drift.visible = busy > 0.01;
  U.uWind.value = 1 - 0.7 * a.value;

  // the time of day
  look.e = damp(look.e, 1, 2.2, dt);
  if (1 - look.e < 0.001) look.e = 1;
  applyLook(look.from, look.to, look.e);
  const dark = (look.from.dark ?? 0) + ((look.to.dark ?? 0) - (look.from.dark ?? 0)) * look.e;
  const change = Math.abs((look.to.dark ?? 0) - (look.from.dark ?? 0));
  post.mat.uniforms.uHaze.value = look.e < 1 ? Math.pow(Math.sin(Math.PI * look.e), 1.5) * Math.max(change, 0.35) : 0;

  updateCamera(dt, t);
  camera.updateMatrixWorld();
  updateSun();
  sky.position.copy(camera.position);
  clouds.mesh.visible = U.uPuffs.value > 0.01;
  if (clouds.mesh.visible) clouds.sort(camera);
  // the leaves drift round the camera's place
  const box = drift.material.uniforms;
  tmpV.set(0, 0, -1).applyQuaternion(baseQuat).setY(0).normalize().multiplyScalar(20).add(basePos);
  box.uBox0.value.set(tmpV.x - 35, 0, tmpV.z - 20);
  box.uBox1.value.set(tmpV.x + 35, 24, tmpV.z + 20);

  // each site: its titles and reveal come in once the camera is nearly there (World.update)
  const p = progress();
  post.mat.uniforms.uSplitOn.value = 0;
  let lead = sites[0];
  sites.forEach((s, i) => {
    const on = i === active && p > 0.62 && !closeUp ? 1 : 0;
    s.activity = damp(s.activity, on, on ? 2.6 : 5, dt);
    if (s.activity > lead.activity) lead = s;
    s.plane?.update(t);
    s.ribbon?.update(t + s.i * 3.1);
    if (s.building.userData.animate?.(t, dt, U.uNight.value, i === active)) sunMoved = true;
    s.update(t);
    s.setReveal(beamOn ? s.activity : 0);
    // (a close-up that looks at the building's own lettering keeps it lit: the 问答 door's sign)
    const keep = i === active && closeUp?.spot.keepTexts;
    s.texts.forEach((b, k) => b.update(dark, keep ? 1 : THREE.MathUtils.clamp(s.activity * 1.6 - k * 0.12, 0, 1)));
    // its close-ups' route, chest and ground lettering
    for (const r of s.routes) {
      if (closeUp?.spot !== r.spot) r.speed = r.t = 0;
      else if (r.speed) r.t = Math.min(1, r.t + dt * r.speed);
      const e = r.t < 0.5 ? 2 * r.t * r.t : 1 - (-2 * r.t + 2) ** 2 / 2;
      r.route.setProgress(e);
    }
    for (const c of s.chests) {
      const here = closeUp?.spot === c.spot;
      if (!here && c.chest.group.visible) c.chest.reset();
      c.chest.group.visible = here;
      if (!here) continue;
      const px = post.size.y / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
      if (c.chest.update(dt, t, U.uNight.value, px)) sunMoved = true;
    }
    for (const gr of s.grounds) {
      const here = closeUp?.spot === gr.spot ? 1 : 0;
      gr.shown = damp(gr.shown, here, here ? 1.1 : 3.5, dt);
      const tall = (here ? closeUp.tall : camera.aspect < 0.9) && gr.ground.portrait;
      const v = tall || gr.ground;
      gr.group.position.set(v.p[0], 0.05, v.p[1]);
      gr.group.rotation.y = v.r || 0;
      gr.group.scale.setScalar(v.scale || 1);
      gr.blocks.forEach((b, k) => {
        const it = gr.ground.items[k];
        const hide = tall && it.portrait === false;
        b.update(dark, hide ? 0 : THREE.MathUtils.clamp(gr.shown * 1.8 - k * 0.12, 0, 1) * (it.alpha ?? 1));
      });
    }
  });
  // the leading site's own light glows: the lamp's lens (lit inside its own
  // beam by day, brightest at night), the clash point between the towers
  const g = post.mat.uniforms;
  g.uGlowK.value = 0;
  if (lead.glowAt && lead.activity > 0.002) {
    tmpV.copy(lead.glowAt).applyMatrix4(camera.matrixWorldInverse);
    if (tmpV.z < -1) {
      const dist = -tmpV.z;
      tmpV.copy(lead.glowAt).project(camera);
      g.uGlowPos.value.set(((tmpV.x + 1) / 2) * post.size.x, ((tmpV.y + 1) / 2) * post.size.y);
      g.uGlowR.value = (lead.glowR / dist) * (post.size.y / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)));
      const k = lead === lampSite ? (beamOn ? 0.5 + 0.5 * Math.max(dark, U.uNight.value * 0.6) : U.uNight.value * 0.9) : beamOn ? 0.25 + 0.7 * dark : 0;
      g.uGlowK.value = k * lead.activity;
    }
  }
  // the shadows: redrawn when the sun moves, otherwise every other frame (the trees sway)
  renderer.shadowMap.needsUpdate = sunMoved || frameNo++ % 2 === 0;
  beam.box = beamOn && lead.activity > 0.002 ? lead.box(revealBox) : null;
  post.render(scene, camera, beam);
  // the poems' letters, drawn over the frame through the same reveal, so
  // they change colour inside it like the titles (poemink.js, as on the site)
  poemInk?.render(renderer, dark);
}

/* ------------------------- the site's overlay --------------------------- */

const nav = document.getElementById('nav');
const stage = document.getElementById('stage');
const bottom = document.getElementById('bottom');
{
  const style = document.createElement('style');
  style.textContent = paletteCss(scheme);
  document.head.appendChild(style);
}
renderNav(PAGES, nav);
renderPages(PAGES, stage);
const pageEls = [...stage.querySelectorAll('.page')];
const poemInk = new PoemInk(pageEls);
poemInk.setInk(scheme.ink);
// (the pages made in style B stay in the sample; the others are the site's)
nav.querySelectorAll('a').forEach((el) => {
  if (!LAB_IDS.includes(el.dataset.nav)) el.href = `/#/${el.dataset.nav}`;
});

// As app.js: the character in the polaroid at the top left is each page's own.
const glyphEl = document.querySelector('.brand-box i');
let glyphTimer = 0;
function setGlyph(g, animate) {
  if (!g || !glyphEl) return;
  clearTimeout(glyphTimer);
  const show = () => {
    glyphEl.textContent = g;
    glyphEl.classList.remove('is-out');
  };
  if (!animate) return show();
  glyphEl.classList.add('is-out');
  glyphTimer = setTimeout(show, 260);
}

let current = -1; // (index into PAGES)
let lastNav = 0;
function showPage(idx, delay) {
  setTimeout(() => {
    if (current !== idx) return;
    const el = pageEls[idx];
    el.classList.add('is-active');
    requestAnimationFrame(() => requestAnimationFrame(() => current === idx && el.classList.add('is-in')));
    setTimeout(() => current === idx && el.classList.add('is-settled'), 1700);
  }, delay);
}
// As app.js go(): the old page's content leaves, the footer swaps, the camera
// flies, the new page's content comes in as the camera nearly lands.
function go(id, mode = 'fly') {
  const idx = PAGES.findIndex((p) => p.id === id);
  if (idx === current) return;
  if (spot) dropSpot(); // (another page chosen from a close-up: fly there instead)
  const prev = current;
  current = idx;
  lastNav = performance.now();
  nav.querySelectorAll('a').forEach((el) => el.classList.toggle('is-active', el.dataset.nav === id));
  document.title = `${PAGES[idx].nav} · 风格 B 小样`;
  setGlyph(PAGES[idx].glyph, prev >= 0);
  if (prev >= 0) {
    const old = pageEls[prev];
    if (old.contains(document.activeElement)) document.activeElement.blur();
    old.classList.remove('is-in', 'is-settled');
    setTimeout(() => current !== prev && old.classList.remove('is-active'), 550);
  }
  bottom.classList.add('is-swapping');
  setTimeout(
    () => {
      if (current !== idx) return;
      renderFooter(PAGES[idx], bottom);
      bottom.classList.remove('is-swapping');
    },
    mode === 'jump' ? 0 : 900,
  );
  const k = sites.findIndex((s) => s.id === id);
  let delay = 0;
  if (mode === 'jump') jumpTo(k);
  else if (mode === 'intro') {
    intro(k);
    delay = flight.duration * 1000 * 0.6;
  } else {
    flyTo(k);
    delay = flight.duration * 1000 * 0.62;
  }
  showPage(idx, delay);
}
const spotEl = document.getElementById('spot');
let spot = null; // { k, idx, c, landed }
function openSpot(c) {
  if (!c?.spot) return;
  const idx = current;
  const k = sites.findIndex((x) => x.page === PAGES[idx]);
  const s = (spot = { k, idx, c, landed: false });
  const el = pageEls[idx];
  if (el.contains(document.activeElement)) document.activeElement.blur();
  el.classList.remove('is-in', 'is-settled');
  el.inert = bottom.inert = true;
  bottom.classList.add('is-swapping');
  document.body.classList.add('is-spot');
  // (the stub prints the card site's address: from this sample's own, not /lab/b/)
  spotEl.innerHTML = passHtml(c).replaceAll(`${location.host}/lab/b/`, `${location.host}/`);
  spotEl.setAttribute('aria-hidden', 'false');
  lastNav = performance.now();
  flyToSpot(k, c.spot).then(() => {
    if (spot !== s || s.landed) return;
    s.landed = true;
    sites[k].building.userData.bin?.set(false);
    spotEl.classList.add('is-open');
  });
}
function dropSpot() {
  spot = null;
  pageEls.forEach((p) => (p.inert = false));
  bottom.inert = false;
  spotEl.classList.remove('is-open', 'is-boarding');
  spotEl.setAttribute('aria-hidden', 'true');
  if (spotEl.contains(document.activeElement)) document.activeElement.blur();
  document.body.classList.remove('is-spot');
  for (const s of sites) s.building.userData.bin?.set(false);
}
function closeSpot() {
  if (!spot) return;
  const { k, idx } = spot;
  dropSpot();
  lastNav = performance.now();
  flyTo(k);
  const delay = flight.duration * 1000;
  setTimeout(() => {
    if (current !== idx || spot) return;
    renderFooter(PAGES[idx], bottom);
    bottom.classList.remove('is-swapping');
  }, delay * 0.7);
  showPage(idx, delay * 0.62);
}
// 登机 / 上车 / 推门: the stub torn, the camera drops into the spot, and on to
// the card's site. (The site's own leavings, the ink wash, the folded map, the
// LED board, come with the move into the main site.)
function board() {
  if (!spot?.landed) return;
  const s = spot;
  s.landed = false;
  spotEl.classList.add('is-boarding');
  sites[s.k].building.userData.bin?.set(true);
  if (s.c.spot.route) {
    for (const r of sites[s.k].routes) if (r.spot === s.c.spot) (r.t = 0), (r.speed = 1 / 0.95);
  }
  setTimeout(() => {
    if (spot !== s) return;
    dive(s.c.spot.route ? 1.6 : 1.4).then(() => spot === s && (location.href = new URL(s.c.href, location.origin + '/').href));
  }, s.c.spot.route ? 900 : 380);
}
spotEl.addEventListener('click', (e) => {
  if (e.target.closest('.pass-back')) closeSpot();
  const b = e.target.closest('.pass-board');
  if (b && e.button === 0 && !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)) {
    e.preventDefault();
    board();
  }
});
// the cards: a close-up, another page, or the card's own site
stage.addEventListener('click', (e) => {
  const card = e.target.closest('.card');
  if (!card || card.disabled || card.closest('.page') !== pageEls[current]) return;
  if (card.dataset.go) location.hash = `#/${card.dataset.go}`;
  else if (card.dataset.spot && !spot) openSpot(PAGES[current].cards[card.dataset.spot]);
  else if (card.dataset.href) location.href = new URL(card.dataset.href, location.origin + '/').href;
  else if (card.dataset.tool) location.href = `/#/${PAGES[current].id}`;
});
// ↑ / ↓: from a page up to its cards' close-ups in card order, and back down (as app.js climb)
function climb(dir) {
  if (performance.now() - lastNav < 900) return;
  const ups = PAGES[current].cards.filter((c) => c.spot && c.ready);
  const next = (spot ? ups.indexOf(spot.c) : -1) + dir;
  if (next < -1 || next >= ups.length) return;
  if (next === -1) return closeSpot();
  if (spot) dropSpot();
  openSpot(ups[next]);
}
// the chest in the maze opens to a click
const ray = new THREE.Raycaster();
function chestAt(x, y, poke = false) {
  const c = closeUp && sites[closeUp.k].chests.find((ch) => ch.spot === closeUp.spot);
  if (!c) return false;
  ray.setFromCamera(new THREE.Vector2((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1), camera);
  const on = ray.intersectObject(c.chest.hit, false).length > 0;
  if (on && poke) c.chest.toggle();
  return on;
}
canvas.addEventListener('pointermove', (e) => (canvas.style.cursor = spot?.landed && chestAt(e.clientX, e.clientY) ? 'pointer' : ''));
canvas.addEventListener('click', (e) => spot?.landed && chestAt(e.clientX, e.clientY, true));
// (the current page's own name in the nav also flies back down)
nav.addEventListener('click', (e) => {
  const a = e.target.closest('[data-nav]');
  if (spot && a && PAGES.findIndex((p) => p.id === a.dataset.nav) === current) {
    e.preventDefault();
    closeSpot();
  }
});

function currentId() {
  const id = location.hash.replace(/^#\/?/, '');
  return LAB_IDS.includes(id) ? id : params.get('page') === 'debate' ? 'debate' : 'home';
}
addEventListener('hashchange', () => ready && go(currentId()));
// ← → / the wheel / a swipe: the next page round (of the ones here)
function step(dir, keys = false) {
  if (spot && !keys) return;
  if (performance.now() - lastNav < 1400) return;
  const i = LAB_IDS.indexOf(PAGES[current].id);
  location.hash = `#/${LAB_IDS[(i + dir + LAB_IDS.length) % LAB_IDS.length]}`;
}
addEventListener(
  'wheel',
  (e) => {
    if (e.target.closest('.sheet, .lab') || Math.abs(e.deltaY) < 24) return;
    step(e.deltaY > 0 ? 1 : -1);
  },
  { passive: true },
);
addEventListener('keydown', (e) => {
  if (e.target.closest?.('input, textarea')) return;
  if (spot && e.key === 'Escape') return closeSpot();
  if (e.key === 'ArrowRight') step(1, true);
  if (e.key === 'ArrowLeft') step(-1, true);
  if (e.key === 'ArrowUp') climb(1);
  if (e.key === 'ArrowDown') climb(-1);
});
let touchX = null;
addEventListener('touchstart', (e) => (touchX = e.touches[0].clientX), { passive: true });
addEventListener(
  'touchend',
  (e) => {
    if (touchX === null || e.target.closest('.sheet, .lab')) return;
    const dx = e.changedTouches[0].clientX - touchX;
    if (Math.abs(dx) > 60) step(dx < 0 ? 1 : -1);
    touchX = null;
  },
  { passive: true },
);

// The site's day / night switch (dusk counts as day).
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
document.querySelectorAll('[data-wall]').forEach((b) => {
  b.setAttribute('aria-pressed', +b.dataset.wall === U.uWall.value);
  b.addEventListener('click', () => setWall(+b.dataset.wall));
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

/* -------------------------------- start ---------------------------------- */

/*
 * As World.warmUp: behind the loading screen, everything either page will
 * need is got ready once, so the first flight to a page doesn't stall on it
 * midway: every shader compiled, every texture uploaded (the lettering's
 * canvases, at their full size: nothing about how they are drawn changes),
 * and each page drawn once from its own view, by day and by night, through
 * the whole chain (shadows, the ink pass, the reveal, the finish), which also
 * uploads its geometry. Then the camera is put back.
 */
function warmUp() {
  const keep = { look, mood, aloof: U.uAloof.value, active, pos: basePos.clone(), quat: baseQuat.clone(), fov: baseFov };
  // (the busiest manner: every tree, all the grass and ivy)
  mood = 0;
  U.uAloof.value = 0;
  const hidden = [];
  scene.traverse((o) => {
    if (!o.visible) {
      hidden.push(o);
      o.visible = true;
    }
  });
  for (const s of sites) for (const b of s.texts) b.material.uniforms.uOpacity.value = 1;
  renderer.compile(scene, camera);
  renderer.compile(maskScene, camera);
  scene.traverse((o) => {
    for (const m of [].concat(o.material || [])) {
      for (const tex of [m.map, ...Object.values(m.uniforms || {}).map((u) => u.value)]) if (tex?.isTexture) renderer.initTexture(tex);
    }
    if (o.customDepthMaterial) renderer.compile(o, camera);
  });
  hidden.forEach((o) => (o.visible = false));
  sites.forEach((s, k) => {
    jumpTo(k);
    for (const name of ['day', 'night']) {
      const l = TONES[tone][name];
      look = { from: l, to: l, e: 1, name };
      sunMoved = true;
      frame(1 / 60);
    }
  });
  // put everything back
  look = keep.look;
  mood = keep.mood;
  U.uAloof.value = keep.aloof;
  active = keep.active;
  basePos.copy(keep.pos);
  baseQuat.copy(keep.quat);
  baseFov = keep.fov;
  sites.forEach((s) => (s.activity = 0));
}

resize();
if (params.get('look') in TONES[tone]) {
  setLook(params.get('look'));
  look.e = 1;
}
let ready = false;
lettered.then(() => {
  warmUp();
  ready = true;
  // (?still: land at once, for screenshots; otherwise fly in from above, as the site does)
  go(currentId(), params.has('still') ? 'jump' : 'intro');
  if (controls) {
    camera.position.copy(basePos);
    camera.quaternion.copy(baseQuat);
    controls.target.copy(basePos).add(tmpV.set(0, 0, -30).applyQuaternion(baseQuat));
    controls.update();
  }
  // (one frame drawn at the landing view before the loading screen fades)
  requestAnimationFrame(() => setTimeout(() => document.getElementById('loader')?.classList.add('is-done'), 250));
});

let lastT = performance.now();
const fpsEl = document.getElementById('fps');
let acc = 0;
let frames = 0;
function loop() {
  const now = performance.now();
  const dt = Math.min((now - lastT) / 1000, 0.1);
  lastT = now;
  if (!ready) return requestAnimationFrame(loop);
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

// For checking frames by hand (headless captures).
window.__b = {
  // which material is at a pixel (for comparing with the site)
  pick(x, y) {
    const rc = new THREE.Raycaster();
    rc.setFromCamera(new THREE.Vector2((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1), camera);
    const hit = rc.intersectObjects(scene.children, true).find((h) => h.object.material?.defines?.KIND !== undefined);
    if (!hit) return null;
    const key = Object.keys(mats).find((k) => mats[k] === hit.object.material);
    return { key, kind: hit.object.material.defines.KIND, n: hit.face?.normal.clone().transformDirection(hit.object.matrixWorld).toArray().map((v) => +v.toFixed(2)) };
  },
  beam,
  renderer,
  scene,
  camera,
  post,
  sites,
  setLook,
  setTone,
  setMood,
  setWall,
  go,
  jump: (id) => go(id, 'jump'),
  openSpot: (n) => openSpot(PAGES[current].cards[n]),
  closeSpot,
  step(n = 1, dt = 1 / 60) {
    for (let i = 0; i < n; i++) frame(dt);
  },
  stats: () => ({ calls: renderer.info.render.calls, cards: [...ownFoliage, ...extraFoliage].reduce((n, f) => n + f.count, 0), blades: grasses.reduce((n, g) => n + g.count, 0), quality, active: sites[active].id, flying: !!flight }),
};
