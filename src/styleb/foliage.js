import './cm.js';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { U, PAINT_GLSL, litMaterial } from './paint.js';
import { rng } from './textures.js';

/*
 * Brush-stroke trees: each canopy is a few clumps, each clump a few dozen
 * camera-facing cards cut out of a painted leaf cluster. The cards are lit
 * as if they lay on the canopy's (and the clump's) round surface, so the
 * tree breaks into a handful of flat tones: a yellow-green crown, mid greens,
 * a cool blue-green underside, like the masses of a painted background.
 */

// The card in view space, turned by its own angle; `side` = 1 in the colour
// pass, so wind and billboard match between the passes.
const CARD_GLSL = /* glsl */ `
attribute vec3 iPos;
attribute vec3 iClump;
attribute vec4 iCanopy; // centre xyz, radius
attribute vec4 iData;   // size, rotation, shade, unused
uniform float uTime;
uniform float uWind;
vec3 cardCenter() {
  vec3 c = iPos;
  float h = max(c.y - iCanopy.y + iCanopy.w, 0.0) / (2.0 * iCanopy.w);
  float ph = iCanopy.x * 0.37 + iCanopy.z * 0.21;
  c.x += (sin(uTime * 1.3 + ph + c.y * 0.35) * 0.18 + sin(uTime * 2.9 + c.x) * 0.05) * h * uWind;
  c.z += cos(uTime * 1.1 + ph + c.x * 0.3) * 0.12 * h * uWind;
  return c;
}
vec2 cardCorner() {
  float cr = cos(iData.y), sr = sin(iData.y);
  return mat2(cr, -sr, sr, cr) * position.xy * iData.x;
}
`;

const FOLIAGE_VERT = /* glsl */ `
#include <common>
#include <shadowmap_pars_vertex>
${CARD_GLSL}
varying vec2 vUv;
varying vec3 vN;
varying vec3 vWorldPos;
varying float vShade;
varying float vInner;
void main() {
  vec3 c = cardCenter();
  vec2 q = cardCorner();
  vec4 mvPosition = viewMatrix * vec4(c, 1.0);
  mvPosition.xy += q;
  gl_Position = projectionMatrix * mvPosition;
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec4 worldPosition = vec4(c + right * q.x + up * q.y, 1.0);
  vWorldPos = worldPosition.xyz;
  vec3 nC = (c - iCanopy.xyz) / iCanopy.w;
  vec3 nK = normalize(c - iClump);
  vN = normalize(nC * 0.7 + nK * 0.45 + vec3(0.0, 0.25, 0.0));
  vInner = clamp(length(nC), 0.0, 1.0);
  vShade = iData.z;
  vUv = uv;
  vec3 transformedNormal = (viewMatrix * vec4(vN, 0.0)).xyz;
  #include <shadowmap_vertex>
}
`;

const FOLIAGE_FRAG = /* glsl */ `
#include <common>
#include <packing>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
${PAINT_GLSL}
uniform sampler2D uLeafTex;
uniform vec3 uLeaf[5];
varying vec2 vUv;
varying vec3 vN;
varying vec3 vWorldPos;
varying float vShade;
varying float vInner;
void main() {
  vec4 t = texture2D(uLeafTex, vUv);
  if (t.a < 0.25) discard;
  float sh = getShadowMask();
  float ndl = dot(vN, uSunDir);
  float v = ndl * 0.5 + 0.5;
  v += (t.r - 0.75) * 0.42;       // each leaf its own shade
  v += (t.g - 0.5) * 0.12;        // the clump's rim catches the light
  v += (vShade - 0.5) * 0.12;
  v -= (1.0 - vInner) * 0.32;     // deep in the crown it's dark
  v = min(v, mix(0.3, 1.0, mix(1.0, smoothstep(0.35, 0.65, sh), uShadowK)));
  // flat tones with narrow steps: painted patches, not a gradient
  vec3 col = uLeaf[0];
  col = mix(col, uLeaf[1], smoothstep(0.26, 0.29, v));
  col = mix(col, uLeaf[2], smoothstep(0.42, 0.45, v));
  col = mix(col, uLeaf[3], smoothstep(0.58, 0.61, v));
  col = mix(col, uLeaf[4], smoothstep(0.8, 0.83, v));
  col = mix(col, vec3(dot(col, vec3(0.299, 0.587, 0.114))) * vec3(0.96, 1.0, 1.0), 0.35 * uAloof);
  col += (col + 0.08) * lampLight(vWorldPos, vN, vec3(t.r, 0.5, 0.5)) * 1.2;
  col = aerial(col, vWorldPos);
  gl_FragColor = vec4(col, smoothstep(0.3, 0.6, t.a));
}
`;

// Normal pass (outlines): leaves write "no ink here" (alpha 0.5).
const MASK_VERT = /* glsl */ `
${CARD_GLSL}
varying vec2 vUv;
void main() {
  vec4 mv = viewMatrix * vec4(cardCenter(), 1.0);
  mv.xy += cardCorner();
  gl_Position = projectionMatrix * mv;
  vUv = uv;
}
`;
const MASK_FRAG = /* glsl */ `
uniform sampler2D uLeafTex;
varying vec2 vUv;
void main() {
  if (texture2D(uLeafTex, vUv).a < 0.5) discard;
  gl_FragColor = vec4(0.5, 0.5, 1.0, 0.5);
}
`;

/** Shadow caster: the same cards, facing the sun. */
function depthMaterial(leafTex) {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: leafTex, alphaTest: 0.5 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uTime: U.uTime, uWind: U.uWind });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${CARD_GLSL}`)
      .replace(
        '#include <project_vertex>',
        `vec4 mvPosition = viewMatrix * vec4(cardCenter(), 1.0);
         mvPosition.xy += cardCorner() * 1.1;
         gl_Position = projectionMatrix * mvPosition;`,
      );
  };
  m.customProgramCacheKey = () => 'styleb-card-depth';
  return m;
}

/**
 * Trees and shrubs: [{ x, z, trunk, r, squash, clumps, cards, seed }]
 * trunk = height of the trunk below the crown; r = crown radius.
 */
export function createFoliage(specs, leafTex, trunkMat, { density = 1 } = {}) {
  const cards = [];
  const trunks = [];
  for (const s of specs) {
    const r = rng(s.seed ?? 1);
    const squash = s.squash ?? 0.8;
    const base = s.y ?? 0; // (a tree in a raised garden stands on its bed)
    const cy = base + s.trunk + s.r * squash;
    const canopy = [s.x, cy, s.z, s.r];
    const nClumps = s.clumps ?? Math.round(6 + s.r * 1.4);
    for (let k = 0; k < nClumps; k++) {
      // clumps sit toward the crown's surface, more of them on top
      const th = r() * Math.PI * 2;
      const ph = Math.acos(1 - r() * 1.6);
      const d = s.r * (0.45 + r() * 0.4);
      const kx = s.x + Math.cos(th) * Math.sin(ph) * d;
      const ky = cy + Math.cos(ph) * d * squash;
      const kz = s.z + Math.sin(th) * Math.sin(ph) * d;
      const kr = s.r * (0.38 + r() * 0.2);
      const n = Math.round((s.cards ?? 34) * density * (0.8 + r() * 0.4));
      for (let i = 0; i < n; i++) {
        const a = r() * Math.PI * 2;
        const b = Math.acos(r() * 2 - 1);
        const rr = kr * Math.pow(r(), 0.45);
        const x = kx + Math.cos(a) * Math.sin(b) * rr;
        const y = ky + Math.cos(b) * rr * 0.85;
        const z = kz + Math.sin(a) * Math.sin(b) * rr;
        if (y < base + 0.15) continue;
        cards.push([x, y, z, kx, ky, kz, ...canopy, kr * (0.9 + r() * 0.6), r() * 6.28, r(), 0]);
      }
    }
    if (s.trunk > 0.6) {
      const t = new THREE.CylinderGeometry(s.r * 0.05, s.r * 0.085, s.trunk + s.r * 0.6, 9);
      t.translate(s.x, base + (s.trunk + s.r * 0.6) / 2, s.z);
      trunks.push(t);
      // two or three limbs reaching into the crown
      for (let j = 0; j < 3; j++) {
        const L = s.r * (0.6 + r() * 0.3);
        const limb = new THREE.CylinderGeometry(s.r * 0.02, s.r * 0.04, L, 6);
        limb.translate(0, L / 2, 0);
        limb.rotateZ((r() - 0.5) * 1.6);
        limb.rotateY(r() * 6.28);
        limb.translate(s.x, base + s.trunk * (0.75 + r() * 0.2), s.z);
        trunks.push(limb);
      }
    }
  }
  // (shuffled, so a lower quality can draw the first part of the list and
  // thin every crown evenly)
  const sr = rng(99);
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(sr() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  const quad = new THREE.PlaneGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index;
  geo.setAttribute('position', quad.getAttribute('position'));
  geo.setAttribute('uv', quad.getAttribute('uv'));
  const attr = (k, size, pick) => {
    const arr = new Float32Array(cards.length * size);
    cards.forEach((c, i) => arr.set(pick(c), i * size));
    geo.setAttribute(k, new THREE.InstancedBufferAttribute(arr, size));
  };
  attr('iPos', 3, (c) => c.slice(0, 3));
  attr('iClump', 3, (c) => c.slice(3, 6));
  attr('iCanopy', 4, (c) => c.slice(6, 10));
  attr('iData', 4, (c) => c.slice(10, 14));
  geo.instanceCount = cards.length;
  // (round all the cards, with room for the largest and for the sway)
  const box = new THREE.Box3();
  let size = 0;
  for (const c of cards) {
    box.expandByPoint(new THREE.Vector3(c[0], c[1], c[2]));
    size = Math.max(size, c[10]);
  }
  geo.boundingSphere = box.isEmpty() ? new THREE.Sphere(new THREE.Vector3(), 1) : box.getBoundingSphere(new THREE.Sphere());
  geo.boundingSphere.radius += size + 1;

  const mat = litMaterial({
    vertexShader: FOLIAGE_VERT,
    fragmentShader: FOLIAGE_FRAG,
    uniforms: { uLeafTex: { value: leafTex } },
    alphaToCoverage: true,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.customDepthMaterial = depthMaterial(leafTex);
  mesh.userData.maskMaterial = new THREE.ShaderMaterial({
    vertexShader: MASK_VERT,
    fragmentShader: MASK_FRAG,
    uniforms: { uTime: U.uTime, uWind: U.uWind, uLeafTex: { value: leafTex } },
  });

  const group = new THREE.Group();
  group.add(mesh);
  if (trunks.length) {
    const tm = new THREE.Mesh(mergeGeometries(trunks), trunkMat);
    tm.castShadow = tm.receiveShadow = true;
    group.add(tm);
  }
  return { group, count: cards.length, mesh };
}

/* ------------------------------- hanging ivy ------------------------------ */

const IVY_VERT = /* glsl */ `
#include <common>
#include <shadowmap_pars_vertex>
attribute vec4 iTop;  // x, y, z of the top edge's middle, width
attribute vec4 iInfo; // length, facing (the wall's outward heading, rad: 0 = +z), seed, unused
uniform float uTime;
uniform float uWind;
varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vN;
varying float vSeed;
void main() {
  float w = iTop.w, L = iInfo.x;
  vec3 n = vec3(sin(iInfo.y), 0.0, cos(iInfo.y));
  vec3 along = vec3(n.z, 0.0, -n.x);
  float down = 1.0 - uv.y; // 0 at the top
  vec3 p = iTop.xyz + along * position.x * w - vec3(0.0, down * L, 0.0);
  // the loose ends lift off the wall and sway
  p += n * (0.05 + down * down * 0.35);
  p += along * sin(uTime * 1.4 + iInfo.z * 20.0 + down * 2.0) * 0.12 * down * down * uWind;
  vec4 worldPosition = vec4(p, 1.0);
  vec4 mvPosition = viewMatrix * worldPosition;
  gl_Position = projectionMatrix * mvPosition;
  vUv = vec2(uv.x, 1.0 - (1.0 - uv.y) * L / 9.0);
  vWorldPos = p;
  vN = n;
  vSeed = iInfo.z;
  vec3 transformedNormal = (viewMatrix * vec4(n, 0.0)).xyz;
  #include <shadowmap_vertex>
}
`;

const IVY_FRAG = /* glsl */ `
#include <common>
#include <packing>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
${PAINT_GLSL}
uniform sampler2D uIvyTex;
uniform vec3 uLeaf[5];
varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vN;
varying float vSeed;
void main() {
  if (vUv.y < 0.0) discard;
  vec4 t = texture2D(uIvyTex, vec2((floor(vSeed * 4.0) + vUv.x) * 0.25, vUv.y));
  if (t.a < 0.25) discard;
  float sh = getShadowMask();
  float v = 0.52 + dot(vN, uSunDir) * 0.25 + (t.r - 0.7) * 0.5;
  v = min(v, mix(0.3, 1.0, mix(1.0, smoothstep(0.35, 0.65, sh), uShadowK)));
  vec3 col = mix(uLeaf[1], uLeaf[2], smoothstep(0.3, 0.33, v));
  col = mix(col, uLeaf[3], smoothstep(0.52, 0.55, v));
  col = mix(col, uLeaf[4], smoothstep(0.78, 0.81, v));
  col = aerial(col, vWorldPos);
  gl_FragColor = vec4(col, smoothstep(0.3, 0.6, t.a));
}
`;

/** Strands of ivy hanging down walls: [{ x, y, z, w, len, heading (the wall's outward heading, rad) }]. */
export function createIvy(strands, ivyTex) {
  const quad = new THREE.PlaneGeometry(1, 1, 1, 8);
  quad.translate(0, 0.5, 0);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index;
  geo.setAttribute('position', quad.getAttribute('position'));
  geo.setAttribute('uv', quad.getAttribute('uv'));
  const top = new Float32Array(strands.length * 4);
  const info = new Float32Array(strands.length * 4);
  strands.forEach((s, i) => {
    top.set([s.x, s.y, s.z, s.w], i * 4);
    info.set([s.len, s.heading ?? 0, (i * 0.618 + 0.1) % 1, 0], i * 4);
  });
  geo.setAttribute('iTop', new THREE.InstancedBufferAttribute(top, 4));
  geo.setAttribute('iInfo', new THREE.InstancedBufferAttribute(info, 4));
  geo.instanceCount = strands.length;
  const mat = litMaterial({ vertexShader: IVY_VERT, fragmentShader: IVY_FRAG, uniforms: { uIvyTex: { value: ivyTex } }, side: THREE.DoubleSide, alphaToCoverage: true });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.userData.maskMaterial = new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      attribute vec4 iTop; attribute vec4 iInfo; uniform float uTime; uniform float uWind; varying vec2 vUv; varying float vSeed;
      void main() {
        vec3 n = vec3(sin(iInfo.y), 0.0, cos(iInfo.y));
        vec3 along = vec3(n.z, 0.0, -n.x);
        float down = 1.0 - uv.y;
        vec3 p = iTop.xyz + along * position.x * iTop.w - vec3(0.0, down * iInfo.x, 0.0);
        p += n * (0.05 + down * down * 0.35);
        p += along * sin(uTime * 1.4 + iInfo.z * 20.0 + down * 2.0) * 0.12 * down * down * uWind;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        vUv = vec2(uv.x, 1.0 - (1.0 - uv.y) * iInfo.x / 9.0);
        vSeed = iInfo.z;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uIvyTex; varying vec2 vUv; varying float vSeed;
      void main() { if (vUv.y < 0.0 || texture2D(uIvyTex, vec2((floor(vSeed * 4.0) + vUv.x) * 0.25, vUv.y)).a < 0.5) discard; gl_FragColor = vec4(0.5, 0.5, 1.0, 0.5); }`,
    uniforms: { uTime: U.uTime, uWind: U.uWind, uIvyTex: { value: ivyTex } },
    side: THREE.DoubleSide,
  });
  return mesh;
}

/* ------------------------------ drifting leaves ----------------------------- */

const DRIFT_VERT = /* glsl */ `
attribute vec4 iSeed; // x, z (as parts of the box), phase, size
uniform float uTime;
uniform float uWind;
uniform vec3 uBox0;
uniform vec3 uBox1;
varying vec2 vUv;
varying float vTone;
void main() {
  float t = uTime * (0.55 + iSeed.z * 0.3) + iSeed.z * 40.0;
  vec3 size = uBox1 - uBox0;
  // falling, and carried along by the wind; wrapped round inside the box
  float x = fract(iSeed.x + (t * 1.3 * uWind + sin(t * 1.7) * 0.8) / size.x) * size.x;
  vec3 c = uBox0 + vec3(x, size.y - mod(t * 1.1, size.y), iSeed.y * size.z + cos(t * 1.3) * 0.6);
  // tumbling: the leaf turns about two axes as it falls
  float a = t * 3.1, b = t * 2.3;
  vec2 q = position.xy * iSeed.w;
  vec3 local = vec3(q.x * cos(a), q.y * cos(b), q.x * sin(a) + q.y * sin(b));
  gl_Position = projectionMatrix * viewMatrix * vec4(c + local, 1.0);
  vUv = position.xy * 2.0;
  vTone = fract(iSeed.z * 7.0);
}
`;

const DRIFT_FRAG = /* glsl */ `
uniform vec3 uLeaf[5];
varying vec2 vUv;
varying float vTone;
void main() {
  // a pointed leaf
  float w = 1.0 - abs(vUv.x);
  if (abs(vUv.y) > w * 0.55) discard;
  gl_FragColor = vec4(mix(uLeaf[2], uLeaf[4], vTone), 1.0);
}
`;

export function createDrift(count = 70, seed = 31) {
  const r = rng(seed);
  const quad = new THREE.PlaneGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index;
  geo.setAttribute('position', quad.getAttribute('position'));
  const arr = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) arr.set([r(), r(), r(), 0.24 + r() * 0.2], i * 4);
  geo.setAttribute('iSeed', new THREE.InstancedBufferAttribute(arr, 4));
  geo.instanceCount = count;
  const mat = new THREE.ShaderMaterial({
    vertexShader: DRIFT_VERT,
    fragmentShader: DRIFT_FRAG,
    uniforms: { uTime: U.uTime, uWind: U.uWind, uLeaf: U.uLeaf, uBox0: { value: new THREE.Vector3(-30, 0, -4) }, uBox1: { value: new THREE.Vector3(40, 22, 30) } },
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.userData.count = count;
  return mesh;
}
