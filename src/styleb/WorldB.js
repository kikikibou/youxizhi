import './cm.js';
import * as THREE from 'three';
import { BUILDERS } from '../three/buildings.js';
import { PaperPlane, Ribbon } from '../three/props.js';
import { SlideDevice, RibbonDevice, BeaconDevice } from '../three/devices.js';
import { buildDetails, rng, mazeRoute, mazeChest } from '../three/details.js';
import { createRoute } from '../three/route.js';
import { createChest } from '../three/chest.js';
import { TextBlock, buildCluster, loadFonts, setTextColors, isCJK, MASK, CRISP, TEXT_LAYER } from '../three/typography.js';
import { GpuTimer, QUALITY_DEFAULTS } from '../three/perf.js';
import { inSea } from '../three/sea.js';
import { TONES, U, applyLook, buildingMaterials, solidMaterial } from './paint.js';
import { brushTexture, leafTexture, ivyTexture } from './textures.js';
import { createSky, createClouds, createHorizon } from './sky.js';
import { createFoliage, createIvy, createDrift } from './foliage.js';
import { createGround, createGrass } from './grass.js';
import { Post } from './post.js';
import { createSkyline } from './skyline.js';
import { createSea } from './sea.js';

/*
 * Style B: the town in a hand-painted look (pencil lines under a watercolour
 * wash), the site's look since 2026-12-05. The same world as World.js
 * (style A, the earlier look) seen through the same doors: app.js and
 * debug.js drive it by the same members (views, flights, close-ups, the
 * leavings' dive, day and night, the 画质 menu's resolution, "auto", the
 * debug panel's switches), so all the site's own behaviour stays as it is.
 * Chosen in main.js (style.js): B unless the address says ?style=a. Its own
 * options (tone, manner, walls, lines, detail) are the debug panel's, kept
 * on this device (STORE), applied only with ?debug.
 *
 * Colours are display values: THREE.ColorManagement is off (cm.js) and the
 * renderer writes them as they are (main.js loads cm.js before anything
 * else that makes a colour).
 */

const PLAZA_RADIUS = 56;
const UP = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));
const tmpV = new THREE.Vector3();
const tmpW = new THREE.Vector3();

/* ------------------------------- options --------------------------------- */

// The manner: 0 hand-painted, 0.5 in between (the default), 1 detached (still,
// flat, white and empty: only the site's own trees, no ivy, grass blades or
// drifting leaves, knife-edged shadows, a pale, quiet sky, thin cold lines).
const MOODS = { paint: 0, mid: 0.5, aloof: 1 };
// The walls' surface (paint.js uWall)
const WALLS = { tile: 0, plain: 1, panel: 2, board: 3, tie: 4 };
// How much is drawn: the sun's shadow map, the share of grass and leaves
const DETAIL = {
  high: { shadow: 2048, grass: 1, leaves: 1 },
  mid: { shadow: 1024, grass: 0.55, leaves: 0.8 },
  low: { shadow: 1024, grass: 0.3, leaves: 0.6 },
};
/** The debug panel's rows for style B (debug.js): [key, label, [[value, name]...]]. */
const OPTIONS = [
  ['tone', '色调', [['a', 'A 网站'], ['b', 'B 小样']]],
  ['mood', '气质', [['paint', '手绘'], ['mid', '适中'], ['aloof', '疏离']]],
  ['wall', '墙面', [['tile', '方砖'], ['plain', '抹灰'], ['panel', '大板'], ['board', '木纹'], ['tie', '清水']]],
  ['detail', '草木', [['high', '多'], ['mid', '中'], ['low', '少']]],
  ['ink', '描线', [[true, '开'], [false, '关']]],
  ['cloud', '云', [['site', '网站'], ['paint', '色块']]],
];
const STORE = 'youxizhi-styleb';

/**
 * Lettering drawn sharp (CRISP, as the site's) and in the site's colours:
 * its colours are linear (setPalette) and the shader tone-maps them as the
 * site's last pass does (TONE_A, typography.js), at its exposure (uToneExp).
 */
const crispA = (block) => {
  block.crisp();
  block.material.defines.TONE_A = '';
  block.material.uniforms.uToneExp = U.uToneExp;
  return block;
};
const linear = (hex) => new THREE.Color(hex).convertSRGBToLinear();
const defaultsB = (lowPower) => ({ tone: 'a', mood: 'mid', wall: 'plain', ink: true, cloud: 'site', detail: lowPower ? 'mid' : 'high' });
function loadStyleB(lowPower) {
  const b = defaultsB(lowPower);
  const q = new URLSearchParams(location.search);
  // (what the debug panel chose applies in debug mode only, as its other
  // switches do (app.js): the plain address always shows what visitors see)
  const debug = q.get('debug') !== null && q.get('debug') !== '0';
  try {
    const saved = debug ? JSON.parse(localStorage.getItem(STORE) || '{}') : {};
    for (const [k, , opts] of OPTIONS) if (opts.some(([v]) => v === saved?.[k])) b[k] = saved[k];
  } catch {
    /* storage unavailable */
  }
  // (for checking: ?tone= ?mood= ?wall= ?detail= ?ink=0 ?cloud=paint, this visit only)
  if (q.get('tone') in TONES) b.tone = q.get('tone');
  if (q.get('mood') in MOODS) b.mood = q.get('mood');
  if (q.get('wall') in WALLS) b.wall = q.get('wall');
  if (q.get('detail') in DETAIL) b.detail = q.get('detail');
  if (q.get('ink') === '0') b.ink = false;
  if (q.get('cloud') === 'paint' || q.get('cloud') === 'site') b.cloud = q.get('cloud');
  return b;
}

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
const NO_SPEC = { own: 0, trees: [], ivy: [], grass: [] };

/** A screen box (render pixels) round points in the world; the whole frame if one is behind the camera, null if none is on screen. */
function boxAround(points, camera, size, out) {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of points) {
    if (tmpW.copy(p).applyMatrix4(camera.matrixWorldInverse).z > -camera.near * 2) return out.set(0, 0, size.x, size.y);
    tmpV.copy(p).project(camera);
    x0 = Math.min(x0, tmpV.x);
    x1 = Math.max(x1, tmpV.x);
    y0 = Math.min(y0, tmpV.y);
    y1 = Math.max(y1, tmpV.y);
  }
  const px0 = Math.max(0, Math.floor(((x0 + 1) / 2) * size.x) - 4);
  const py0 = Math.max(0, Math.floor(((y0 + 1) / 2) * size.y) - 4);
  const px1 = Math.min(size.x, Math.ceil(((x1 + 1) / 2) * size.x) + 4);
  const py1 = Math.min(size.y, Math.ceil(((y1 + 1) / 2) * size.y) + 4);
  if (px1 <= px0 || py1 <= py0) return null;
  return out.set(px0, py0, px1 - px0, py1 - py0);
}

export class World {
  constructor(canvas, pages) {
    this.style = 'b';
    this.styleOptions = OPTIONS;
    this.canvas = canvas;
    this.pages = pages;
    this.night = 0;
    this.nightTarget = 0;
    this.time = 0;
    this.overlays = []; // { render(renderer, night) } drawn over each finished frame
    this.pointer = new THREE.Vector2();
    this.parallax = new THREE.Vector2();
    this.active = 0;
    this.flight = null;
    this.closeUp = null;
    // a close-up's fitted shadow map (fitShadow): how far in (0 the plaza's … 1 the spot's), its middle, its half-width
    this.shadowFit = { k: 0, at: new THREE.Vector3(), r: 20 };
    this.baseFov = 56;
    this.sites = [];
    this.lowPower = window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 860;

    const r = (this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: import.meta.env.DEV,
    }));
    r.outputColorSpace = THREE.LinearSRGBColorSpace; // (display values, written as they are)
    // Resolution as World.js: "auto" follows the GPU's frame time, the 画质
    // menu or the debug panel can pin it. The lettering is drawn sharp at the
    // screen's own resolution whatever it is (renderText).
    this.dpr = window.devicePixelRatio || 1;
    this.pixelRatio = this.autoStartRatio;
    this.quality = { ...QUALITY_DEFAULTS };
    this.perf = {
      history: [],
      gpuHistory: [],
      raw: [],
      win: [],
      gpuWin: [],
      winStart: 0,
      started: 0,
      settleUntil: 0,
      cost: new Map(), // page → its 3D's GPU ms per resolution² (adapt)
      late: 0, // the last window's share of frames a refresh or more late
      fps: 0,
      frameMs: 0,
      worstMs: 0,
      gpuMs: null,
      refreshHz: 0,
      calls: 0,
      triangles: 0,
      slow: 0,
      fast: 0,
      ceiling: 0,
      ceilingAt: 0,
      log: [],
    };
    r.setPixelRatio(this.canvasRatio);
    r.info.autoReset = false;
    this.gpu = new GpuTimer(r);
    r.setSize(window.innerWidth, window.innerHeight, false);
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.shadowMap.autoUpdate = false;

    this.b = loadStyleB(this.lowPower);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(56, window.innerWidth / window.innerHeight, 0.3, 2000);
    this.basePos = new THREE.Vector3();
    this.baseQuat = new THREE.Quaternion();

    U.uBrush.value = brushTexture();
    U.uAloof.value = MOODS[this.b.mood];
    U.uWall.value = WALLS[this.b.wall];
    this.sunDir = new THREE.Vector3(0, 1, 0);
    this.applyTime(0);
    this.mats = buildingMaterials();
    this.maskScene = new THREE.Scene();

    this.buildPlaza();
    this.buildSites();
    this.buildPlanting();
    this.buildSun();
    this.buildPost();

    this._v = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
    this._ride = new THREE.Vector3();
    this._up = new THREE.Vector3();
    this._grain = new THREE.Vector3();
    this._q = new THREE.Quaternion();
    this._euler = new THREE.Euler();
    this._size = new THREE.Vector2();
    this._clear = new THREE.Color();
    this.revealBox = new THREE.Vector4();
    this.frameNo = 0;
    this.shadowDirty = true;
    this.setStyleB({}, false);
    this.setQuality();
    window.addEventListener('resize', () => this.resize(true));
  }

  /** The style's own options changed (the debug panel): kept on this device. */
  setStyleB(patch = {}, persist = true) {
    Object.assign(this.b, patch);
    U.uWall.value = WALLS[this.b.wall] ?? 1;
    U.uCloudPaint.value = this.b.cloud === 'paint' ? 1 : 0;
    this.post.ink = !!this.b.ink;
    const d = DETAIL[this.b.detail] || DETAIL.high;
    if (this.sun.shadow.mapSize.x !== d.shadow) {
      this.sun.shadow.mapSize.set(d.shadow, d.shadow);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    for (const f of [...this.ownFoliage, ...this.extraFoliage]) f.mesh.geometry.instanceCount = Math.round(f.count * d.leaves);
    this.shadowDirty = true;
    if (!persist) return;
    try {
      const def = defaultsB(this.lowPower);
      const changed = Object.fromEntries(Object.entries(this.b).filter(([k, v]) => v !== def[k]));
      if (Object.keys(changed).length) localStorage.setItem(STORE, JSON.stringify(changed));
      else localStorage.removeItem(STORE);
    } catch {
      /* storage unavailable */
    }
  }

  /** The style's own options back to their defaults. */
  resetStyleB() {
    this.setStyleB(defaultsB(this.lowPower));
  }

  /**
   * A colour scheme (palettes.js): the lettering's colours, the clouds' and
   * the split's line. (The buildings, sky and ground keep the tone's own:
   * paint.js.) The lettering's and clouds' are linear, as on the site, and
   * tone-mapped as there (crispA, sky.js).
   */
  setPalette(p) {
    setTextColors({ accent: linear(p.accent), ink: linear(p.ink), light: linear(p.light), cream: linear(p.cream) });
    U.uCloudDayHi.value.fromArray(p.clouds.dayHi);
    U.uCloudDayLo.value.fromArray(p.clouds.dayLo);
    U.uCloudNightHi.value.fromArray(p.clouds.nightHi);
    U.uCloudNightLo.value.fromArray(p.clouds.nightLo);
    // the site's lights by night (World.applyTime at night: hemisphere 0.55,
    // moon 0.35, spotlight 260), for tone a's walls (paint.js siteNight)
    const l = p.lights;
    U.uHemiSkyA.value.copy(linear(l.hemiNight)).multiplyScalar(0.55);
    U.uHemiGroundA.value.copy(linear(l.groundNight)).multiplyScalar(0.55);
    U.uMoonA.value.setRGB(...l.moon).multiplyScalar(0.35);
    this.spotA = linear(l.spot).multiplyScalar(260);
    this.post.mat.uniforms.uSplitCol.value.set(p.accent);
    this.palette = p;
  }

  get autoStartRatio() {
    return this.lowPower ? Math.min(this.dpr, 1.25) : this.maxPixelRatio;
  }
  get maxPixelRatio() {
    return Math.min(this.dpr, 2);
  }
  get minPixelRatio() {
    return Math.min(this.dpr, this.lowPower ? 0.8 : 1);
  }
  /** The canvas's own pixel ratio (the lettering's and the poems'): the screen's, up to 2. */
  get canvasRatio() {
    return this.lowPower ? this.pixelRatio : this.maxPixelRatio;
  }

  /** The 3D's own size in pixels (its render targets', the mask's), into v. */
  renderSize(v) {
    this.renderer.getSize(v);
    return v.set(Math.floor(v.x * this.pixelRatio), Math.floor(v.y * this.pixelRatio));
  }

  /* ------------------------------ the plaza -------------------------------- */

  buildPlaza() {
    const s = this.scene;
    s.add(createGround());
    this.sky = createSky();
    s.add(this.sky);
    this.clouds = createClouds();
    s.add(this.clouds.mesh);
    // (the site's distant city blocks, where they stand on the site)
    s.add(createSkyline(this.pages));
    // (a few parts keep the site's own materials, e.g. the bin's labels: they
    // are lit by this; everything else is shaded by paint.js)
    this.hemi = new THREE.HemisphereLight(0xffffff, 0xd8c8c0, 1.6);
    this.hemi.layers.enableAll();
    s.add(this.hemi);
    this.leafTex = leafTexture();
    this.ivyTex = ivyTexture();
  }

  /** Camera pose for a view given in a building's local frame (from `origin` there, if given). */
  viewFor(group, v, origin = null) {
    const pos = new THREE.Vector3(...v.pos);
    const target = new THREE.Vector3(...v.target);
    if (origin) {
      pos.add(origin);
      target.add(origin);
    }
    group.localToWorld(pos);
    group.localToWorld(target);
    const quat = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(pos, target, UP));
    quat.multiply(new THREE.Quaternion().setFromAxisAngle(Z, v.roll || 0));
    return { pos, quat, fov: v.fov };
  }

  // As World.buildSites: page i's building on the plaza's rim, facing its
  // middle; around it its painted planting, its reveal, its close-ups' props.
  buildSites() {
    const world = this;
    const { scene, mats, maskScene } = this;
    this.ivy = [];
    this.clear = [];
    this.plantings = [];
    const detailR = rng(20261118); // (World.buildDetails: one sequence over the pages, in order)
    const n = this.pages.length;
    this.pages.forEach((page, i) => {
      const id = page.id;
      const sc = page.scene;
      const spec = SPECS[id] || NO_SPEC;
      const a = -(i / n) * Math.PI * 2;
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
      // The site's own planting round each building (details.js), painted in the leaf tones.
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
        const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
        for (const [x0, x1, y, z, groups, per, len] of spec.ivy) {
          for (let g = 0; g < groups; g++) {
            const cx = x0 + rnd() * (x1 - x0);
            for (let k = 0; k < per; k++) {
              const p = toWorld(cx - 0.9 + rnd() * 1.8, y, z);
              this.ivy.push({ x: p.x, y, z: p.z, w: 1.0 + rnd() * 0.6, len: len[0] + rnd() * (len[1] - len[0]), heading: group.rotation.y });
            }
          }
        }
      }
      const view = this.viewFor(group, sc.view);
      this.clear.push([view.pos.x, view.pos.z, 3.2]);
      this.plantings.push({ ownTrees, extraTrees, grass: spec.grass.map((area) => ({ ...area, m })) });

      const site = { id, i, page, sc, group, building, view, activity: 0, texts: [], cluster: null, plane: null, ribbon: null, glowAt: null, glowR: 1.6, box: () => null, update: () => {}, setReveal: () => {} };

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
        this.lampSite = site;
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
        // The cone's box on screen: its rims' points.
        const rim = [];
        for (let k = 0; k < 24; k++) {
          const ang = (k / 24) * Math.PI * 2;
          for (const [y, rr] of [
            [top, r0],
            [0, r1],
          ])
            rim.push(new THREE.Vector3(at.x + Math.cos(ang) * rr, y, at.z + Math.sin(ang) * rr));
        }
        site.box = (out) => boxAround(rim, world.camera, world.post.size, out);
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
          const camera = world.camera;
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
          S.uRes.value.copy(world.post.size);
          // the line itself (post.js), as strong as the reveal
          const g = world.post.mat.uniforms;
          if (on && site.activity > 0.002 && world.quality.reveal) {
            g.uSplitOn.value = site.activity;
            g.uSplitO.value.copy(S.uOrigin.value);
            g.uSplitD.value.copy(S.uDir.value);
          }
        };
        // The revealed side's box on screen (as SplitDevice.screenBox).
        site.box = (out) => {
          if (!on) return null;
          const size = world.post.size;
          const asp = world.camera.aspect;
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

      // The site's own reveal devices (devices.js): their masks drawn into
      // the reveal mask here (no punch: the other time is drawn in the
      // device's box on screen).
      const holdDevice = (device) => {
        device.group.remove(device.punch);
        device.mask.traverse((o) => o.layers.set(0));
        const holder = new THREE.Group();
        holder.matrixAutoUpdate = false;
        holder.matrix.copy(group.matrixWorld);
        holder.add(device.group);
        maskScene.add(holder);
        return holder;
      };
      if (sc.device?.type === 'slide') {
        // four tiles sliding like a 15-puzzle on a grid before the cube, each showing the other time
        const device = new SlideDevice(mats.orange, sc.device);
        const holder = holdDevice(device);
        let t0 = 0;
        site.update = (t) => {
          const dt = Math.max(0, Math.min(0.1, t - t0));
          t0 = t;
          device.update(t, dt, U.uNight.value, site.activity);
          holder.updateMatrixWorld(true);
        };
        site.setReveal = (v) => device.setReveal(v);
        const half = sc.device.cell / 2;
        const corners = device.tiles.flatMap(() => [0, 1, 2, 3].map(() => new THREE.Vector3()));
        site.box = (out) => {
          device.tiles.forEach((tile, k) => {
            [
              [-half, -half],
              [half, -half],
              [-half, half],
              [half, half],
            ].forEach(([dx, dy], c) => corners[k * 4 + c].set(dx, dy, 0).applyMatrix4(tile.mask.matrixWorld));
          });
          return boxAround(corners, world.camera, world.post.size, out);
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
        // the lighthouse's beam, a wedge on the screen turning like a clock
        // hand; inside it the other time; its halo over the picture
        const device = new BeaconDevice(sc.device);
        device.group.remove(device.halo);
        scene.add(device.halo);
        const holder = holdDevice(device);
        let t0 = 0;
        site.glowAt = new THREE.Vector3(...sc.device.p).applyMatrix4(group.matrixWorld);
        site.glowR = 2.2;
        site.update = (t) => {
          const dt = Math.max(0, Math.min(0.1, t - t0));
          t0 = t;
          holder.updateMatrixWorld(true);
          device.update(t, dt, U.uNight.value, site.activity, world.camera);
          device.applyTime(U.uNight.value, world.quality.reveal ? site.activity : 0);
        };
        site.setReveal = (v) => device.setReveal(v * device.fade);
        site.box = (out) => (device.fade > 0.002 ? device.screenBox(world.post.size, out) : null);
      }
      if (sc.device?.type === 'ribbons') {
        // two wide ribbons of the other time waving through the park
        const device = new RibbonDevice(sc.device);
        const holder = holdDevice(device);
        let t0 = 0;
        site.update = (t) => {
          const dt = Math.max(0, Math.min(0.1, t - t0));
          t0 = t;
          device.update(t, dt, U.uNight.value, site.activity);
          holder.updateMatrixWorld(true);
        };
        site.setReveal = (v) => device.setReveal(v);
        const bound = new THREE.Box3();
        const corners = Array.from({ length: device.ribbons.length * 8 }, () => new THREE.Vector3());
        site.box = (out) => {
          device.ribbons.forEach((rb, j) => {
            bound.copy(rb.band.geometry.boundingBox);
            const mw = device.mask.children[j].matrixWorld;
            for (let k = 0; k < 8; k++) corners[j * 8 + k].set(k & 1 ? bound.max.x : bound.min.x, k & 2 ? bound.max.y : bound.min.y, k & 4 ? bound.max.z : bound.min.z).applyMatrix4(mw);
          });
          return boxAround(corners, world.camera, world.post.size, out);
        };
      }

      // the home page's paper plane (both sides of the paper, as on the site)
      if (sc.plane) {
        site.plane = new PaperPlane(sc.plane);
        site.plane.mesh.material = mats.paper;
        site.plane.mesh.userData.maskMaterial = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide });
        group.add(site.plane.mesh);
      }
      // A close-up's route on the ground (the way through the 问答 hedge maze)
      // and its hidden chest, as World.buildSites; there only at the close-up.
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
          // (its light through the site's tone curve, as the site's last pass gives it)
          const chest = createChest(mats, { toneExp: U.uToneExp });
          // (its wood and iron painted like the rest; the gold and gems keep their glow)
          chest.group.traverse((o) => {
            const mm = o.material;
            if (o.isMesh && mm?.isMeshStandardMaterial && mm.emissive.getHex() === 0) o.material = solidMaterial(mm.color.getHex());
          });
          const at = mazeChest();
          chest.group.position.set(at.x, 0.035, at.z);
          chest.group.rotation.y = at.rotY;
          chest.group.visible = false;
          group.add(chest.group);
          site.chests.push({ spot: card.spot, chest });
        }
      }
      this.sites.push(site);
    });
  }

  /** The far hills, the painted trees and shrubs, the grass, the ivy, the drifting leaves. */
  buildPlanting() {
    const scene = this.scene;
    // The far hills all round, but where the sea is (open to the horizon, as on the site).
    const seaSite = this.sites.find((s) => s.sc.sea);
    const toSea = seaSite ? seaSite.group.matrixWorld.clone().invert() : null;
    const v = new THREE.Vector3();
    scene.add(createHorizon((x, z) => !!toSea && inSea(v.set(x, 0, z).applyMatrix4(toSea).x, v.z)));

    this.ownFoliage = [];
    this.extraFoliage = [];
    this.grasses = [];
    this.plantings.forEach((p, k) => {
      if (p.ownTrees.length) this.ownFoliage.push(createFoliage(p.ownTrees, this.leafTex, this.mats.trunk));
      if (p.extraTrees.length) this.extraFoliage.push(createFoliage(p.extraTrees, this.leafTex, this.mats.trunk));
      if (p.grass.length) this.grasses.push(createGrass({ count: 10000, areas: p.grass, paveR: 43.5, clear: this.clear, seed: 7 + k }));
    });
    for (const f of [...this.ownFoliage, ...this.extraFoliage]) scene.add(f.group);
    for (const g of this.grasses) scene.add(g.mesh);
    // (shuffled, so the middle manner keeps an even half of the strands)
    const ivy = this.ivy;
    let s = 11;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let k = ivy.length - 1; k > 0; k--) {
      const j = Math.floor(rnd() * (k + 1));
      [ivy[k], ivy[j]] = [ivy[j], ivy[k]];
    }
    this.ivyMesh = createIvy(ivy, this.ivyTex);
    scene.add(this.ivyMesh);
    this.drift = createDrift(80);
    scene.add(this.drift);
  }

  // As World.updateSun: the sun swings with the camera's heading (behind it
  // and to one side), so every facade is lit; while the camera travels,
  // shadows sweep across the plaza like passing hours. Its height: the look's.
  buildSun() {
    const sun = (this.sun = new THREE.DirectionalLight(0xffffff, 1.4));
    sun.castShadow = true;
    Object.assign(sun.shadow.camera, { left: -66, right: 66, top: 60, bottom: -44, near: 1, far: 360 });
    sun.shadow.bias = -0.0004;
    // (a texel of the map is ~6 cm: a lip narrower than a couple of them, as
    // the 消遣 drum's 15 cm cornice, cast a shadow on the wall under it that
    // came and went texel by texel, a row of teeth; looked up 16 cm out from
    // the wall, such a lip no longer shades it)
    sun.shadow.normalBias = 0.16;
    sun.shadow.radius = 2.5;
    sun.shadow.mapSize.set(2048, 2048);
    sun.layers.enableAll(); // (the lettering's pass keeps the same lights: nothing re-set between passes)
    this.scene.add(sun, sun.target);
    this.lastSun = new THREE.Vector3();
    this.sunMoved = true;
  }

  buildPost() {
    const r = this.renderer;
    const size = this.renderSize(new THREE.Vector2());
    this.msaaSamples = this.lowPower ? 2 : 4;
    this.post = new Post(r, { samples: this.msaaSamples });
    this.post.setSize(size.x, size.y);
    this.post.collect(this.scene);
    this.scene.add(this.post.hold); // (unseen but in the reveal's pass: Post.hold)
    // The lettering, sharp, at the canvas's own resolution (renderText).
    const full = r.getDrawingBufferSize(new THREE.Vector2());
    this.textRT = new THREE.WebGLRenderTarget(full.x, full.y, { type: THREE.HalfFloatType, depthBuffer: false });
    this.post.mat.uniforms.tText.value = this.textRT.texture;
    // (nothing here is drawn over the titles after them: they never give way)
    const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    white.needsUpdate = true;
    CRISP.tSceneColor.value = white;
    CRISP.uViewRes.value.copy(full);
    CRISP.uNear.value = this.camera.near;
    CRISP.uFar.value = this.camera.far;
    this.linkTargets();
    // The reveal: the mask, and the other time of day in its box on screen.
    this.beam = {
      maskScene: this.maskScene,
      box: null,
      main: () => this.applyTime(this.night),
      other: () => this.applyTime(1 - this.night, true),
    };
  }

  /** The lettering reads the reveal mask and the scene's depth from the post's targets (re-made when MSAA changes). */
  linkTargets() {
    MASK.tMask.value = this.post.mask.texture;
    MASK.uMaskRes.value.copy(this.post.size);
    CRISP.tDepth.value = this.post.color.depthTexture;
  }

  /** The lettering (TEXT_LAYER), sharp at the canvas's resolution, into textRT; the post lays it over the picture. */
  renderText() {
    const r = this.renderer;
    r.getClearColor(this._clear);
    const alpha = r.getClearAlpha();
    r.setClearColor(0x000000, 0);
    r.setRenderTarget(this.textRT);
    r.clear();
    const layers = this.camera.layers.mask;
    this.camera.layers.set(TEXT_LAYER);
    r.render(this.scene, this.camera);
    this.camera.layers.mask = layers;
    r.setClearColor(this._clear, alpha);
  }

  async buildTypography() {
    const grounds = (page) => page.cards.flatMap((c) => c.spot?.ground?.items || []);
    const all = this.sites.flatMap(({ page, sc }) => [
      ...sc.texts,
      ...grounds(page),
      { t: sc.cluster.title, f: 'display' },
      { t: sc.cluster.of || '', f: isCJK(sc.cluster.of) ? 'cn' : 'display' },
      { t: sc.cluster.cn, f: 'cn' },
      { t: sc.cluster.caps, f: 'caps' },
      { t: sc.cluster.script, f: 'script' },
      { t: sc.cluster.decor || '', f: 'script' },
    ]);
    await loadFonts(all);
    const aniso = this.renderer.capabilities.getMaxAnisotropy();
    for (const site of this.sites) {
      const cluster = buildCluster(site.sc.cluster, aniso);
      cluster.blocks.forEach(crispA);
      site.group.add(cluster.group);
      site.cluster = cluster.group;
      site.texts.push(...cluster.blocks);
      for (const spec of site.sc.texts) {
        const block = crispA(new TextBlock(spec, aniso));
        block.mesh.renderOrder = 3; // (facade lettering first, under the rest)
        site.group.add(block.mesh);
        site.texts.push(block);
      }
      // Lettering laid flat on the ground round a card's close-up (spot.ground),
      // shown only while the camera is there, as on the site.
      for (const card of site.page.cards) {
        const g = card.spot?.ground;
        if (!g) continue;
        const holder = new THREE.Group();
        const blocks = g.items.map((it) => {
          const block = crispA(new TextBlock({ ...it, p: [it.at[0], 0, -it.at[1]], r: [-Math.PI / 2, 0, it.turn || 0] }, aniso));
          if (it.under) block.mesh.renderOrder = 5;
          holder.add(block.mesh);
          return block;
        });
        site.group.add(holder);
        site.grounds.push({ spot: card.spot, ground: g, group: holder, blocks, shown: 0 });
      }
    }
    this.fitClusters();
    this.post.collect(this.scene);
  }

  /**
   * As World.warmUp: behind the loading screen, everything any page will need
   * is got ready once (every shader compiled, every texture uploaded, each
   * page drawn from its own view by day and by night through the whole
   * chain), so no first-time GPU work lands in the middle of a flight. Then
   * the camera is put back.
   */
  warmUp() {
    const r = this.renderer;
    const keep = { mood: this.b.mood, aloof: U.uAloof.value, active: this.active, pos: this.basePos.clone(), quat: this.baseQuat.clone(), fov: this.baseFov, night: this.night, target: this.nightTarget };
    // (the busiest manner: every tree, all the grass and ivy)
    this.b.mood = 'paint';
    U.uAloof.value = 0;
    const hidden = [];
    this.scene.traverse((o) => {
      if (!o.visible) {
        hidden.push(o);
        o.visible = true;
      }
    });
    for (const s of this.sites) for (const t of s.texts) t.material.uniforms.uOpacity.value = 1;
    r.compile(this.scene, this.camera);
    r.compile(this.maskScene, this.camera);
    this.scene.traverse((o) => {
      for (const m of [].concat(o.material || [])) {
        for (const tex of [m.map, ...Object.values(m.uniforms || {}).map((u) => u.value)]) if (tex?.isTexture) r.initTexture(tex);
      }
    });
    hidden.forEach((o) => (o.visible = false));
    this.sites.forEach((s, k) => {
      this.jumpTo(k);
      for (const n of [0, 1]) {
        this.night = this.nightTarget = n;
        this.shadowDirty = true;
        this.update(1 / 60);
      }
    });
    this.b.mood = keep.mood;
    U.uAloof.value = keep.aloof;
    this.active = keep.active;
    this.basePos.copy(keep.pos);
    this.baseQuat.copy(keep.quat);
    this.baseFov = keep.fov;
    this.night = keep.night;
    this.nightTarget = keep.target;
    this.closeUp = null;
    this.sites.forEach((s) => (s.activity = 0));
  }

  /* ------------------------------ the camera ------------------------------- */

  /** Jump (no animation) to a page. */
  jumpTo(index) {
    const v = this.sites[index].view;
    this.active = index;
    this.basePos.copy(v.pos);
    this.baseQuat.copy(v.quat);
    this.baseFov = v.fov;
    this.flight = null;
    this.closeUp = null;
    this.sites.forEach((s, i) => (s.activity = i === index ? 1 : 0));
  }

  /** Fly the camera to a page. Resolves when the camera lands. */
  flyTo(index, duration = 2.8) {
    const to = this.sites[index].view;
    const from = { pos: this.basePos.clone(), quat: this.baseQuat.clone(), fov: this.baseFov };
    const mid = from.pos.clone().add(to.pos).multiplyScalar(0.5);
    const dist = from.pos.distanceTo(to.pos);
    mid.lerp(new THREE.Vector3(0, mid.y, 0), 0.25);
    mid.y += 5 + dist * 0.12;
    this.active = index;
    this.closeUp = null;
    return this.fly(from, to, mid, duration * (0.75 + Math.min(dist, 110) / 440));
  }

  fly(from, to, mid, duration) {
    if (this.flight) this.flight.resolve();
    return new Promise((resolve) => {
      this.flight = { from, to, mid, t: 0, duration, resolve };
    });
  }

  /** A card's close-up (its `spot` in pages.js), as World.flyToSpot. */
  flyToSpot(spot, duration = 3.4) {
    const c = this.closeUpFor(spot);
    const to = this.spotView(c);
    const from = { pos: this.basePos.clone(), quat: this.baseQuat.clone(), fov: this.baseFov };
    const mid = from.pos.clone().lerp(to.pos, 0.3);
    mid.y = to.pos.y + 4;
    const flight = this.fly(from, to, mid, duration);
    this.flight.carry = [0, 0.5, 1];
    this.flight.into = true; // (fitShadow: the spot's own shadow map comes in over the flight's end)
    return flight;
  }

  closeUpFor(spot) {
    const tall = this.camera.aspect < 0.9 && !!spot.portrait;
    const building = this.sites[this.active].building;
    const prev = this.closeUp?.spot === spot ? this.closeUp : null;
    const cabin = spot.ride ? (prev?.cabin ?? building.userData.wheel.nearest(spot.ride.start, this.time)) : -1;
    return (this.closeUp = { spot, tall, cabin, ride: !!spot.ride, last: null });
  }

  rideOrigin(c, out) {
    return c.ride ? this.sites[this.active].building.userData.wheel.cabinAt(c.cabin, this.time, out) : null;
  }

  spotView(c) {
    return this.viewFor(this.sites[this.active].group, c.tall ? c.spot.portrait : c.spot.view, this.rideOrigin(c, new THREE.Vector3()));
  }

  diveTarget(c) {
    const v = new THREE.Vector3(...c.spot.dive);
    if (c.ride) v.add(this.rideOrigin(c, new THREE.Vector3()));
    return this.sites[this.active].group.localToWorld(v);
  }

  /** At a ride's close-up the camera moves with its cabin (World.followRide). */
  followRide() {
    const c = this.closeUp;
    if (!c?.ride) return;
    const now = this.sites[this.active].group.localToWorld(this.rideOrigin(c, this._ride));
    const d = c.last ? this._v2.copy(now).sub(c.last) : this._v2.set(0, 0, 0);
    c.last = (c.last || new THREE.Vector3()).copy(now);
    const f = this.flight;
    if (!f) this.basePos.add(d);
    else if (f.carry) {
      f.from.pos.addScaledVector(d, f.carry[0]);
      f.mid.addScaledVector(d, f.carry[1]);
      f.to.pos.addScaledVector(d, f.carry[2]);
    }
  }

  diveEnd(c, from) {
    const target = this.diveTarget(c);
    const pos = c.spot.diveAt ? this.sites[this.active].group.localToWorld(new THREE.Vector3(...c.spot.diveAt)) : from.clone().sub(target).setLength(2.6).add(target);
    const quat = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(pos, target, UP));
    return { pos, quat };
  }

  /** Put the camera where dive() ends at a close-up (back from the card's site, to rise again). */
  placeAtDive(spot) {
    const c = this.closeUpFor(spot);
    const v = this.spotView(c);
    const end = this.diveEnd(c, v.pos);
    this.basePos.copy(end.pos);
    this.baseQuat.copy(end.quat);
    this.baseFov = v.fov - 6;
    this.flight = null;
    this.sites[this.active].activity = 0;
    for (const r of this.sites[this.active].routes) if (r.spot === spot) r.route.setProgress((r.t = 1));
  }

  /** From a close-up, drop towards its `dive` point (leaving for the card's site). */
  dive(duration = 1.5) {
    const c = this.closeUp;
    const from = { pos: this.basePos.clone(), quat: this.baseQuat.clone(), fov: this.baseFov };
    const { pos, quat } = this.diveEnd(c, from.pos);
    const to = { pos, quat, fov: this.baseFov - 6 };
    const mid = c.spot.diveVia ? this.sites[this.active].group.localToWorld(new THREE.Vector3(...c.spot.diveVia)) : from.pos.clone().lerp(pos, 0.5);
    const flight = this.fly(from, to, mid, duration);
    this.flight.carry = [1, 1, 1];
    return flight;
  }

  /** At a close-up with a route (spot.route), draw it on the ground over `duration` seconds. */
  drawRoute(duration = 1.2) {
    for (const r of this.sites[this.active].routes) {
      if (r.spot !== this.closeUp?.spot) continue;
      r.t = 0;
      r.speed = 1 / duration;
    }
  }

  /** Whether the screen point (CSS pixels) is on the close-up's chest; with `poke`, it opens (or shuts) too. */
  chestAt(x, y, poke = false) {
    const c = this.closeUp && this.sites[this.active].chests.find((ch) => ch.spot === this.closeUp.spot);
    if (!c) return false;
    this._ray ||= new THREE.Raycaster();
    this._ray.setFromCamera(new THREE.Vector2((x / window.innerWidth) * 2 - 1, -(y / window.innerHeight) * 2 + 1), this.camera);
    const on = this._ray.intersectObject(c.chest.hit, false).length > 0;
    if (on && poke) c.chest.toggle();
    return on;
  }

  /** 大辩题库's bin: open or shut its lid, if the page in view has one. */
  lid(open, instant = false) {
    this.sites[this.active]?.building.userData.bin?.set(open, instant);
  }

  /** 双人成行计时器's café (cafe.js): swing its hatch up or shut, if the page in view has it. */
  hatch(open, instant = false, delay = 0) {
    this.sites[this.active]?.building.userData.cafe?.set(open, instant, delay);
  }

  /**
   * 双人成行计时器's café screen as it is on the screen now (cafe.js face()):
   * its corners in CSS pixels (top left, top right, bottom right, bottom left)
   * and what its clocks show; null where this page has no café.
   */
  crewScreen() {
    const f = this.sites[this.active]?.building.userData.cafe?.face();
    if (!f) return null;
    const W = window.innerWidth;
    const H = window.innerHeight;
    const pts = f.corners.map((v) => {
      const p = v.project(this.camera);
      return { x: ((p.x + 1) / 2) * W, y: ((1 - p.y) / 2) * H };
    });
    return { pts, left: f.left, who: f.who };
  }

  /** Where a close-up's dive point is on the screen now, in CSS pixels. */
  diveOnScreen() {
    if (!this.closeUp) return null;
    const p = this.diveTarget(this.closeUp).project(this.camera);
    return { x: ((p.x + 1) / 2) * window.innerWidth, y: ((1 - p.y) / 2) * window.innerHeight };
  }

  /** Opening shot: start high above the plaza and descend into the page. */
  intro(index) {
    const v = this.sites[index].view;
    this.basePos.copy(v.pos).lerp(new THREE.Vector3(0, v.pos.y, 0), 0.55);
    this.basePos.y += 34;
    const look = new THREE.Matrix4().lookAt(this.basePos, this.sites[index].group.position.clone().setY(10), UP);
    this.baseQuat.setFromRotationMatrix(look);
    this.baseFov = v.fov + 8;
    this.sites.forEach((s) => (s.activity = 0));
    return this.flyTo(index, 3.6);
  }

  /** Views are composed for a landscape screen: on narrower ones keep about the same width in view. */
  adaptFov(fov) {
    const ref = 1.25;
    const aspect = this.camera.aspect;
    if (aspect >= ref) return fov;
    const half = Math.atan((Math.tan(THREE.MathUtils.degToRad(fov) / 2) * ref) / aspect);
    return Math.min(THREE.MathUtils.radToDeg(half * 2), 92);
  }

  setNight(isNight) {
    this.nightTarget = isNight ? 1 : 0;
  }

  get progress() {
    return this.flight ? this.flight.t : 1;
  }

  /* ---------------------------- size and quality --------------------------- */

  resize(fromWindow = true) {
    if (fromWindow && (window.devicePixelRatio || 1) !== this.dpr) {
      this.dpr = window.devicePixelRatio || 1;
      if (this.quality.scale === 'auto') this.pixelRatio = this.autoStartRatio;
      this.applyScale();
      return;
    }
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.fitClusters();
    const c = this.closeUp;
    if (c && !this.flight && (w / h < 0.9 && !!c.spot.portrait) !== c.tall) {
      c.tall = !c.tall;
      const v = this.spotView(c);
      this.basePos.copy(v.pos);
      this.baseQuat.copy(v.quat);
      this.baseFov = v.fov;
    }
    this.renderer.setSize(w, h, false);
    const size = this.renderSize(this._size);
    this.post.setSize(size.x, size.y, this.samples);
    this.linkTargets();
    const full = this.renderer.getDrawingBufferSize(CRISP.uViewRes.value);
    this.textRT.setSize(full.x, full.y);
  }

  get samples() {
    return this.quality.msaa ? this.msaaSamples : 0;
  }

  /** A title moves toward its portrait place, and shrinks, as the screen gets narrower (World.fitClusters). */
  fitClusters() {
    const t = 1 - THREE.MathUtils.smoothstep(this.camera.aspect, 0.62, 1.1);
    for (const site of this.sites) {
      const c = site.sc.cluster;
      if (!site.cluster) continue;
      const p = c.portrait;
      site.cluster.position.fromArray(c.p);
      site.cluster.scale.setScalar(1);
      if (!p || t <= 0) continue;
      site.cluster.position.lerp(this._v.fromArray(p.p), t);
      site.cluster.scale.setScalar(THREE.MathUtils.lerp(1, p.scale ?? 1, t));
    }
  }

  setPixelRatio(pr) {
    this.pixelRatio = pr;
    this.renderer.setPixelRatio(this.canvasRatio);
    this.resize(false);
    this.perf.settleUntil = performance.now() + 1500;
    this.perf.slow = 0;
    this.perf.fast = 0;
  }

  applyScale() {
    const s = this.quality.scale;
    const pr = s === 'auto' ? THREE.MathUtils.clamp(this.pixelRatio, this.minPixelRatio, this.maxPixelRatio) : this.maxPixelRatio * s;
    this.setPixelRatio(pr);
  }

  get scaleNow() {
    return this.pixelRatio / this.maxPixelRatio;
  }

  /**
   * The quality switches (perf.js QUALITY_DEFAULTS), as World.setQuality:
   * resolution, shadows, MSAA, the reveal, the streamer, 夜间光晕 (the
   * site's glow, Post.setBloom); 颗粒/暗角 the paper grain and vignette.
   */
  setQuality(patch = {}) {
    const q = Object.assign(this.quality, patch);
    this.perf.cost.clear(); // (each page's cost measured again)
    if ('scale' in patch) {
      if (q.scale === 'auto') this.pixelRatio = this.autoStartRatio;
      this.applyScale();
      this.note(q.scale === 'auto' ? '分辨率：自动' : `分辨率：固定 ${Math.round(q.scale * 100)}%`);
    }
    this.sun.castShadow = q.shadows;
    if (this.post.samples !== this.samples) {
      const size = this.renderSize(this._size);
      this.post.setSize(size.x, size.y, this.samples);
      this.linkTargets();
    }
    for (const site of this.sites) if (site.ribbon) site.ribbon.mesh.visible = q.ribbons;
    this.post.mat.uniforms.uPaper.value = q.grain ? 1 : 0;
    if (!q.reveal) this.post.clearMask();
    this.shadowDirty = true;
  }

  /** A line in the debug panel's log. */
  note(msg) {
    const p = this.perf;
    const t = p.started ? (performance.now() - p.started) / 1000 : 0;
    p.log.push({ t, msg });
    if (p.log.length > 8) p.log.shift();
  }

  /* ------------------------------ the frame -------------------------------- */

  /** The time of day for one pass (`inBeam`: seen through the reveal: its night keeps fewer clouds). */
  applyTime(n, inBeam = false) {
    const t = TONES[this.b.tone] || TONES.a;
    applyLook(t.day, t.night, n);
    U.uSunDir.value.copy(this.sunDir);
    if (inBeam) U.uLayer.value *= 1 - 0.65 * n;
  }

  updateCamera(dt) {
    this.followRide();
    const f = this.flight;
    if (f) {
      f.t = Math.min(1, f.t + dt / f.duration);
      const e = easeInOut(f.t);
      const p0 = f.from.pos;
      const p1 = f.to.pos;
      const k = 1 - e;
      this.basePos.set(
        k * k * p0.x + 2 * k * e * f.mid.x + e * e * p1.x,
        k * k * p0.y + 2 * k * e * f.mid.y + e * e * p1.y,
        k * k * p0.z + 2 * k * e * f.mid.z + e * e * p1.z,
      );
      this.baseQuat.slerpQuaternions(f.from.quat, f.to.quat, e);
      this.baseFov = THREE.MathUtils.lerp(f.from.fov, f.to.fov, e) + Math.sin(e * Math.PI) * 6;
      if (f.t >= 1) {
        this.flight = null;
        f.resolve();
      }
    }
    this.parallax.x = damp(this.parallax.x, this.pointer.x, 2.5, dt);
    this.parallax.y = damp(this.parallax.y, this.pointer.y, 2.5, dt);
    const sway = Math.sin(this.time * 0.25) * 0.004;
    const q = this._q.setFromEuler(this._euler.set(this.parallax.y * 0.022 + sway, -this.parallax.x * 0.035, 0, 'YXZ'));
    this.camera.position.copy(this.basePos);
    this.camera.position.y += Math.sin(this.time * 0.4) * 0.05;
    this.camera.quaternion.copy(this.baseQuat).multiply(q);
    this.camera.fov = this.adaptFov(this.baseFov);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
  }

  updateSun() {
    // In a flight the sun turns with the camera every other frame only, on
    // the frames the shadows are redrawn anyway (update): a redraw every
    // frame cost the flight more than a millisecond a frame on a slower GPU,
    // and the turn is too slow to see the steps.
    if (this.flight && this.frameNo % 2 === 1) {
      this.sunMoved = false;
      return;
    }
    const fwd = this._v.set(0, 0, -1).applyQuaternion(this.baseQuat);
    const yaw = Math.atan2(fwd.x, fwd.z) + Math.PI + 0.85;
    const elev = U.uElev.value;
    this.sunDir.set(Math.sin(yaw) * Math.cos(elev), Math.sin(elev), Math.cos(yaw) * Math.cos(elev));
    fwd.y = 0;
    fwd.normalize();
    const focus = this._v2.copy(this.basePos).addScaledVector(fwd, 28).setY(0);
    // (riding a cabin, the camera never stops: its centre moves in 2 m steps)
    if (this.closeUp?.ride) focus.set(Math.round(focus.x / 2) * 2, 0, Math.round(focus.z / 2) * 2);
    const fitted = this.fitShadow(focus);
    this.sun.position.copy(this.sunDir).multiplyScalar(180).add(focus);
    this.sun.target.position.copy(focus);
    this.sun.target.updateMatrixWorld();
    this.sunMoved = this.lastSun.distanceToSquared(this.sun.position) > 1e-8 || fitted;
    this.lastSun.copy(this.sun.position);
    U.uSunDir.value.copy(this.sunDir);
  }

  /**
   * One shadow map spans the plaza: a texel of it is ~6 cm (13 cm at the
   * lower qualities). Up close, under a roof, where the sun comes in low
   * across the faces, its steps show along every shadow's edge as a row of
   * teeth (双人成行计时器's café). A close-up that says so (spot.shadow:
   * { at, r }, in its building's frame) has the map drawn over a box r metres
   * either side of `at` instead, a few times finer; what lies outside it (far
   * below, far off) goes unshadowed meanwhile. Flying in, the map closes in
   * over the flight's end; flying off, it opens out again over its start.
   * Its `grain` (a direction, as `at`) lines the map's rows up with the
   * edges that run that way: the edge of a shadow they cast then falls along
   * a row of texels, straight, where across the rows it steps.
   * The map's four samples (paint.js) close up too: 2.5 texels apart they
   * leave a gap in the middle, where across an edge the shadow stays at one
   * half, lightAmount's threshold, and every step of the map showed through
   * on edges running across the grain (the jamb's face); one texel apart,
   * they blend into one smooth ramp, and the steps wash out of it.
   * Moves `focus` (the map's middle); says whether the map changed.
   */
  fitShadow(focus) {
    const fit = this.shadowFit;
    const sh = this.closeUp?.spot.shadow;
    const f = this.flight;
    const up = this.sun.shadow.camera.up;
    let k;
    if (sh) {
      const g = this.sites[this.active].group;
      g.localToWorld(fit.at.set(...sh.at));
      fit.r = sh.r;
      k = f?.into ? THREE.MathUtils.smoothstep(f.t, 0.6, 1) : 1;
      // (the shadow camera's x = up × its z, the sun's direction: up = sun × grain lays x along the grain)
      if (sh.grain && k > 0) {
        const was = this._up.copy(up);
        up.copy(this.sunDir).cross(this._grain.set(...sh.grain).transformDirection(g.matrixWorld)).normalize();
        if (was.distanceToSquared(up) > 1e-10) this.shadowDirty = true;
      }
    } else k = f ? Math.min(fit.k, 1 - THREE.MathUtils.smoothstep(f.t, 0, 0.3)) : 0;
    if (!(sh?.grain && k > 0) && up.y !== 1) up.set(0, 1, 0);
    const changed = k !== fit.k;
    fit.k = k;
    if (k > 0) focus.lerp(fit.at, k);
    if (!changed) return false;
    const lerp = THREE.MathUtils.lerp;
    const cam = this.sun.shadow.camera;
    Object.assign(cam, { left: lerp(-66, -fit.r, k), right: lerp(66, fit.r, k), top: lerp(60, fit.r, k), bottom: lerp(-44, -fit.r, k) });
    cam.updateProjectionMatrix();
    this.sun.shadow.radius = lerp(2.5, 1, k);
    return true;
  }

  /** Frames a second to render (World.fpsTarget). */
  get fpsTarget() {
    const cap = this.quality.fpsCap;
    if (cap !== 'auto') return cap || 0;
    const hz = this.perf.refreshHz;
    if (!hz || hz <= 100) return 0;
    return hz / Math.floor(hz / 55);
  }

  trackRaw(ms) {
    const r = this.perf.raw;
    r.push(ms);
    if (r.length > 240) r.shift();
  }

  /** After each rendered frame: one-second statistics, and in "auto" the resolution (World.trackFrame). */
  trackFrame(ms) {
    const p = this.perf;
    const now = performance.now();
    const gpu = this.gpu.take();
    p.history.push(ms);
    if (p.history.length > 180) p.history.shift();
    for (const g of gpu) {
      p.gpuHistory.push(g);
      if (p.gpuHistory.length > 180) p.gpuHistory.shift();
    }
    if (!p.started) {
      p.started = now;
      p.winStart = now;
      p.settleUntil = now + 2500;
    }
    if (document.hidden || ms > 250) {
      p.win.length = 0;
      p.gpuWin.length = 0;
      p.winStart = now;
      return;
    }
    p.win.push(ms);
    p.gpuWin.push(...gpu);
    if (now - p.winStart < 1000 || p.win.length < 20) return;
    const win = p.win.slice().sort((a, b) => a - b);
    const sum = win.reduce((a, b) => a + b, 0);
    p.fps = (win.length * 1000) / sum;
    p.frameMs = sum / win.length;
    p.worstMs = win[win.length - 1];
    const median = win[win.length >> 1];
    // (the share of frames that came a refresh or more late: adapt)
    const beat = 1000 / Math.min(60, this.fpsTarget || 60);
    p.late = win.filter((ms) => ms > beat * 1.15).length / win.length;
    const gpuAvg = p.gpuWin.length ? p.gpuWin.reduce((a, b) => a + b, 0) / p.gpuWin.length : null;
    if (gpuAvg !== null) p.gpuMs = gpuAvg;
    const raw = p.raw.slice().sort((a, b) => a - b);
    if (raw.length > 30) p.refreshHz = 1000 / raw[Math.floor(raw.length * 0.1)];
    p.win.length = 0;
    p.gpuWin.length = 0;
    p.winStart = now;
    if (this.quality.scale === 'auto' && now > p.settleUntil) this.adapt(median, gpuAvg, now, !!this.flight);
  }

  /** "auto": the best picture unless it plainly can't keep up (World.adapt). */
  adapt(median, gpu, now, flying = false) {
    const p = this.perf;
    const budget = 1000 / Math.min(60, this.fpsTarget || 60);
    const mean = p.frameMs;
    const top = p.ceiling && now - p.ceilingAt < 20000 ? Math.min(this.maxPixelRatio, p.ceiling * 0.95) : this.maxPixelRatio;
    const tooSlow = () => {
      p.ceiling = this.pixelRatio;
      p.ceilingAt = now;
    };
    let next = this.pixelRatio;
    let why = '';
    if (gpu !== null) {
      const step = Math.min(1.15, top / this.pixelRatio);
      // Late: more than one frame in four a refresh or more late (the motion
      // stutters), though the GPU's timer reads under the budget: it times the
      // 3D only, not the browser putting the page together over it, and on a
      // slower GPU (2026-12-05, the owner's: the 3D 15 to 17 ms a frame at 55
      // a second on a 165 Hz screen, a third of the frames late, some pages
      // all) that was the difference. Lowered all the same while the 3D is
      // most of the frame (not a busy main thread: no help from a lower
      // resolution there).
      const late = p.late > 0.25 && gpu > budget * 0.6;
      p.slow = (gpu > budget * 1.15 && mean > budget * 1.33) || late ? p.slow + 1 : 0;
      // Each page's 3D costs its own (the 关于 page about half the home
      // page's): raised on a light page, the next flight to a heavy one and
      // its landing came late, and it was lowered there, raised again on the
      // light one…; so raised only as far as the heaviest page lately seen
      // (its last window, per resolution²: the pixels' share) would still keep up.
      p.cost.set(this.active, gpu / this.pixelRatio ** 2);
      const heaviest = Math.max(...p.cost.values()) * this.pixelRatio ** 2;
      p.fast = step > 1.01 && heaviest * step * step < budget * 0.85 && p.late < 0.08 ? p.fast + 1 : 0;
      if (p.slow >= 3) {
        next = this.pixelRatio * THREE.MathUtils.clamp(gpu > budget ? Math.sqrt((budget * 0.9) / gpu) : 0.9, 0.8, 0.93);
        why = `GPU 每帧 ${gpu.toFixed(1)} ms，平均 ${(1000 / mean).toFixed(0)} fps，${Math.round(p.late * 100)}% 的帧晚到`;
        tooSlow();
      } else if (p.fast >= 3) {
        next = this.pixelRatio * step;
        why = `GPU 每帧 ${gpu.toFixed(1)} ms，有余量`;
      }
    } else {
      p.slow = mean > Math.max(24, budget * 1.4) ? p.slow + 1 : 0;
      p.fast = mean < budget * 1.15 ? p.fast + 1 : 0;
      if (p.slow >= 3) {
        next = this.pixelRatio * 0.88;
        why = `平均帧间隔 ${mean.toFixed(1)} ms`;
        tooSlow();
      } else if (p.fast >= 10 && top > this.pixelRatio * 1.03) {
        next = Math.min(top, this.pixelRatio * 1.1);
        why = `帧间隔 ${median.toFixed(1)} ms，试着调高`;
      }
    }
    next = THREE.MathUtils.clamp(next, this.minPixelRatio, this.maxPixelRatio);
    // (never in a flight: every target made anew, a frame lost mid-way and
    // the picture's sharpness changing as it goes; the next window decides)
    if (flying) return;
    if (Math.abs(next - this.pixelRatio) < 0.03) return;
    this.note(`自动分辨率 ${this.pixelRatio.toFixed(2)} → ${next.toFixed(2)}（${why}）`);
    this.setPixelRatio(next);
  }

  update(dt) {
    const r = this.renderer;
    r.info.reset();
    this.time += dt;
    const t = this.time;
    U.uTime.value = t;
    this.night = damp(this.night, this.nightTarget, 2.2, dt);
    if (Math.abs(this.night - this.nightTarget) < 0.001) this.night = this.nightTarget;
    const n = this.night;
    const q = this.quality;
    const reveal = q.reveal;

    // the manner eases over; with it how much grass, ivy and drift there is
    const mood = MOODS[this.b.mood] ?? 0.5;
    const a = U.uAloof;
    if (a.value !== mood) a.value = mood > a.value ? Math.min(mood, a.value + dt / 1.2) : Math.max(mood, a.value - dt / 1.2);
    const busy = 1 - a.value;
    const d = DETAIL[this.b.detail] || DETAIL.high;
    for (const f of this.extraFoliage) f.group.visible = a.value < 0.75;
    for (const g of this.grasses) {
      g.mesh.geometry.instanceCount = Math.round(g.count * d.grass * busy);
      g.mesh.visible = busy > 0.01;
    }
    this.ivyMesh.geometry.instanceCount = Math.round(this.ivy.length * busy);
    this.drift.geometry.instanceCount = Math.round(this.drift.userData.count * busy);
    this.ivyMesh.visible = this.drift.visible = busy > 0.01;
    U.uWind.value = 1 - 0.7 * a.value;

    // the time of day; the site's glow round the lights by night, and while
    // the light changes a soft haze over the bright parts (Post.setBloom)
    this.applyTime(n);
    U.uToneExp.value = THREE.MathUtils.lerp(1.08, 1.05, n); // (the site's exposure)
    this.post.setBloom(n, q.bloom);

    this.updateCamera(dt);
    this.updateSun();
    const camera = this.camera;
    this.sky.position.copy(camera.position);
    this.clouds.mesh.visible = U.uPuffs.value > 0.01;
    if (this.clouds.mesh.visible) this.clouds.sort(camera);
    // the leaves drift round the camera's place
    const box = this.drift.material.uniforms;
    tmpV.set(0, 0, -1).applyQuaternion(this.baseQuat).setY(0).normalize().multiplyScalar(20).add(this.basePos);
    box.uBox0.value.set(tmpV.x - 35, 0, tmpV.z - 20);
    box.uBox1.value.set(tmpV.x + 35, 24, tmpV.z + 20);

    // each site: its titles and reveal come in once the camera is nearly there
    const p = this.progress;
    const post = this.post;
    post.mat.uniforms.uSplitOn.value = 0;
    let lead = this.sites[0];
    this.sites.forEach((s, i) => {
      // (at a card's close-up the page's titles and reveal stand down)
      const on = i === this.active && p > 0.62 && !this.closeUp ? 1 : 0;
      s.activity = damp(s.activity, on, on ? 2.6 : 5, dt);
      if (s.activity > lead.activity) lead = s;
      // (the site's one spotlight: in the home page's lamp, while that page is in)
      if (s === this.lampSite && this.spotA) U.uSpotA.value.copy(this.spotA).multiplyScalar(s.activity);
      s.plane?.update(t);
      if (q.ribbons) s.ribbon?.update(t + i * 3.1);
      if (s.building.userData.animate?.(t, dt, U.uNight.value, i === this.active)) this.shadowDirty = true;
      s.update(t);
      s.setReveal(reveal ? s.activity : 0);
      // (a close-up that looks at the building's own lettering keeps it lit: the 问答 door's sign)
      const keep = i === this.active && this.closeUp?.spot.keepTexts;
      s.texts.forEach((b, k) => b.update(n, keep ? 1 : THREE.MathUtils.clamp(s.activity * 1.6 - k * 0.12, 0, 1)));
      // its close-ups' route, chest and ground lettering
      for (const rt of s.routes) {
        if (this.closeUp?.spot !== rt.spot) rt.speed = rt.t = 0;
        else if (rt.speed) rt.t = Math.min(1, rt.t + dt * rt.speed);
        const e = rt.t < 0.5 ? 2 * rt.t * rt.t : 1 - (-2 * rt.t + 2) ** 2 / 2;
        rt.route.setProgress(e);
      }
      for (const c of s.chests) {
        const here = this.closeUp?.spot === c.spot;
        if (!here && c.chest.group.visible) c.chest.reset();
        c.chest.group.visible = here;
        if (!here) continue;
        const px = post.size.y / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
        if (c.chest.update(dt, t, U.uNight.value, px)) this.shadowDirty = true;
      }
      for (const gr of s.grounds) {
        const here = this.closeUp?.spot === gr.spot ? 1 : 0;
        gr.shown = damp(gr.shown, here, here ? 1.1 : 3.5, dt);
        const tall = (here ? this.closeUp.tall : camera.aspect < 0.9) && gr.ground.portrait;
        const v = tall || gr.ground;
        gr.group.position.set(v.p[0], 0.05, v.p[1]);
        gr.group.rotation.y = v.r || 0;
        gr.group.scale.setScalar(v.scale || 1);
        gr.blocks.forEach((b, k) => {
          const it = gr.ground.items[k];
          const hide = tall && it.portrait === false;
          b.update(n, hide ? 0 : THREE.MathUtils.clamp(gr.shown * 1.8 - k * 0.12, 0, 1) * (it.alpha ?? 1));
        });
      }
    });
    // the mast's beacon blinks, as on the site (its building sets `on`)
    this.mats.beacon.uniforms.uOn.value = this.mats.beacon.userData.on === 0 ? 0.05 : 1;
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
        const k = lead === this.lampSite ? (reveal ? 0.5 + 0.5 * Math.max(n, U.uNight.value * 0.6) : U.uNight.value * 0.9) : reveal ? 0.25 + 0.7 * n : 0;
        g.uGlowK.value = k * lead.activity;
      }
    }
    // the shadows: redrawn when the sun or a caster moves, else every other frame (the trees sway)
    const even = this.frameNo++ % 2 === 0;
    if (this.sunMoved || this.shadowDirty || even) {
      r.shadowMap.needsUpdate = true;
      this.shadowDirty = false;
    }
    this.gpu.begin();
    this.beam.box = reveal && lead.activity > 0.002 ? lead.box(this.revealBox) : null;
    post.render(this.scene, camera, this.beam, () => this.renderText());
    // drawn over the finished frame: the poems' letters (poemink.js)
    for (const o of this.overlays) o.render(r, n);
    this.gpu.end();
    const info = r.info.render;
    this.perf.calls = info.calls;
    this.perf.triangles = info.triangles;
  }
}
