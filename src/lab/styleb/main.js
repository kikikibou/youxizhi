import './cm.js';
// The site's own fonts and stylesheet (as src/main.js loads them), for the
// page's overlay drawn by its own ui.js.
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
import { createSkyline } from './skyline.js';

/*
 * Style B sample: the site's pages in a hand-painted look, each seen as on
 * the site (its camera, its overlay, its reveal). Not linked from the site;
 * see lab/b/index.html.
 *   ?page=debate   the debate page (default: home)
 *   ?free          a camera you can turn (for checking other angles)
 */

document.fonts.add(new FontFace('Latin Dot', `url(${latinDot}) format('woff2')`, { unicodeRange: 'U+00B7', weight: '100 900' }));
document.fonts.add(new FontFace('Anton Extra', `url(${antonExtra}) format('woff2')`, { unicodeRange: 'U+0391-03A9, U+2190, U+2192', weight: '400' }));

const params = new URLSearchParams(location.search);
const PAGE_ID = params.get('page') === 'debate' ? 'debate' : 'home';
const PAGE = PAGES.find((p) => p.id === PAGE_ID);
const SC = PAGE.scene;

/* --------------------------- each page's dressing --------------------------- */

// Painted trees (r: crown radius, trunk: below the crown; no trunk: a shrub),
// ivy (bunches hanging from an edge: x0, x1, top y, face z, groups, strands
// each, lengths), grass, and how far the paving reaches toward the camera.
// The first `own` trees are the site's own (the detached manner keeps only those).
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
      // behind the building, over the low wing's roof
      { x: 20, z: -30, trunk: 7, r: 6.5, seed: 8 },
      { x: 2, z: -34, trunk: 8, r: 7, seed: 9 },
      { x: -40, z: -22, trunk: 6, r: 6.5, seed: 10 },
      { x: 44, z: -24, trunk: 6, r: 6, seed: 11 },
      // shrubs along the building's foot and the lawn's edge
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
      // tall grass just in front of the camera, filling the foot of the picture
      { x0: -14, x1: 20, z0: 18, z1: 27, share: 0.22, tall: 1.6 },
      { x0: -60, x1: 75, z0: 12, z1: 70, share: 0.23 },
    ],
    pave: 11.8,
    sunAt: [4, 6, -2],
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
      // behind, in the gap between the towers and beyond them
      { x: 1, z: -30, trunk: 8, r: 7, seed: 37 },
      { x: -28, z: -30, trunk: 7, r: 6.5, seed: 38 },
      { x: 30, z: -28, trunk: 7, r: 6.5, seed: 39 },
      // shrubs along the towers' feet and the plaza's edge (clear of the bin)
      { x: -22.5, z: 1.5, trunk: 0, r: 2.2, squash: 0.62, cards: 26, seed: 40 },
      { x: -4.5, z: 1.2, trunk: 0, r: 1.7, squash: 0.6, cards: 22, seed: 41 },
      { x: 24.5, z: 2, trunk: 0, r: 2.3, squash: 0.62, cards: 26, seed: 42 },
      { x: -17, z: 15.5, trunk: 0, r: 2.6, squash: 0.62, cards: 26, seed: 43 },
      { x: 17, z: 15.5, trunk: 0, r: 2.4, squash: 0.62, cards: 24, seed: 44 },
    ],
    ivy: [
      // tower A's lobby canopy and the top of its sky garden; tower B's parapet
      [-19.5, -6.5, 5.2, -1.38, 6, 3, [1.2, 3.2]],
      [-19.6, -15.6, 19.25, -2.98, 3, 3, [1.5, 4.5]],
      [13, 21.5, 28.4, -0.64, 4, 3, [3, 9]],
    ],
    grass: [
      { x0: -30, x1: 32, z0: 14, z1: 36, share: 0.6 },
      { x0: -20, x1: 8, z0: 20, z1: 29, share: 0.2, tall: 1.5 },
      { x0: -60, x1: 75, z0: 14, z1: 70, share: 0.2 },
    ],
    pave: 13.8,
    sunAt: [0, 10, -6],
  },
};
const SPEC = SPECS[PAGE_ID];

/* ------------------------------- renderer ---------------------------------- */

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
const camera = new THREE.PerspectiveCamera(SC.view.fov, innerWidth / innerHeight, 0.3, 2000);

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
const building = BUILDERS[PAGE.building](mats);
// The builder's own low-poly trees (the debate towers' sky gardens) give
// way to painted ones in the same places.
const lowPoly = new Set();
building.traverse((o) => {
  if (o.isMesh && o.material === mats.leaf) lowPoly.add(o.parent);
});
const raisedTrees = [...lowPoly].map((g) => ({ x: g.position.x, y: g.position.y, z: g.position.z, s: g.scale.x }));
for (const g of lowPoly) g.parent.remove(g);
building.traverse((o) => {
  if (o.isMesh) o.castShadow = o.receiveShadow = true;
});
scene.add(building);
// (a few of the debate building's parts keep the site's own materials, e.g.
// the bin's labels: they are lit by these, the rest is shaded by paint.js)
scene.add(new THREE.HemisphereLight(0xffffff, 0xd8c8c0, 1.6));

// The home page's street lamp (its pole and head; its beam: see below).
let lens = null;
if (SC.lamp) {
  const h = SC.lamp.h;
  const lamp = new THREE.Group();
  const parts = [
    [new THREE.CylinderGeometry(0.1, 0.16, h + 0.3, 14), mats.lamp, (h + 0.3) / 2],
    [new THREE.CylinderGeometry(1.55, 1.35, 0.36, 48), mats.lamp, h + 0.12],
    [new THREE.CylinderGeometry(0.45, 0.65, 0.2, 24), mats.lamp, h + 0.4],
    [new THREE.CylinderGeometry(1.32, 1.32, 0.08, 48), mats.bulb, h - 0.1],
    [new THREE.CylinderGeometry(0.5, 0.62, 0.4, 16), mats.lamp, 0.2],
  ];
  for (const [g, m, y] of parts) {
    const mesh = new THREE.Mesh(g, m);
    mesh.position.y = y;
    mesh.castShadow = mesh.receiveShadow = true;
    lamp.add(mesh);
  }
  lamp.position.set(SC.lamp.p[0], 0, SC.lamp.p[1]);
  scene.add(lamp);
  lens = new THREE.Vector3(SC.lamp.p[0], h - 0.14, SC.lamp.p[1]);
  U.uLampTop.value.set(SC.lamp.p[0], h - 0.14, SC.lamp.p[1], 1.25);
  U.uLampR.value = h * 0.42;
} else {
  // (no lamp: nothing lit by one at night)
  U.uLampTop.value.set(0, -100, 0, 0);
  U.uLampR.value = 0;
}

const ground = createGround();
ground.material.uniforms.uPaveEdge.value = SPEC.pave - 0.3;
scene.add(ground);

const sky = createSky();
scene.add(sky);
const clouds = createClouds();
scene.add(clouds.mesh);
scene.add(createHorizon());
// (the site's distant city blocks, where they stand on the site)
scene.add(createSkyline(PAGES, PAGES.indexOf(PAGE)));

const ownTrees = SPEC.trees.slice(0, SPEC.own);
const foliage = createFoliage(ownTrees, leafTex, mats.trunk);
scene.add(foliage.group);
// (the sky gardens' trees count as the building's own)
const extraTrees = createFoliage(
  [...SPEC.trees.slice(SPEC.own), ...raisedTrees.map((t, i) => ({ x: t.x, y: t.y, z: t.z, trunk: 3 * t.s, r: 3.6 * t.s, seed: 60 + i, cards: 30 }))],
  leafTex,
  mats.trunk,
);
scene.add(extraTrees.group);

const ivy = [];
{
  let s = 3;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  // (in bunches: a few strands close together, as ivy grows)
  for (const [x0, x1, y, z, groups, per, len] of SPEC.ivy) {
    for (let g = 0; g < groups; g++) {
      const cx = x0 + r() * (x1 - x0);
      for (let i = 0; i < per; i++) ivy.push({ x: cx - 0.9 + r() * 1.8, y, z, w: 1.0 + r() * 0.6, len: len[0] + r() * (len[1] - len[0]), facing: 'z' });
    }
  }
}
const ivyMesh = createIvy(ivy, ivyTex);
scene.add(ivyMesh);
const drift = createDrift();
scene.add(drift);

const grass = createGrass({ count: 30000, areas: SPEC.grass, paveEdge: SPEC.pave, clear: [SC.view.pos[0], SC.view.pos[2], 3.2] });
scene.add(grass.mesh);

// The sun (only its shadows are used: the shading is our own, see paint.js).
const sun = new THREE.DirectionalLight(0xffffff, 1.4);
sun.castShadow = true;
sun.shadow.camera.left = -66;
sun.shadow.camera.right = 66;
sun.shadow.camera.top = 60;
sun.shadow.camera.bottom = -44;
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 340;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.05;
sun.shadow.radius = 2.5;
const SUN_AT = new THREE.Vector3(...SPEC.sunAt);
sun.target.position.copy(SUN_AT);
scene.add(sun, sun.target);

/* --------------------------- the paper plane ------------------------------ */

// (seen from below, its underside: the paper is drawn on both sides, as on the site)
const plane = SC.plane ? new PaperPlane(SC.plane) : null;
if (plane) {
  plane.mesh.material = mats.paper;
  plane.mesh.userData.maskMaterial = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide });
  scene.add(plane.mesh);
}

/* -------------------- the reveal: the other time of day -------------------- */

// Inside it the picture shows the other time of day (post.js): the home
// page's lamp beam, a cone; the debate page's split line, the half of the
// picture to one side of a line through the gap between the towers.
const maskScene = new THREE.Scene();
let beamOn = params.get('beam') !== '0';
const beamBox = new THREE.Vector4();
const tmpV = new THREE.Vector3();
const tmpW = new THREE.Vector3();
let revealBox = () => null;
let revealUpdate = () => {};
let glowAt = null; // where the reveal's own light glows (the lamp's lens, the clash point)
let glowR = 1.6;

if (SC.lamp) {
  const L = { x: SC.lamp.p[0], z: SC.lamp.p[1], top: SC.lamp.h - 0.14, r0: 1.25, r1: SC.lamp.h * 0.42 };
  const coneGeo = new THREE.CylinderGeometry(L.r0, L.r1, L.top, 72, 1, true);
  coneGeo.translate(L.x, L.top / 2, L.z);
  maskScene.add(new THREE.Mesh(coneGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, depthTest: false, depthWrite: false })));
  glowAt = lens;
  // The cone's box on screen (render pixels), the whole frame when the camera
  // stands inside or behind it; null when it is off screen.
  revealBox = () => {
    const w = post.size.x;
    const h = post.size.y;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      for (const [y, r] of [
        [L.top, L.r0],
        [0, L.r1],
      ]) {
        tmpV.set(L.x + Math.cos(a) * r, y, L.z + Math.sin(a) * r);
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
  };
} else if (SC.device?.type === 'split') {
  // As the site's SplitDevice: a line through the gap, rocking slowly like a
  // balance and pushed to and fro between the towers, the `side` of it showing
  // the other time.
  const cfg = { sway: 0.06, period: 13, push: 3.6, pushPeriod: 19, side: SC.device.side ?? 1 };
  const P = new THREE.Vector3(...SC.device.p);
  const S = {
    uOrigin: { value: new THREE.Vector2() },
    uDir: { value: new THREE.Vector2(0, 1) },
    uSide: { value: cfg.side },
    uRes: { value: new THREE.Vector2(1, 1) },
  };
  const half = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      uniforms: S,
      vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform vec2 uOrigin;
        uniform vec2 uDir;
        uniform float uSide;
        uniform vec2 uRes;
        void main() {
          vec2 uv = gl_FragCoord.xy / uRes;
          vec2 p = vec2((uv.x * 2.0 - 1.0) * uRes.x / uRes.y, uv.y * 2.0 - 1.0) - uOrigin;
          float d = (p.x * uDir.y - p.y * uDir.x) * uSide; // > 0: the revealed side
          float a = clamp(d * uRes.y * 0.5 + 0.5, 0.0, 1.0);
          gl_FragColor = vec4(vec3(a), 1.0);
        }`,
      depthTest: false,
      depthWrite: false,
    }),
  );
  half.frustumCulled = false;
  maskScene.add(half);
  const origin = new THREE.Vector3();
  let on = false;
  revealUpdate = (t) => {
    const pw = (Math.PI * 2) / cfg.pushPeriod;
    const shift = cfg.push * (Math.sin(t * pw) * 0.8 + Math.sin(t * pw * 2.7 + 0.5) * 0.2);
    origin.copy(P);
    origin.x += shift;
    on = tmpW.copy(origin).applyMatrix4(camera.matrixWorldInverse).z < -camera.near;
    const o = tmpV.copy(origin).project(camera);
    const w = (Math.PI * 2) / cfg.period;
    const tilt = cfg.sway * (Math.sin(t * w) * 0.85 + Math.sin(t * w * 2.3 + 1.1) * 0.15);
    S.uOrigin.value.set(o.x * camera.aspect, o.y);
    S.uDir.value.set(-Math.sin(tilt), Math.cos(tilt));
    S.uRes.value.copy(post.size);
    const g = post.mat.uniforms;
    g.uSplitOn.value = beamOn && on ? 1 : 0;
    g.uSplitO.value.copy(S.uOrigin.value);
    g.uSplitD.value.copy(S.uDir.value);
  };
  glowAt = origin;
  glowR = 1.4;
  // The revealed side's box on screen (as SplitDevice.screenBox).
  revealBox = () => {
    if (!on) return null;
    const size = post.size;
    const a = camera.aspect;
    const o = S.uOrigin.value;
    const d = S.uDir.value;
    if (Math.abs(d.y) < 0.2) return beamBox.set(0, 0, size.x, size.y);
    const xs = [-1, 1].map((y) => ((o.x + (d.x * (y - o.y)) / d.y) / a) * 0.5 + 0.5);
    const right = d.y * S.uSide.value > 0; // (the side of the line the shader reveals)
    const x0 = right ? Math.max(0, Math.floor(Math.min(...xs) * size.x) - 3) : 0;
    const x1 = right ? size.x : Math.min(size.x, Math.ceil(Math.max(...xs) * size.x) + 3);
    return beamBox.set(x0, 0, Math.max(1, x1 - x0), size.y);
  };
}

/* ----------------------------- the lettering ------------------------------- */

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
  const c = SC.cluster;
  await loadFonts([
    ...SC.texts,
    { t: c.title, f: 'display' },
    { t: c.cn || '', f: 'cn' },
    { t: c.of || '', f: 'display' },
    { t: c.caps || '', f: 'caps' },
    { t: (c.script || '') + (c.decor || ''), f: 'script' },
  ]);
  const aniso = renderer.capabilities.getMaxAnisotropy();
  cluster = buildCluster(c, aniso);
  scene.add(cluster.group);
  texts.push(...cluster.blocks);
  for (const spec of SC.texts) {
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
  const c = SC.cluster;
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
const VIEW = SC.view;
const basePos = new THREE.Vector3(...VIEW.pos);
const baseQuat = new THREE.Quaternion()
  .setFromRotationMatrix(new THREE.Matrix4().lookAt(basePos, new THREE.Vector3(...VIEW.target), new THREE.Vector3(0, 1, 0)))
  .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), VIEW.roll || 0));
camera.position.copy(basePos);
camera.quaternion.copy(baseQuat);
const pointer = new THREE.Vector2();
const parallax = new THREE.Vector2();
const qDrift = new THREE.Quaternion();
const eDrift = new THREE.Euler();
addEventListener('pointermove', (e) => pointer.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1));
const damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));
let controls = null;
if (params.has('free')) {
  controls = new OrbitControls(camera, canvas);
  controls.target.set(...VIEW.target);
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
post.mat.uniforms.uSplitCol.value.set(scheme.accent);
MASK.tMask.value = post.mask.texture;

function applyQuality() {
  const q = QUALITY[quality];
  const pr = Math.min(devicePixelRatio || 1, q.pr);
  renderer.setPixelRatio(pr);
  renderer.setSize(innerWidth, innerHeight, false);
  const w = Math.round(innerWidth * pr);
  const h = Math.round(innerHeight * pr);
  post.setSize(w, h, q.samples);
  // (the lettering finds the reveal by its pixel on the mask: same size as the render)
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
  document.querySelectorAll('[data-q]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.q === quality));
}

function resize() {
  camera.aspect = innerWidth / innerHeight;
  // a narrow, upright screen keeps the width of view of a 5:4 one (as the
  // site does, World.adaptFov), up to 92 degrees
  const fov = VIEW.fov;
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
  const a = l.from;
  const b = l.to;
  const t = Math.min(l.t, 1);
  for (const k of Object.keys(b)) {
    const x = a[k];
    const y = b[k];
    if (typeof y === 'number') out[k] = x + (y - x) * t;
    else if (Array.isArray(y)) out[k] = y.map((c, i) => x[i].clone().lerp(c, t));
    else out[k] = x.clone().lerp(y, t);
  }
  return out;
}

// The manner:
//   0 hand-painted
//   1 detached: still, flat, white and empty (only the site's own trees, no
//     ivy, grass blades or drifting leaves, knife-edged shadows, a pale, quiet
//     sky, thin cold lines, less colour)
//   2 bare: detached, and only white, grey and the one accent (the coral) left
const MOODS = { paint: 0, aloof: 1, bare: 2 };
let mood = MOODS[params.get('mood')] ?? 0;
U.uAloof.value = Math.min(mood, 1);
post.mat.uniforms.uMono.value = mood === 2 ? 1 : 0;
function setMood(m) {
  mood = m;
  document.querySelectorAll('[data-mood]').forEach((b) => b.setAttribute('aria-pressed', +b.dataset.mood === m));
}

// The walls' surface (paint.js uWall): 0 tiles, 1 plain, 2 panels, 3 boards, 4 fair-faced concrete
const WALLS = { tile: 0, plain: 1, panel: 2, board: 3, tie: 4 };
U.uWall.value = WALLS[params.get('wall')] ?? 1;
function setWall(w) {
  U.uWall.value = w;
  document.querySelectorAll('[data-wall]').forEach((b) => b.setAttribute('aria-pressed', +b.dataset.wall === w));
}

/* -------------------------------- loop ---------------------------------- */

let lastT = performance.now();
const fpsEl = document.getElementById('fps');
let acc = 0;
let frames = 0;
const sunPos = new THREE.Vector3();

const beam = {
  maskScene,
  box: null,
  main: () => applyLook(look.from, look.to, look.e),
  // by day or at dusk the reveal shows the night; by night, the day
  other: () => {
    const o = TONES[tone][look.name === 'night' ? 'day' : 'night'];
    applyLook(o, o, 0);
    // (as on the site: the night seen through the reveal keeps fewer clouds,
    // so by day it reads as a deep, clear night)
    if (look.name !== 'night') U.uLayer.value *= 0.35;
  },
};

let frameNo = 0;
function frame(dt) {
  U.uTime.value += dt;
  const t = U.uTime.value;
  const a = U.uAloof;
  const aim = Math.min(mood, 1);
  if (a.value !== aim) a.value = aim > a.value ? Math.min(aim, a.value + dt / 1.2) : Math.max(aim, a.value - dt / 1.2);
  const m = post.mat.uniforms.uMono;
  const mAim = mood === 2 ? 1 : 0;
  if (m.value !== mAim) m.value = mAim > m.value ? Math.min(1, m.value + dt / 1.2) : Math.max(0, m.value - dt / 1.2);
  const busy = a.value < 0.5;
  extraTrees.group.visible = ivyMesh.visible = grass.mesh.visible = drift.visible = busy;
  U.uWind.value = 1 - 0.7 * a.value;
  // the shadows (swaying trees) every other frame
  renderer.shadowMap.needsUpdate = frameNo++ % 2 === 0;
  if (look.t < 1) look.t = Math.min(1, look.t + dt / 1.6);
  look.e = look.t * look.t * (3 - 2 * look.t);
  applyLook(look.from, look.to, look.e);
  const dark = (look.from.dark ?? 0) + ((look.to.dark ?? 0) - (look.from.dark ?? 0)) * look.e;
  sunPos.copy(U.uSunDir.value).multiplyScalar(170).add(SUN_AT);
  sun.position.copy(sunPos);
  updateCamera(dt);
  camera.updateMatrixWorld();
  sky.position.copy(camera.position);
  clouds.mesh.visible = U.uPuffs.value > 0.01;
  if (clouds.mesh.visible) clouds.sort(camera);
  plane?.update(t);
  building.userData.animate?.(t, dt, U.uNight.value, false);
  for (const b of texts) b.update(dark, 1);
  revealUpdate(t);
  // the reveal's own light glows: the lamp's lens (lit inside its own beam by
  // day, brightest at night), the clash point between the towers
  const g = post.mat.uniforms;
  g.uGlowK.value = 0;
  if (glowAt) {
    tmpV.copy(glowAt).applyMatrix4(camera.matrixWorldInverse);
    if (tmpV.z < -1) {
      const dist = -tmpV.z;
      tmpV.copy(glowAt).project(camera);
      g.uGlowPos.value.set(((tmpV.x + 1) / 2) * post.size.x, ((tmpV.y + 1) / 2) * post.size.y);
      g.uGlowR.value = (glowR / dist) * (post.size.y / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)));
      g.uGlowK.value = SC.lamp ? (beamOn ? 0.5 + 0.5 * Math.max(dark, U.uNight.value * 0.6) : U.uNight.value * 0.9) : beamOn ? 0.25 + 0.7 * dark : 0;
    }
  }
  beam.box = beamOn ? revealBox() : null;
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

// Links within the sample keep its own settings (tone, manner, walls, quality).
function labLink(id) {
  const q = new URLSearchParams();
  if (id !== 'home') q.set('page', id);
  if (params.has('q')) q.set('q', params.get('q'));
  q.set('tone', tone);
  q.set('mood', Object.keys(MOODS).find((k) => MOODS[k] === mood));
  q.set('wall', Object.keys(WALLS).find((k) => WALLS[k] === U.uWall.value) || 'plain');
  return `/lab/b/?${q}`;
}
const LAB_PAGES = ['home', 'debate'];
{
  const style = document.createElement('style');
  style.textContent = paletteCss(scheme);
  document.head.appendChild(style);
  const nav = document.getElementById('nav');
  const stage = document.getElementById('stage');
  renderNav(PAGES, nav);
  renderPages(PAGES, stage);
  const idx = PAGES.findIndex((p) => p.id === PAGE_ID);
  const pageEl = stage.querySelectorAll('.page')[idx];
  pageEl.classList.add('is-active');
  requestAnimationFrame(() => pageEl.classList.add('is-in'));
  setTimeout(() => pageEl.classList.add('is-settled'), 1600);
  nav.querySelectorAll('a').forEach((a) => {
    const id = a.dataset.nav;
    a.classList.toggle('is-active', id === PAGE_ID);
    // (the pages made in style B stay in the sample; the others are the site's)
    if (!LAB_PAGES.includes(id)) a.href = `/#/${id}`;
    else
      a.addEventListener('click', (e) => {
        e.preventDefault();
        if (id !== PAGE_ID) location.href = labLink(id);
      });
  });
  renderFooter(PAGES[idx], document.getElementById('bottom'));
  // (the fine print is fitted to its fonts: again once they have all arrived)
  document.fonts.ready.then(() => renderFooter(PAGES[idx], document.getElementById('bottom')));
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
  setWall,
  step(n = 1, dt = 1 / 60) {
    for (let i = 0; i < n; i++) frame(dt);
  },
  view(pos, target) {
    if (!controls) return;
    camera.position.set(...pos);
    controls.target.set(...target);
    controls.update();
  },
  stats: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles, cards: foliage.count + extraTrees.count, blades: grass.count, quality, raised: raisedTrees.length }),
};
