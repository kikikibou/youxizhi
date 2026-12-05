import './cm.js';
import * as THREE from 'three';
import { TONE_A_GLSL } from '../three/typography.js';

/*
 * Style B ("hand-painted"): every surface is shaded by our own shaders, in
 * display colours (no colour management, see cm.js), so a hex value here is
 * what reaches the screen. Light is a warm key and a cool, lavender fill: a
 * lit side and a shadow side in a few flat tones, the edge between them
 * wandering with the brush strokes, as a background painter would lay it.
 */

// Cast shadows: three's soft shadows take five samples in a ring turned by
// a different angle at every pixel (a noise meant to blur away), and
// lightAmount draws our shadow edges sharp, which made that noise a field of
// dots along every edge and over faces half in shadow. Here: four samples in
// a fixed square instead (even, so a thin thing's shadow comes out an even
// stripe, not teeth), one fewer than three's. (Only style B loads this.)
{
  const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
  const ring = /float phi = interleavedGradientNoise\( gl_FragCoord\.xy \) \* PI2;\s*shadow = \(\s*texture\( shadowMap, vec3\( shadowCoord\.xy \+ vogelDiskSample\( 0, 5, phi \)[\s\S]*?\) \* 0\.2;/;
  const square = ['-0.5, -0.5', '0.5, -0.5', '-0.5, 0.5', '0.5, 0.5'].map((o) => `texture( shadowMap, vec3( shadowCoord.xy + vec2( ${o} ) * radius, shadowCoord.z ) )`);
  if (ring.test(chunk)) THREE.ShaderChunk.shadowmap_pars_fragment = chunk.replace(ring, `shadow = ( ${square.join(' + ')} ) * 0.25;`);
  else console.warn('styleb: three\'s shadow sampling changed; shadows keep its noise');
}

const c = (hex) => new THREE.Color(hex);
const v3 = (x, y, z) => new THREE.Vector3(x, y, z).normalize();

/**
 * Two colour tones, each with three times of day.
 *   b: the sample's own: deep cobalt sky, cumulus, lavender shadows, navy night
 *   a: the site's (西柚 scheme, see src/palettes.js): an airy sky blue with
 *      soft drifting cloud layers, warm white walls with pink-mauve shadows,
 *      peach lit rooms, a deep plum night
 * Keys used by both: see applyLook.
 */
const LOOKS_B = {
  day: {
    sunDir: v3(-0.55, 0.66, 0.52),
    sun: c(0xfff6e6),
    shade: c(0x93a0d0), // the shadow side: lit by the blue sky
    skyTop: c(0x1f5fbf),
    skyMid: c(0x4b8fdc),
    skyHor: c(0xc6e2f4),
    fog: c(0xcfe2f0),
    fogNear: 70,
    fogFar: 520,
    cloudHi: c(0xffffff),
    cloudMid: c(0xe6ecf6),
    cloudSh: c(0x9fb0d6),
    night: 0,
    leaf: [c(0x183a3c), c(0x245a43), c(0x3d8048), c(0x72a94a), c(0xc4d96a)],
    grassRoot: c(0x2c5a2e),
    grassTip: c(0xa9cf5a),
    ground: c(0x6fa648),
    paving: c(0xe6ded0),
    sea: c(0x3b6c8f),
    bounce: c(0x6fa648),
    lamp: c(0xffc98c),
    halo: c(0xffd9a8),
    elev: 0.78,
    glassLo: c(0x212e47),
    glassHi: c(0x4d6b94),
    room: c(0xffad52),
    tone: 0,
    layer: 0,
    puffs: 1,
  },
  dusk: {
    sunDir: v3(-0.86, 0.2, 0.46),
    sun: c(0xffd9b4),
    shade: c(0x8a7fb2),
    skyTop: c(0x45539a),
    skyMid: c(0x9a8fc2),
    skyHor: c(0xf7c9a6),
    fog: c(0xe9c2b2),
    fogNear: 60,
    fogFar: 460,
    cloudHi: c(0xffe3c6),
    cloudMid: c(0xf0b9ae),
    cloudSh: c(0x8f86b8),
    night: 0.85,
    leaf: [c(0x1f2c44), c(0x2f4a4e), c(0x4f6c4a), c(0x93984f), c(0xe0b56a)],
    grassRoot: c(0x2e4636),
    grassTip: c(0xc9b766),
    ground: c(0x7a9150),
    paving: c(0xe8cdb8),
    sea: c(0x5c5b86),
    shadowK: 1,
    bounce: c(0x7a9150),
    lamp: c(0xffc98c),
    halo: c(0xffd9a8),
    elev: 0.22,
    glassLo: c(0x212e47),
    glassHi: c(0x4d6b94),
    room: c(0xffad52),
    tone: 0,
    layer: 0,
    puffs: 1,
  },
  // Night: moonlight from where the sun stood by day (so one shadow map fits
  // both, see the lamp's beam in post.js), deep blue, warm windows, the lamp lit.
  night: {
    sunDir: v3(-0.55, 0.66, 0.52),
    sun: c(0x9fabdc),
    shade: c(0x4b4f88),
    skyTop: c(0x0b0f2e),
    skyMid: c(0x1d2357),
    skyHor: c(0x4a3f78),
    fog: c(0x2c2a5a),
    fogNear: 50,
    fogFar: 420,
    cloudHi: c(0x9da3d6),
    cloudMid: c(0x5a5e9a),
    cloudSh: c(0x2c3062),
    night: 1,
    leaf: [c(0x101d33), c(0x1a3450), c(0x284d62), c(0x3f7076), c(0x76a296)],
    grassRoot: c(0x0c1a26),
    grassTip: c(0x3d6466),
    ground: c(0x274449),
    paving: c(0x8e8cb0),
    sea: c(0x16223f),
    shadowK: 0.4,
    bounce: c(0x274449),
    lamp: c(0xffc98c),
    halo: c(0xffd9a8),
    elev: 0.95,
    glassLo: c(0x212e47),
    glassHi: c(0x4d6b94),
    room: c(0xffad52),
    tone: 0,
    layer: 0,
    puffs: 1,
  },
};
LOOKS_B.day.shadowK = 1;


// The site's colours, measured off its home page (by day: lit walls about
// #f6e6db, the walls in shade #a29491, the lit ground floor #db907e, glass
// #120417, sky #4a97d4 overhead) and taken from the 西柚 scheme.
const LOOKS_A = {
  day: {
    sunDir: v3(-0.55, 0.66, 0.52),
    sun: c(0xfff4ea),
    shade: c(0xd0c2bb), // a light warm grey, as the site's walls in shade (~#ac9e99)
    skyTop: c(0x4a92cf),
    skyMid: c(0x7db6e6),
    skyHor: c(0xcbe4f5),
    fog: c(0xd8e7f3),
    fogNear: 80,
    fogFar: 560,
    cloudHi: c(0xffffff),
    cloudMid: c(0xeaeff7),
    cloudSh: c(0xbac6dc),
    night: 0,
    leaf: [c(0x183530), c(0x274d42), c(0x3c6e57), c(0x6e9c69), c(0xb5d77a)],
    grassRoot: c(0x2f5a48),
    grassTip: c(0xaad087),
    ground: c(0x7aa86c),
    paving: c(0xf6e6dc),
    sea: c(0x5f7f9c),
    shadowK: 1,
    bounce: c(0xf0d2c4),
    lamp: c(0xffb89a),
    halo: c(0xffc9b0),
    elev: 0.78,
    glassLo: c(0x1b1121),
    glassHi: c(0x4a3a58),
    room: c(0xffb39c),
    tone: 1,
    layer: 1,
    puffs: 0,
  },
  dusk: {
    sunDir: v3(-0.86, 0.2, 0.46),
    sun: c(0xffd6bc),
    shade: c(0x957aa6),
    skyTop: c(0x5a62ad),
    skyMid: c(0xc193b8),
    skyHor: c(0xffc9ab),
    fog: c(0xf0c4b4),
    fogNear: 70,
    fogFar: 500,
    cloudHi: c(0xffe2cf),
    cloudMid: c(0xf3b6ae),
    cloudSh: c(0x9b7ca8),
    night: 0.85,
    leaf: [c(0x1d2236), c(0x30404a), c(0x4f6a54), c(0x96a16c), c(0xf0c48c)],
    grassRoot: c(0x2e3e3a),
    grassTip: c(0xd6c27e),
    ground: c(0x839662),
    paving: c(0xf2d0c2),
    sea: c(0x6e5f83),
    shadowK: 1,
    bounce: c(0xf0b8a8),
    lamp: c(0xffb89a),
    halo: c(0xffc9b0),
    elev: 0.22,
    glassLo: c(0x2a1b2c),
    glassHi: c(0x6c4b64),
    room: c(0xffb39c),
    tone: 1,
    layer: 1,
    puffs: 0,
  },
  night: {
    sunDir: v3(-0.55, 0.66, 0.52),
    // (the walls themselves are lit as the site lights them by night: uNightA,
    // siteNight below; these two still tone what isn't a wall)
    sun: c(0x837573),
    shade: c(0x716366),
    nightA: 1,
    skyTop: c(0x170b1e),
    skyMid: c(0x2b1630),
    skyHor: c(0x42203f),
    fog: c(0x3a1f3a),
    fogNear: 50,
    fogFar: 420,
    cloudHi: c(0xc9b8c4),
    cloudMid: c(0x977f94),
    cloudSh: c(0x624a64),
    night: 1,
    leaf: [c(0x1b1527), c(0x252136), c(0x2f3543), c(0x3d4c4f), c(0x5f716a)],
    grassRoot: c(0x1a1424),
    grassTip: c(0x52605e),
    ground: c(0x343238),
    paving: c(0x927e94),
    sea: c(0x26061f),
    shadowK: 0.4,
    bounce: c(0x6e4a44),
    lamp: c(0xffb89a),
    halo: c(0xffc9b0),
    elev: 0.95,
    glassLo: c(0x120a16),
    glassHi: c(0x2e2236),
    room: c(0xffb39c),
    tone: 1,
    layer: 1,
    puffs: 0,
  },
};

export const TONES = { a: LOOKS_A, b: LOOKS_B };
/** Uniforms every material shares by reference (set from a look each frame). */
export const U = {
  uSunDir: { value: new THREE.Vector3() },
  uSun: { value: new THREE.Color() },
  uShade: { value: new THREE.Color() },
  uSkyTop: { value: new THREE.Color() },
  uSkyMid: { value: new THREE.Color() },
  uSkyHor: { value: new THREE.Color() },
  uFog: { value: new THREE.Color() },
  uFogNear: { value: 70 },
  uFogFar: { value: 520 },
  uCloudHi: { value: new THREE.Color() },
  uCloudMid: { value: new THREE.Color() },
  uCloudSh: { value: new THREE.Color() },
  uNight: { value: 0 },
  uLeaf: { value: [0, 1, 2, 3, 4].map(() => new THREE.Color()) },
  uGrassRoot: { value: new THREE.Color() },
  uGrassTip: { value: new THREE.Color() },
  uGround: { value: new THREE.Color() },
  uPaving: { value: new THREE.Color() },
  uSea: { value: new THREE.Color() },
  uShadowK: { value: 1 },
  // The manner: 0 hand-painted, 1 detached (still, flat, white, empty; see WorldB.js)
  uAloof: { value: 0 },
  // The walls' surface: 0 tiles (running bond), 1 plain render, 2 large
  // panels, 3 board-formed concrete, 4 fair-faced concrete with tie holes
  uWall: { value: 1 },
  uBounce: { value: new THREE.Color() },
  uGlassLo: { value: new THREE.Color() },
  uGlassHi: { value: new THREE.Color() },
  uRoom: { value: new THREE.Color() },
  uTone: { value: 0 }, // 0 = tone b's material colours, 1 = tone a's
  uElev: { value: 0.78 }, // the sun's height (rad); its heading follows the camera (WorldB.js)
  uHalo: { value: new THREE.Color() },
  uLayer: { value: 0 }, // the site's soft cloud layers in the sky
  uPuffs: { value: 1 }, // the sample's cumulus
  // Those layers as the site draws them: the colour scheme's cloud colours
  // (linear: palettes.js clouds, set by WorldB.setPalette), brought out by
  // its tone mapping at its exposure for the time of day (uToneExp, which
  // the lettering's TONE_A shares); uCloudPaint 1: in flat painted tones.
  uCloudDayHi: { value: new THREE.Vector3(1.03, 1.02, 1.01) },
  uCloudDayLo: { value: new THREE.Vector3(0.78, 0.81, 0.91) },
  uCloudNightHi: { value: new THREE.Vector3(0.86, 0.74, 0.84) },
  uCloudNightLo: { value: new THREE.Vector3(0.2, 0.1, 0.2) },
  uToneExp: { value: 1.08 },
  uCloudPaint: { value: 0 },
  // The street lamp, lit at night: the top of its cone (x, y, z, radius)
  // and its radius on the ground; anything inside the cone catches its light.
  uLampTop: { value: new THREE.Vector4(6.5, 19.86, 13, 1.25) },
  uLampR: { value: 8.4 },
  uLampCol: { value: new THREE.Color(0xffc98c) },
  uMoonDir: { value: new THREE.Vector3(0.45, 0.42, -0.79).normalize() },
  // Tone a by night: the walls lit as the site lights them (World.applyTime
  // at night; linear, each × its intensity there, set from the colour scheme
  // by WorldB.setPalette): its hemisphere light (sky, ground), its moon (the
  // sun's light by night), its room environment's strength and its one
  // spotlight, in the home page's lamp (× that page's presence: WorldB).
  uNightA: { value: 0 },
  uHemiSkyA: { value: new THREE.Color() },
  uHemiGroundA: { value: new THREE.Color() },
  uMoonA: { value: new THREE.Color() },
  uEnvA: { value: 0.12 },
  uSpotA: { value: new THREE.Color() },
  uBrush: { value: null },
  uTime: { value: 0 },
  uWind: { value: 1 },
};

/** Blend two looks (t = 0 → a, 1 → b) into the shared uniforms. */
export function applyLook(a, b, t) {
  const lerpC = (u, x, y) => u.value.copy(x).lerp(y, t);
  U.uSunDir.value.copy(a.sunDir).lerp(b.sunDir, t).normalize();
  lerpC(U.uSun, a.sun, b.sun);
  lerpC(U.uShade, a.shade, b.shade);
  lerpC(U.uSkyTop, a.skyTop, b.skyTop);
  lerpC(U.uSkyMid, a.skyMid, b.skyMid);
  lerpC(U.uSkyHor, a.skyHor, b.skyHor);
  lerpC(U.uFog, a.fog, b.fog);
  U.uFogNear.value = a.fogNear + (b.fogNear - a.fogNear) * t;
  U.uFogFar.value = a.fogFar + (b.fogFar - a.fogFar) * t;
  lerpC(U.uCloudHi, a.cloudHi, b.cloudHi);
  lerpC(U.uCloudMid, a.cloudMid, b.cloudMid);
  lerpC(U.uCloudSh, a.cloudSh, b.cloudSh);
  U.uNight.value = a.night + (b.night - a.night) * t;
  U.uLeaf.value.forEach((col, i) => col.copy(a.leaf[i]).lerp(b.leaf[i], t));
  lerpC(U.uGrassRoot, a.grassRoot, b.grassRoot);
  lerpC(U.uGrassTip, a.grassTip, b.grassTip);
  lerpC(U.uGround, a.ground, b.ground);
  lerpC(U.uPaving, a.paving, b.paving);
  lerpC(U.uSea, a.sea, b.sea);
  U.uShadowK.value = (a.shadowK ?? 1) + ((b.shadowK ?? 1) - (a.shadowK ?? 1)) * t;
  U.uNightA.value = (a.nightA ?? 0) + ((b.nightA ?? 0) - (a.nightA ?? 0)) * t;
  lerpC(U.uBounce, a.bounce, b.bounce);
  lerpC(U.uGlassLo, a.glassLo, b.glassLo);
  lerpC(U.uGlassHi, a.glassHi, b.glassHi);
  lerpC(U.uRoom, a.room, b.room);
  U.uTone.value = a.tone + (b.tone - a.tone) * t;
  U.uElev.value = a.elev + (b.elev - a.elev) * t;
  lerpC(U.uLampCol, a.lamp, b.lamp);
  lerpC(U.uHalo, a.halo, b.halo);
  U.uLayer.value = a.layer + (b.layer - a.layer) * t;
  U.uPuffs.value = a.puffs + (b.puffs - a.puffs) * t;
}

/** GLSL shared by the painted materials (after three's light/shadow includes). */
export const PAINT_GLSL = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uSun;
uniform vec3 uShade;
uniform vec3 uSkyTop;
uniform vec3 uSkyMid;
uniform vec3 uSkyHor;
uniform vec3 uFog;
uniform float uFogNear;
uniform float uFogFar;
uniform float uNight;
uniform float uShadowK;
uniform float uAloof;
uniform vec4 uLampTop;
uniform float uLampR;
uniform vec3 uLampCol;
uniform sampler2D uBrush;
uniform float uTime;

// The lamp's light at night: whatever stands inside its cone is lit warm,
// the edge of the pool laid with the brush.
vec3 lampLight(vec3 p, vec3 n, vec3 br) {
  if (uNight < 0.01) return vec3(0.0);
  float t = clamp((uLampTop.y - p.y) / uLampTop.y, 0.0, 1.0);
  float r = mix(uLampTop.w, uLampR, t);
  float h = length(p.xz - uLampTop.xz) + (br.g - 0.5) * 0.9;
  float inside = 1.0 - smoothstep(r * 0.82, r * 1.02, h);
  inside *= step(p.y, uLampTop.y);
  vec3 toLamp = vec3(uLampTop.x, uLampTop.y, uLampTop.z) - p;
  float face = 0.45 + 0.55 * max(n.y, 0.0) + 0.3 * max(dot(n, normalize(toLamp)), 0.0);
  vec3 pool = uLampCol * inside * face * mix(0.75, 0.42, t);
  // and, as the site's spotlight on its hero lamp, a soft warm spill on what
  // stands round it (the home page's facade by night)
  float spill = (1.0 - smoothstep(6.0, 34.0, length(toLamp))) * (0.35 + 0.65 * max(dot(n, normalize(toLamp)), 0.0));
  return (pool + uLampCol * spill * 0.2) * uNight;
}

// The brush texture laid on a surface along its dominant axis (no blending
// across axes, so the strokes stay crisp): r = level strokes, g = dabs, b = grain.
vec3 brushAt(vec3 p, vec3 n, float scale) {
  vec3 an = abs(n);
  vec2 uv = an.y > max(an.x, an.z) ? p.xz : (an.x > an.z ? p.zy : p.xy);
  return texture2D(uBrush, uv * scale).rgb;
}

// Lit / shadow in flat tones: the terminator and the cast-shadow edges are
// pushed about by the strokes, so they read as painted, not computed.
float lightAmount(vec3 n, float shadow, vec3 br) {
  float ndl = dot(n, uSunDir);
  float wob = 1.0 - uAloof; // (detached: edges as cut with a knife)
  float lit = smoothstep(-0.03, mix(0.05, 0.0, uAloof), ndl + (br.r - 0.5) * 0.16 * wob);
  // Where the sun only grazes a face, each texel of the shadow map stretches
  // along it (by 1/ndl), and the edge of a shadow cast on it turns into
  // teeth (the 消遣 drum's cornice on its top band). On such a face the edge
  // is laid soft (over the whole width the shadow's samples spread it), and
  // nearer edge-on, where the face turns into the shade anyway, what is cast
  // on it fades out; faces the sun falls on squarely keep their sharp edges.
  float w = mix(mix(0.12, 0.02, uAloof), 0.45, 1.0 - smoothstep(0.15, 0.6, ndl));
  float castSh = smoothstep(0.5 - w, 0.5 + w, shadow + (br.g - 0.5) * 0.28 * wob);
  castSh = mix(1.0, castSh, uShadowK * smoothstep(0.03, 0.25, ndl));
  return min(lit, castSh);
}

uniform vec3 uBounce;
uniform vec3 uGround;
vec3 paintLit(vec3 albedo, vec3 n, float lit, vec3 br, float y) {
  float ndl = clamp(dot(n, uSunDir), 0.0, 1.0);
  float wob = 1.0 - uAloof;
  vec3 a = albedo * (1.0 + (br.r - 0.5) * 0.14 * wob) * (1.0 + (br.b - 0.5) * 0.05 * wob);
  // a painter's light: a little brighter and warmer up high
  vec3 litC = a * uSun * (0.97 + 0.05 * ndl) * mix(mix(0.96, 1.02, smoothstep(0.0, 22.0, y)), 1.0, uAloof);
  float sl = dot(uShade, vec3(0.299, 0.587, 0.114));
  vec3 shade = mix(uShade, vec3(sl) * vec3(0.9, 0.95, 1.07) * 0.94, uAloof);
  vec3 shC = a * shade * (0.88 + 0.12 * n.y);
  // shadowed walls near the ground pick up the ground's warm bounce
  float wall = 1.0 - abs(n.y);
  shC += a * uBounce * 0.22 * wob * wall * (1.0 - smoothstep(0.0, 7.0, y)) * (0.7 + 0.6 * br.g);
  return mix(shC, litC, lit);
}

// Aerial perspective: far things melt into the haze of the horizon.
vec3 aerial(vec3 col, vec3 p) {
  float d = distance(p, cameraPosition);
  return mix(col, uFog, smoothstep(uFogNear, uFogFar, d) * 0.88);
}
`;

const LIT_HEAD_FRAG = /* glsl */ `
#include <common>
#include <packing>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
`;

const SOLID_VERT = /* glsl */ `
#include <common>
#include <shadowmap_pars_vertex>
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vCol;
void main() {
  #ifdef USE_COLOR
  vCol = color;
  #else
  vCol = vec3(1.0);
  #endif
  #include <beginnormal_vertex>
  #include <defaultnormal_vertex>
  #include <begin_vertex>
  #include <project_vertex>
  #include <worldpos_vertex>
  vec4 wp = vec4(transformed, 1.0);
  vec3 wn = objectNormal;
  #ifdef USE_INSTANCING
  wp = instanceMatrix * wp;
  wn = mat3(instanceMatrix) * wn;
  #endif
  wp = modelMatrix * wp;
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * wn);
  #include <shadowmap_vertex>
}
`;

/** A ShaderMaterial that receives three's shadows, with the shared uniforms. */
export function litMaterial({ vertexShader, fragmentShader, uniforms = {}, defines = {}, ...opts }) {
  const m = new THREE.ShaderMaterial({
    lights: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.lights, {}]),
    vertexShader,
    fragmentShader,
    defines,
    ...opts,
  });
  Object.assign(m.uniforms, U, uniforms);
  return m;
}

/*
 * Solid surfaces of the building, keyed like the site's own materials
 * (see src/three/materials.js) so the home building's Builder can be reused
 * unchanged.
 *   KIND 0  painted wall (white render, concrete, metal, timber)
 *   KIND 1  glass: dark blue panes with painted sky streaks, warm at dusk
 *   KIND 2  glowing (light strips, the warm ground floor)
 */
const SOLID_FRAG = /* glsl */ `
${LIT_HEAD_FRAG}
${PAINT_GLSL}
uniform vec3 uColorB;
uniform vec3 uColorA;
uniform float uTone;
uniform float uToneExp;
uniform float uNightA;
uniform vec3 uHemiSkyA;
uniform vec3 uHemiGroundA;
uniform vec3 uMoonA;
uniform float uEnvA;
uniform vec3 uSpotA;
${TONE_A_GLSL}
// The site's room environment (three's RoomEnvironment, World.js) as
// spherical harmonics (LightProbeGenerator, a 128-px cube; grey): the light
// it gives a face turned to n, over pi. It is fixed to the world, so on the
// site each facade has its own brightness by night, by the way it faces.
float envA(vec3 n) {
  float e = 3.7435 * 0.886227
    + 1.023328 * (1.7552 * n.y + 1.638 * n.z + 0.275 * n.x)
    + 0.858086 * (0.2148 * n.x * n.y + 1.0892 * n.y * n.z - 0.3486 * n.x * n.z)
    + 1.2235 * (0.743125 * n.z * n.z - 0.247708)
    - 0.61 * 0.429043 * (n.x * n.x - n.y * n.y);
  return max(e, 0.0) / PI;
}
// A wall by night as the site draws it: its colour (display, made linear)
// lit by the site's hemisphere light, environment, moon (with the shadow
// map, as the site's sun casts) and the home page's spotlight (three's
// SpotLight: 46 m, cone 0.72, penumbra 0.75, decay 1.4, straight down from
// the lamp's head), through the site's tone curve.
vec3 siteNight(vec3 albedo, vec3 n, vec3 p, float shadow) {
  vec3 a = mix(pow((albedo + 0.055) / 1.055, vec3(2.4)), albedo / 12.92, vec3(lessThanEqual(albedo, vec3(0.04045))));
  vec3 irr = mix(uHemiGroundA, uHemiSkyA, 0.5 * n.y + 0.5) / PI + envA(n) * uEnvA;
  irr += uMoonA * max(dot(n, uSunDir), 0.0) * shadow / PI;
  vec3 l = uLampTop.xyz - p;
  float d = length(l);
  l /= d;
  float fall = pow(clamp(1.0 - pow(d / 46.0, 4.0), 0.0, 1.0), 2.0) / max(pow(d, 1.4), 0.01);
  irr += uSpotA * fall * smoothstep(0.75181, 0.98384, l.y) * max(dot(n, l), 0.0) / PI;
  return toneA(a * irr, uToneExp);
}
uniform vec3 uGlassLo;
uniform vec3 uGlassHi;
uniform vec3 uRoom;
uniform vec3 uGlow;
uniform vec3 uGlowA;
uniform float uGlowDay;
uniform float uPanel;
uniform float uWhite; // walls whiten (more so when detached)
uniform vec3 uLeaf[5];
varying vec3 vCol;
uniform float uWall;
uniform float uLit;
uniform float uOn;      // a blinking light: 1 on, less while off (the mast's beacon)
uniform float uDayA;    // 1: tone a's own day colours below (the accent pieces)
uniform vec3 uDayLitA;
uniform vec3 uDayShadeA;
float hash12(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
// A joint line at distance d (m), anti-aliased by the derivative aa.
float joint(float d, float aa, float w) { return 1.0 - smoothstep(w, w + aa, d); }
// The leaf tones by step, 0 (deepest) .. 4 (lightest)
vec3 leafTone(float i) {
  vec3 c = mix(uLeaf[0], uLeaf[1], step(0.5, i));
  c = mix(c, uLeaf[2], step(1.5, i));
  c = mix(c, uLeaf[3], step(2.5, i));
  return mix(c, uLeaf[4], step(3.5, i));
}
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
void main() {
  vec3 uColor = mix(uColorB, uColorA, uTone) * (KIND == 3 ? vec3(1.0) : vCol);
  vec3 n = normalize(vWorldNormal);
  if (!gl_FrontFacing) n = -n;
  vec3 p = vWorldPos;
  vec3 br = brushAt(p, n, 0.05);
  float sh = getShadowMask();
  float lit = lightAmount(n, sh, br);
  vec3 col;
#if KIND == 0
  // (whitened by day; by night tone a's walls keep the scheme's own colour, as the site's)
  vec3 albedo = mix(uColor, vec3(1.0), uWhite * (0.35 + 0.5 * uAloof) * (1.0 - uNightA));
  float wob = 1.0 - uAloof;
  // a little grime low on the walls, and a warmer foot
  albedo *= mix(mix(vec3(0.88, 0.86, 0.85), vec3(1.0), smoothstep(0.0, 2.2, p.y)), vec3(1.0), uAloof);
  // faint vertical weathering under the edges, like a wash
  float streak = texture2D(uBrush, vec2(p.x * 0.11 + p.z * 0.11, p.y * 0.012)).g;
  albedo *= 1.0 - smoothstep(0.55, 0.8, streak) * 0.045 * (1.0 - abs(n.y)) * wob;
  // broad, soft mottling over big faces, like a second wash
  albedo *= 1.0 + (texture2D(uBrush, (abs(n.x) > abs(n.z) ? p.zy : p.xy) * 0.013 + 0.37).g - 0.5) * 0.06 * wob;
  // The wall's surface (uWall), drawn faintly, broken like a pencil line
  if (uPanel > 0.5 && abs(n.y) < 0.5) {
    vec2 q = abs(n.x) > abs(n.z) ? vec2(p.z, p.y) : vec2(p.x, p.y);
    vec2 aa = fwidth(q) * 0.9;
    float near = 1.0 - smoothstep(25.0, 80.0, distance(p, cameraPosition));
    float broken = mix(0.45 + 0.55 * smoothstep(0.3, 0.6, br.b), 1.0, uAloof);
    float k = mix(1.0, 0.7, uAloof); // (quieter when detached)
    float seam = 0.0; // a joint line
    float tone = 0.0; // each piece its own shade (+/-)
    float dots = 0.0;
    int style = int(uWall + 0.5);
    if (style == 0) {
      // tiles in running bond, 3.2 x 1.6 m
      float row = floor(q.y / 1.6);
      float dy = abs(fract(q.y / 1.6 + 0.5) - 0.5) * 1.6;
      float dx = abs(fract((q.x + mod(row, 2.0) * 1.6) / 3.2 + 0.5) - 0.5) * 3.2;
      seam = max(joint(dy, aa.y, 0.02), joint(dx, aa.x, 0.02)) * 0.045;
    } else if (style == 2) {
      // large precast panels, 4.8 x 3.6 m: few lines, each panel a hair different
      vec2 cell = floor(q / vec2(4.8, 3.6));
      float dy = abs(fract(q.y / 3.6 + 0.5) - 0.5) * 3.6;
      float dx = abs(fract(q.x / 4.8 + 0.5) - 0.5) * 4.8;
      seam = max(joint(dy, aa.y, 0.025), joint(dx, aa.x, 0.025)) * 0.06;
      tone = (hash12(cell) - 0.5) * 0.035;
    } else if (style == 3) {
      // board-formed concrete: level boards 0.3 m high, each its own shade, a grain along it
      float board = floor(q.y / 0.3);
      float dy = abs(fract(q.y / 0.3 + 0.5) - 0.5) * 0.3;
      seam = joint(dy, aa.y, 0.006) * 0.03;
      float grain = texture2D(uBrush, vec2(q.x * 0.035, q.y * 0.9 + board * 0.37)).r;
      tone = (hash12(vec2(board, floor(q.x / 2.4))) - 0.5) * 0.04 + (grain - 0.5) * 0.03;
    } else if (style == 4) {
      // fair-faced concrete: form panels 1.8 x 0.9 m, six tie holes each
      vec2 cell = floor(q / vec2(1.8, 0.9));
      vec2 f = fract(q / vec2(1.8, 0.9)) * vec2(1.8, 0.9);
      float dy = min(f.y, 0.9 - f.y);
      float dx = min(f.x, 1.8 - f.x);
      seam = max(joint(dy, aa.y, 0.008), joint(dx, aa.x, 0.008)) * 0.05;
      tone = (hash12(cell) - 0.5) * 0.03;
      vec2 hole = vec2(0.3 + 0.6 * clamp(floor(f.x / 0.6), 0.0, 2.0), f.y < 0.45 ? 0.225 : 0.675);
      dots = 1.0 - smoothstep(0.03, 0.03 + max(aa.x, aa.y), length(f - hole));
    }
    // style 1 (plain render): nothing but the washes above
    albedo *= 1.0 + tone * k;
    albedo *= 1.0 - (seam * broken + dots * 0.18) * near * k;
  }
  col = paintLit(albedo, n, lit, br, p.y);
  if (uNightA > 0.0) col = mix(col, siteNight(albedo, n, p, sh), uNightA);
#elif KIND == 1
  // glass: dark, the sky's colour coming into it at a glancing angle (so
  // panes facing different ways differ, as the cube's modules do); a pane
  // here and there catches the light in one or two painted strokes, each
  // pane its own (a grid of 2.4 x 3.6 m panes along the facade)
  vec3 V = normalize(cameraPosition - p);
  float glance = pow(1.0 - clamp(abs(dot(V, n)), 0.0, 1.0), 2.0);
  vec3 g = mix(uGlassLo, uGlassHi, clamp(0.45 + 0.35 * n.y + (br.r - 0.5) * 0.3, 0.0, 1.0));
  g = mix(g, mix(uSkyMid, uSkyHor, 0.5) * 0.8, 0.1 + 0.4 * glance);
  vec2 q = abs(n.x) > abs(n.z) ? vec2(p.z * sign(n.x), p.y) : vec2(-p.x * sign(n.z), p.y);
  vec2 cell = floor(q / vec2(2.4, 3.6));
  vec2 f = fract(q / vec2(2.4, 3.6));
  // (by the way the facade faces, in eighths: on curved glass the normal
  // turns from pixel to pixel, and hashing it scattered the strokes into grain)
  float facing = floor(atan(n.z, n.x) * 1.27324 + 0.5);
  float h1 = hash12(cell + vec2(facing * 17.0, abs(n.y) > 0.5 ? 5.0 : 0.0));
  float h2 = hash12(cell * 1.7 + 3.1);
  float d = f.x - f.y * 0.55 + 0.275; // across a diagonal stroke
  float c0 = 0.2 + 0.6 * h2;
  float w0 = 0.05 + 0.1 * fract(h1 * 7.3);
  // (measured on the line before it wraps pane by pane: d's own jump at a
  // pane's edge made a pixel-wide bright crack down the glass)
  float aa = fwidth(q.x / 2.4 - q.y * (0.55 / 3.6)) * 1.2;
  float stroke = smoothstep(w0 + aa, w0, abs(d - c0)) * step(0.5, h1);
  float thin = smoothstep(0.022 + aa, 0.022, abs(d - c0 - w0 - 0.07)) * step(0.72, h1);
  // (a stroke fades toward the pane's lower edge, as a reflection does)
  float glint = (stroke * 0.32 + thin * 0.22) * smoothstep(0.0, 0.35, f.y);
  g += glint * mix(uSkyHor, uSun, 0.55) * mix(0.7, 1.0, lit) * (1.0 - uNight * 0.8);
  // lit rooms by night: every pane of a lit material (uLit 1), as on the
  // site; each a slightly different warmth
  vec3 room = mix(uRoom, mix(uRoom, vec3(1.0), 0.3), 0.3 + 0.5 * h2);
  col = mix(g, room, uNight * uLit * 0.9);
  // (the dark glass keeps a faint cool glow by night, as on the site)
  col += vec3(0.27, 0.36, 0.55) * 0.08 * uNight * (1.0 - uLit);
#elif KIND == 3
  // clipped hedges, cushions, grasses: each face one of the trees' leaf
  // tones by the light on it (the piece's own shade, its vertex colour,
  // lifts a hedge's top), and on every face alike, lit or in shade, clumps
  // of leaves dabbed in a step deeper (on the deepest, a step lighter).
  // (Dabs that only showed where they pushed the light across a step left
  // the shaded faces leafy and the lit ones bare.)
  vec3 bh = brushAt(p, n, 0.55);
  float ndl = dot(n, uSunDir);
  float v = ndl * 0.42 + 0.52 + (vCol.r - 1.15) * 0.45;
  v = min(v, mix(0.3, 1.0, mix(1.0, smoothstep(0.35, 0.65, sh + (br.g - 0.5) * 0.4), uShadowK)));
  float i = step(0.275, v) + step(0.435, v) + step(0.615, v) + step(0.855, v);
  float clump = smoothstep(0.5, 0.56, bh.g + (bh.b - 0.5) * 0.4);
  col = leafTone(i);
  col = mix(col, leafTone(i > 0.5 ? i - 1.0 : 1.0), clump * 0.65);
  col = mix(col, vec3(dot(col, vec3(0.299, 0.587, 0.114))) * vec3(0.96, 1.0, 1.0), 0.35 * uAloof);
#else
  // glowing pieces: their own colour, brighter as the light goes
  vec3 albedo = uColor;
  col = paintLit(albedo, n, max(lit, 0.6), br, p.y);
  col = mix(col, mix(uGlow, uGlowA, uTone), clamp(uGlowDay + uNight * 0.8 * uOn, 0.0, 1.0));
  // tone a's accent pieces by day: the site's coral, lighter where the sun
  // falls on it and deeper in the shade, as the site's own lit material is
  // (by night their glow, above, as before)
  if (uDayA > 0.5) {
    // (shaded as the site's: by how squarely the sun falls on it, not the painted terminator)
    float sun = clamp(dot(n, uSunDir), 0.0, 1.0) * lit;
    vec3 day = mix(uDayShadeA, uDayLitA, sun) * (1.0 + (br.r - 0.5) * 0.08 * (1.0 - uAloof));
    col = mix(col, day, uTone * (1.0 - uNight));
  }
#endif
#if KIND == 0
  col += uColor * lampLight(p, n, br) * (1.0 - uNightA); // (in siteNight: the site's own spotlight)
#elif KIND != 1
  col += uColor * lampLight(p, n, br);
#endif
  col = aerial(col, p);
  gl_FragColor = vec4(col, 1.0);
}
`;

/** color: tone b's; colorA: tone a's (the site's scheme), same when omitted. */
/**
 * dayA: [shade, lit], tone a's own colours by day (the accent pieces).
 * bloom: [by day, by night], how bright this light is on the site (the
 * luminance of its emissive, linear): what of it is over the site's
 * threshold glows round it (Post's bloom).
 */
export function solidMaterial(color, kind = 0, { glow = 0xffffff, glowA = glow, glowDay = 0, panel = 0, colorA = color, side = THREE.FrontSide, white = 0, lit = 0.5, vertexColors = false, dayA = null, bloom = null } = {}) {
  const m = litMaterial({
    vertexShader: SOLID_VERT,
    fragmentShader: SOLID_FRAG,
    side,
    vertexColors,
    defines: { KIND: kind },
    uniforms: {
      uColorB: { value: new THREE.Color(color) },
      uColorA: { value: new THREE.Color(colorA) },
      uGlow: { value: new THREE.Color(glow) },
      uGlowA: { value: new THREE.Color(glowA) },
      uGlowDay: { value: glowDay },
      uPanel: { value: panel },
      uWhite: { value: white },
      uLit: { value: lit },
      uOn: { value: 1 },
      uDayA: { value: dayA ? 1 : 0 },
      uDayShadeA: { value: new THREE.Color(dayA ? dayA[0] : 0) },
      uDayLitA: { value: new THREE.Color(dayA ? dayA[1] : 0) },
    },
  });
  m.userData.outline = true;
  if (bloom) m.userData.bloom = bloom;
  return m;
}

/** The site's material keys (src/three/materials.js) in style B. */
// Tone a's accent pieces (the lighthouse's bands, the home page's red parts,
// the ribbon) by night: the site's lit accent (#ff4e5a glowing, tone-mapped:
// a deep red, about #f35961), not a pale salmon.
const ACCENT_NIGHT_A = 0xff5a64;
// ... and by day: the site's coral in the shade and where the sun falls on it
// (measured off the site: about #ee585f and #f77b7e on screen)
const ACCENT_DAY_A = [0xef5058, 0xf98283];
const STRIP_LIT_A = 0xf6e1b2;

export function buildingMaterials() {
  // (colorA: the 西柚 scheme's own: building #fbf2ea, its shade #f1e0d4,
  // concrete #d2bdb0, metal #7b6f75, warm rooms #f4a28c, strips #fff1c4, trunks #4a3530)
  const wall = solidMaterial(0xfdfaf4, 0, { panel: 1, colorA: 0xfff8f2, white: 1 });
  return {
    white: wall,
    whiteShade: solidMaterial(0xefe8dc, 0, { colorA: 0xf5e9df, white: 0.6 }),
    concrete: solidMaterial(0xcfc3b0, 0, { colorA: 0xd2bdb0 }),
    metal: solidMaterial(0x5d6673, 0, { colorA: 0x7b6f75 }),
    // (as the site's: glass lit all over by night, dark glass never, the
    // windows laid on glass to be lit always)
    glass: solidMaterial(0x24324a, 1, { lit: 1 }),
    glassDark: solidMaterial(0x1b2638, 1, { lit: 0 }),
    paneNight: solidMaterial(0x1b2638, 1, { lit: 1 }),
    // (tone a: the site's lit ground floors, ~#d9907e by day, ~#d8876b by night)
    warm: solidMaterial(0xc98f5c, 2, { glow: 0xffc27a, glowA: 0xe08c70, glowDay: 0.3, colorA: 0xe0907e }),
    // (bloom: the site's emissive luminance, see solidMaterial: its strips
    // 0.76 x (0.5 + 1.2 night), the tube 0.76 x 1.8 night, bulbs 0.88 x
    // (1 + 5 night), the pad's rim 0.62 x (0.15 + 3.5 night), the beacon 0.23 x 5)
    // (tone a's strips and tube lit: the site's golden #f6e1b2, measured)
    strip: solidMaterial(0xffe1b0, 2, { glow: 0xfff0c8, glowA: STRIP_LIT_A, glowDay: 0.35, colorA: 0xfff1c4, bloom: [0.38, 1.3] }),
    // (the light tube down the corner, under the title's 致: the 西柚 scheme's
    // rind yellow, as its strip lights; in the accent coral it read as part of the lettering)
    tube: solidMaterial(0xffe7a6, 2, { glow: 0xfff1c4, glowA: STRIP_LIT_A, glowDay: 0.2, bloom: [0, 1.375] }),
    trunk: solidMaterial(0x5a4334, 0, { colorA: 0x4a3530 }),
    lamp: solidMaterial(0x4d5763, 0, { colorA: 0x6f646b }),
    bulb: solidMaterial(0xfff1d6, 2, { glow: 0xfff3d8, glowDay: 0.5, bloom: [0.88, 5.26] }),
    paper: solidMaterial(0xfbf8f2, 0, { side: THREE.DoubleSide }),
    // (the 其他 page's streamer: the accent, both sides)
    ribbon: solidMaterial(0xf2545b, 2, { glow: 0xff8a7a, glowA: ACCENT_NIGHT_A, glowDay: 0.05, dayA: ACCENT_DAY_A, side: THREE.DoubleSide }),
    // (the debate page's: the clash point's plates, the stage's line, the LED bars, the bin's lid)
    orange: solidMaterial(0xf2545b, 2, { glow: 0xff8a7a, glowA: ACCENT_NIGHT_A, glowDay: 0.05, dayA: ACCENT_DAY_A }),
    blind: solidMaterial(0xf1e6d4, 2, { glow: 0xffd2a0, glowA: 0xffc9b0, glowDay: 0 }),
    beacon: solidMaterial(0x8a2a20, 2, { glow: 0xff4a30, glowDay: 0, bloom: [0, 1.15] }),
    stone: solidMaterial(0x2a2420),
    gold: solidMaterial(0xe0ad55),
    bone: solidMaterial(0xece4d2),
    padLight: solidMaterial(0xf3d79a, 2, { glow: 0xffd27a, glowDay: 0.2, bloom: [0.09, 2.25] }),
    // (placeholders: the builder's own low-poly trees are swapped for painted ones, see WorldB.js)
    leaf: solidMaterial(0x3c6e57),
    // the 问答 page's frosted and lit panes (its low wing's maze relief)
    skyWin: solidMaterial(0xc9c4c4, 0, { colorA: 0xd4c8c6 }),
    skyWinLit: solidMaterial(0xc9c4c4, 2, { colorA: 0xd4c8c6, glow: 0xffc890, glowA: 0xffb39c, glowDay: 0 }),
    // the site's planting pieces (details.js): hedges, cushions, grasses in
    // the leaf tones; flowers in their own colours; pots, soil, gravel
    bush: solidMaterial(0x3c6e57, 3, { vertexColors: true }),
    grass: solidMaterial(0x7aa070, 3, { vertexColors: true, side: THREE.DoubleSide }),
    flower: solidMaterial(0xffffff, 0, { vertexColors: true, side: THREE.DoubleSide }),
    pot: solidMaterial(0xc8714f, 0, { colorA: 0xcf7c62 }),
    soil: solidMaterial(0x4a3426),
    gravel: solidMaterial(0xd6c4a0, 0, { colorA: 0xdccbb0 }),
  };
}
