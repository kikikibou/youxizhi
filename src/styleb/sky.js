import './cm.js';
import * as THREE from 'three';
import { U } from './paint.js';
import { rng } from './textures.js';
import { TONE_A_GLSL } from '../three/typography.js';

/*
 * A painted sky: a deep blue that pales toward the horizon, laid in broad
 * strokes, a few wisps, and cumulus clouds built of billboard "puffs", each
 * shaded as a ball (a sunlit top, a cool, darker belly) with a brushy rim.
 */

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww; // on the far plane
}
`;

const SKY_FRAG = /* glsl */ `
uniform vec3 uSkyTop;
uniform vec3 uSkyMid;
uniform vec3 uSkyHor;
uniform vec3 uSun;
uniform vec3 uSunDir;
uniform sampler2D uBrush;
uniform float uNight;
uniform float uTime;
uniform float uLayer;
uniform float uAloof;
uniform vec3 uCloudHi;
uniform vec3 uCloudMid;
uniform vec3 uCloudSh;
uniform vec3 uCloudDayHi;
uniform vec3 uCloudDayLo;
uniform vec3 uCloudNightHi;
uniform vec3 uCloudNightLo;
uniform float uToneExp;
uniform float uCloudPaint;
varying vec3 vDir;
${TONE_A_GLSL}
vec3 fromSRGB(vec3 c) { return mix(pow((c + 0.055) / 1.055, vec3(2.4)), c / 12.92, vec3(lessThanEqual(c, vec3(0.04045)))); }
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
// The site's clouds (src/three/sky.js): soft layers of value noise that
// drift and change shape. Drawn as the site draws them, in its colours; or
// (uCloudPaint) laid in two or three flat tones with a brushed edge.
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p, int octaves) {
  float v = 0.0, a = 0.5;
  mat2 r = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < 5; i++) {
    if (i >= octaves) break;
    v += a * vnoise(p);
    p = r * p * 2.03 + 11.7;
    a *= 0.5;
  }
  return v;
}
void main() {
  vec3 d = normalize(vDir);
  float e = d.y;
  // broad horizontal strokes in the gradient, like a wash laid with a wide brush
  vec2 suv = vec2(atan(d.x, d.z) * 0.9, e * 2.2);
  vec3 br = texture2D(uBrush, suv * vec2(0.6, 1.0)).rgb;
  float t = clamp(e + (br.r - 0.5) * 0.05, 0.0, 1.0);
  vec3 col = mix(uSkyHor, uSkyMid, smoothstep(0.0, 0.28, t));
  col = mix(col, uSkyTop, smoothstep(0.22, 0.75, t));
  // wisps: thin streaks low in the sky
  float w = texture2D(uBrush, vec2(atan(d.x, d.z) * 1.6, e * 7.0) * vec2(0.35, 1.0)).r;
  float wisp = smoothstep(0.62, 0.78, w) * smoothstep(0.05, 0.18, e) * (1.0 - smoothstep(0.32, 0.5, e));
  col = mix(col, mix(uSkyHor, vec3(1.0), 0.6), wisp * 0.45);
  // the glow round the sun (none by night)
  float s = max(dot(d, uSunDir), 0.0);
  col += uSun * (pow(s, 18.0) * 0.22 + pow(s, 3.0) * 0.06) * (1.0 - smoothstep(0.22, 0.06, dot(uSkyTop, vec3(0.299, 0.587, 0.114))));
  // detached: nearly one flat field of clear blue (its colour kept, the
  // gradient and the brush in it flattened out), a little brighter
  vec3 field = mix(uSkyMid, uSkyTop, 0.45) * 1.04 + 0.02;
  float flatten = 0.7 * uAloof;
  // (the site's clouds lie over it as they are)
  if (uCloudPaint < 0.5) col = mix(col, field, flatten);
  float cover = 0.0;
  if (uLayer > 0.01 && e > 0.0) {
    vec2 uv = d.xz / (e + 0.18);
    vec2 w = vec2(0.022, 0.009) * uTime;
    float base = fbm(uv * 0.8 + w, 5);
    float fade = smoothstep(0.02, 0.22, e);
    if (uCloudPaint < 0.5) {
      // as the site's (src/three/sky.js): soft edges, shaded smoothly toward
      // the light, in the colour scheme's cloud colours (linear) brought out
      // as its tone mapping does; laid over the sky in linear light, as there
      float detail = fbm(uv * 1.6 + w * 1.9 + 7.3, 4);
      float cl = base * 0.78 + detail * 0.32;
      float dens = smoothstep(0.43, 0.68, cl) * uLayer;
      float s = fbm(uv * 0.8 + w + vec2(0.05, 0.035), 4) * 0.78 + detail * 0.32;
      float shade = clamp(smoothstep(0.42, 0.85, s) - smoothstep(0.43, 0.68, cl) * 0.35, 0.0, 1.0);
      vec3 cd = mix(uCloudDayHi, uCloudDayLo, shade * 0.75);
      vec3 cn = mix(uCloudNightHi, uCloudNightLo, shade * 0.85);
      vec3 cc = toneA(mix(cd, cn, uNight), uToneExp);
      col = toSRGB(mix(fromSRGB(col), fromSRGB(cc), dens * fade));
      cover = dens * fade;
    } else {
      float detail = fbm(uv * 1.6 + w * 1.9 + 7.3, 3);
      float cl = base * 0.78 + detail * 0.32;
      vec3 bb = texture2D(uBrush, uv * 0.9 + w).rgb;
      // a brushed edge: the threshold wanders with the dabs
      // (detached: only a few clouds left, their edges clean)
      float dens = smoothstep(mix(0.47, 0.6, uAloof), mix(0.53, 0.62, uAloof), cl + (bb.g - 0.5) * 0.06 * (1.0 - uAloof)) * uLayer;
      // lit from the sun's side: sample a step toward it; flat tones
      float s = fbm(uv * 0.8 + w + uSunDir.xz * 0.06, 4) * 0.78 + detail * 0.32;
      float shade = clamp(smoothstep(0.45, 0.8, s) - smoothstep(0.47, 0.66, cl) * 0.4 + (bb.r - 0.5) * 0.2, 0.0, 1.0);
      vec3 cc = mix(uCloudHi, uCloudMid, smoothstep(0.32, 0.36, shade));
      cc = mix(cc, uCloudSh, smoothstep(0.62, 0.66, shade));
      col = mix(col, cc, dens * fade);
      cover = dens * fade;
    }
  }
  // Stars, as on the site: steady, with only a slow, faint shimmer, hidden
  // behind the clouds; by night only (they follow how dark the sky is, not
  // the lit windows: none at dusk). The site's night has no moon.
  float dark = smoothstep(0.22, 0.06, dot(uSkyTop, vec3(0.299, 0.587, 0.114)));
  if (dark > 0.01 && e > 0.0) {
    vec2 sp = d.xz / (e + 0.35) * 70.0;
    float r = hash(floor(sp));
    float star = step(0.986, r) * smoothstep(0.12, 0.0, length(fract(sp) - 0.5));
    star *= 0.85 + 0.15 * sin(uTime * (0.3 + r * 0.4) + r * 60.0);
    col += star * dark * (1.0 - cover) * smoothstep(0.02, 0.22, e) * 1.3;
  }
  if (uCloudPaint > 0.5) col = mix(col, field, flatten);
  // under the horizon: the haze colour
  col = mix(uSkyHor, col, smoothstep(-0.05, 0.02, e));
  gl_FragColor = vec4(col, 1.0);
}
`;

export function createSky() {
  const geo = new THREE.SphereGeometry(1, 48, 24);
  const mat = new THREE.ShaderMaterial({
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    uniforms: U,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const sky = new THREE.Mesh(geo, mat);
  sky.scale.setScalar(900);
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  return sky;
}

/* ----------------------------- cumulus clouds ---------------------------- */

const PUFF_VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec4 iData; // size, height in the cloud (0 base .. 1 top), seed, rotation
attribute vec4 iCloud; // the whole cloud's middle, and its radius
uniform float uTime;
varying vec2 vUv;
varying float vH;
varying float vSeed;
varying vec3 vCenter;
varying float vSize;
varying vec4 vCloud;
void main() {
  vec3 c = iPos;
  vec3 drift = vec3(uTime * 0.9, 0.0, 0.0); // a slow drift
  c += drift;
  vCloud = vec4(iCloud.xyz + drift, iCloud.w);
  vSize = iData.x;
  vec4 mv = viewMatrix * vec4(c, 1.0);
  float cr = cos(iData.w), sr = sin(iData.w);
  vec2 q = mat2(cr, -sr, sr, cr) * position.xy;
  mv.xy += q * iData.x;
  gl_Position = projectionMatrix * mv;
  vUv = position.xy * 2.0; // -1..1
  vH = iData.y;
  vSeed = iData.z;
  vCenter = c;
}
`;

const PUFF_FRAG = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uCloudHi;
uniform vec3 uCloudMid;
uniform vec3 uCloudSh;
uniform vec3 uSkyHor;
uniform sampler2D uBrush;
uniform float uPuffs;
varying vec2 vUv;
varying float vH;
varying float vSeed;
varying vec3 vCenter;
varying float vSize;
varying vec4 vCloud;
void main() {
  float r = length(vUv);
  vec3 br = texture2D(uBrush, vUv * 0.32 + vSeed).rgb;
  // a brushy rim: the disc's edge chewed by the dabs
  float edge = r + (br.g - 0.5) * 0.32 + (br.b - 0.5) * 0.08;
  float a = (1.0 - smoothstep(0.8, 0.86, edge)) * uPuffs;
  if (a < 0.01) discard;
  // shade as one mass: the point on this puff's ball, seen from the cloud's
  // middle (a squat ellipsoid), with a little of the puff's own roundness
  vec3 nv = vec3(vUv, sqrt(max(1.0 - r * r, 0.0)));
  mat3 toWorld = transpose(mat3(viewMatrix));
  vec3 nPuff = normalize(toWorld * nv);
  vec3 pt = vCenter + toWorld * nv * vSize * 0.5;
  vec3 rel = (pt - vCloud.xyz) / vCloud.w;
  rel.y /= 0.75;
  vec3 n = normalize(normalize(rel) * 0.8 + nPuff * 0.2);
  float l = dot(n, uSunDir) + (br.r - 0.5) * 0.3;
  l -= (1.0 - smoothstep(0.0, 0.45, vH)) * 0.5; // the flat belly sits in its own shadow
  vec3 col = mix(uCloudSh, uCloudMid, smoothstep(-0.28, -0.16, l));
  col = mix(col, uCloudHi, smoothstep(0.2, 0.3, l));
  // far clouds sink into the haze
  float dist = length(vCenter - cameraPosition);
  col = mix(col, uSkyHor, smoothstep(250.0, 700.0, dist) * 0.55);
  gl_FragColor = vec4(col * a, a);
}
`;

export function createClouds({ count = 16, seed = 3 } = {}) {
  const r = rng(seed);
  const puffs = [];
  for (let k = 0; k < count; k++) {
    // a ring of clouds round the town, most of them where the home view looks
    const ang = -Math.PI / 2 + (r() - 0.5) * Math.PI * 1.5 + (k % 3 === 0 ? Math.PI : 0);
    const dist = 260 + r() * 280;
    const cx = Math.cos(ang) * dist;
    const cz = Math.sin(ang) * dist;
    const cy = 70 + r() * 120;
    const w = 60 + r() * 90; // width of the cloud
    const h = w * (0.4 + r() * 0.3);
    const n = 30 + Math.floor(r() * 20);
    const mid = [cx, cy + h * 0.32, cz, w * 0.5];
    for (let i = 0; i < n; i++) {
      // a mound: wide at the base, piled up in the middle
      const u = r() * 2 - 1;
      const top = (1 - u * u) * h;
      const y = Math.pow(r(), 0.8) * top;
      const x = u * w * 0.5;
      const z = (r() - 0.5) * w * 0.35;
      const size = (0.34 + r() * 0.24) * w * (1 - (y / h) * 0.45);
      puffs.push({ x: cx + x * Math.cos(ang + Math.PI / 2) + z * Math.cos(ang), y: cy + y, z: cz + x * Math.sin(ang + Math.PI / 2) + z * Math.sin(ang), size, h: y / h, seed: r(), rot: r() * 6.28, mid });
    }
  }
  const quad = new THREE.PlaneGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index;
  geo.setAttribute('position', quad.getAttribute('position'));
  geo.setAttribute('uv', quad.getAttribute('uv'));
  const iPos = new Float32Array(puffs.length * 3);
  const iData = new Float32Array(puffs.length * 4);
  const iCloud = new Float32Array(puffs.length * 4);
  const posAttr = new THREE.InstancedBufferAttribute(iPos, 3);
  const dataAttr = new THREE.InstancedBufferAttribute(iData, 4);
  const cloudAttr = new THREE.InstancedBufferAttribute(iCloud, 4);
  for (const a of [posAttr, dataAttr, cloudAttr]) a.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('iPos', posAttr);
  geo.setAttribute('iData', dataAttr);
  geo.setAttribute('iCloud', cloudAttr);
  geo.instanceCount = puffs.length;
  const mat = new THREE.ShaderMaterial({
    vertexShader: PUFF_VERT,
    fragmentShader: PUFF_FRAG,
    uniforms: U,
    transparent: true,
    depthWrite: false,
    premultipliedAlpha: true,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -5;

  // Far puffs first (back to front): re-sorted now and then as the camera moves.
  const tmp = new THREE.Vector3();
  let last = new THREE.Vector3(1e9, 0, 0);
  const sort = (cam) => {
    if (last.distanceToSquared(cam.position) < 4) return;
    last.copy(cam.position);
    puffs.sort((a, b) => tmp.set(b.x, b.y, b.z).distanceToSquared(cam.position) - tmp.set(a.x, a.y, a.z).distanceToSquared(cam.position));
    puffs.forEach((p, i) => {
      iPos.set([p.x, p.y, p.z], i * 3);
      iData.set([p.size, p.h, p.seed, p.rot], i * 4);
      iCloud.set(p.mid, i * 4);
    });
    posAttr.needsUpdate = true;
    dataAttr.needsUpdate = true;
    cloudAttr.needsUpdate = true;
  };
  return { mesh, sort };
}

/* --------------------------- the far horizon ----------------------------- */

const HILLS_VERT = /* glsl */ `
attribute float aTop; // 0 at the foot, 1 along the ridge
varying vec3 vWorldPos;
varying float vTop;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vTop = aTop;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const HILLS_FRAG = /* glsl */ `
uniform vec3 uFog;
uniform vec3 uSkyHor;
uniform vec3 uShade;
uniform vec3 uColor;
uniform float uHaze;
uniform sampler2D uBrush;
varying vec3 vWorldPos;
varying float vTop;
void main() {
  vec3 br = texture2D(uBrush, vWorldPos.xz * 0.004 + vWorldPos.y * 0.01).rgb;
  vec3 col = uColor * uShade * (0.9 + 0.2 * br.g) * mix(0.92, 1.05, vTop);
  col = mix(col, mix(uFog, uSkyHor, 0.5), uHaze);
  gl_FragColor = vec4(col, 1.0);
}
`;

/**
 * Rings of low hills and a far tree line, pale with distance, round the town.
 * hide(x, z): true where none may stand (the open sea behind the lighthouse).
 */
export function createHorizon(hide = () => false) {
  const group = new THREE.Group();
  const ring = (radius, height, bumps, seed, color, haze, treeline = false) => {
    const r = rng(seed);
    const n = 360;
    const pos = [];
    const top = [];
    const idx = [];
    const phase = [r() * 6.28, r() * 6.28, r() * 6.28];
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      let h = height * (0.55 + 0.25 * Math.sin(a * bumps + phase[0]) + 0.15 * Math.sin(a * bumps * 2.7 + phase[1]) + 0.05 * Math.sin(a * 17 + phase[2]));
      if (treeline) h += height * 0.35 * Math.abs(Math.sin(a * 140 + Math.sin(a * 37) * 2)) * (0.6 + 0.4 * r());
      const x = Math.sin(a) * radius;
      const z = Math.cos(a) * radius;
      if (hide(x, z)) h = -3; // (sunk below the sea)
      pos.push(x, -2, z, x, Math.max(h, -3), z);
      top.push(0, 1);
      if (i < n) {
        const k = i * 2;
        idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('aTop', new THREE.Float32BufferAttribute(top, 1));
    geo.setIndex(idx);
    const mat = new THREE.ShaderMaterial({
      vertexShader: HILLS_VERT,
      fragmentShader: HILLS_FRAG,
      uniforms: { ...U, uColor: { value: new THREE.Color(color) }, uHaze: { value: haze } },
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = -4;
    mesh.frustumCulled = false;
    group.add(mesh);
  };
  ring(620, 60, 5, 21, 0x8fa9c8, 0.55);
  ring(470, 34, 7, 22, 0x6f9a7a, 0.38);
  ring(330, 16, 9, 23, 0x4f7f55, 0.22, true);
  return group;
}
