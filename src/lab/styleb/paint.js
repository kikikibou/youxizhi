import './cm.js';
import * as THREE from 'three';

/*
 * Style B ("hand-painted"): every surface is shaded by our own shaders, in
 * display colours (no colour management, see main.js), so a hex value here is
 * what reaches the screen. Light is a warm key and a cool, lavender fill: a
 * lit side and a shadow side in a few flat tones, the edge between them
 * wandering with the brush strokes, as a background painter would lay it.
 */

const c = (hex) => new THREE.Color(hex);
const v3 = (x, y, z) => new THREE.Vector3(x, y, z).normalize();

/** Times of day: the colours and the sun of each. */
export const LOOKS = {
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
    shadowK: 1,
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
    shadowK: 0.4,
  },
};
LOOKS.day.shadowK = 1;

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
  uShadowK: { value: 1 },
  // The street lamp, lit at night: the top of its cone (x, y, z, radius)
  // and its radius on the ground; anything inside the cone catches its light.
  uLampTop: { value: new THREE.Vector4(6.5, 19.86, 13, 1.25) },
  uLampR: { value: 8.4 },
  uLampCol: { value: new THREE.Color(0xffc98c) },
  uMoonDir: { value: new THREE.Vector3(0.45, 0.42, -0.79).normalize() },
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
  U.uShadowK.value = (a.shadowK ?? 1) + ((b.shadowK ?? 1) - (a.shadowK ?? 1)) * t;
}

/** GLSL shared by the painted materials (after three's light/shadow includes). */
export const PAINT_GLSL = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uSun;
uniform vec3 uShade;
uniform vec3 uSkyTop;
uniform vec3 uSkyHor;
uniform vec3 uFog;
uniform float uFogNear;
uniform float uFogFar;
uniform float uNight;
uniform float uShadowK;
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
  float face = 0.45 + 0.55 * max(n.y, 0.0) + 0.3 * max(dot(n, normalize(vec3(uLampTop.x, uLampTop.y, uLampTop.z) - p)), 0.0);
  return uLampCol * uNight * inside * face * mix(0.75, 0.42, t);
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
  float lit = smoothstep(-0.03, 0.05, ndl + (br.r - 0.5) * 0.16);
  float castSh = smoothstep(0.38, 0.62, shadow + (br.g - 0.5) * 0.55);
  castSh = mix(1.0, castSh, uShadowK);
  return min(lit, castSh);
}

uniform vec3 uGround;
vec3 paintLit(vec3 albedo, vec3 n, float lit, vec3 br, float y) {
  float ndl = clamp(dot(n, uSunDir), 0.0, 1.0);
  vec3 a = albedo * (0.91 + 0.18 * br.r) * (0.97 + 0.06 * br.b);
  // a painter's light: a little brighter and warmer up high
  vec3 litC = a * uSun * (0.93 + 0.07 * ndl) * mix(0.95, 1.03, smoothstep(0.0, 22.0, y));
  vec3 shC = a * uShade * (0.88 + 0.12 * n.y);
  // shadowed walls near the ground pick up the lawn's warm green bounce
  float wall = 1.0 - abs(n.y);
  shC += a * uGround * 0.22 * wall * (1.0 - smoothstep(0.0, 7.0, y)) * (0.7 + 0.6 * br.g);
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
void main() {
  #include <beginnormal_vertex>
  #include <defaultnormal_vertex>
  #include <begin_vertex>
  #include <project_vertex>
  #include <worldpos_vertex>
  vec4 wp = modelMatrix * vec4(transformed, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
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
uniform vec3 uColor;
uniform vec3 uGlow;
uniform float uGlowDay;
uniform float uPanel;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
void main() {
  vec3 n = normalize(vWorldNormal);
  vec3 p = vWorldPos;
  vec3 br = brushAt(p, n, 0.05);
  float sh = getShadowMask();
  float lit = lightAmount(n, sh, br);
  vec3 col;
#if KIND == 0
  vec3 albedo = uColor;
  // a little grime low on the walls, and a warmer foot
  albedo *= mix(vec3(0.84, 0.82, 0.8), vec3(1.0), smoothstep(0.0, 2.2, p.y));
  // faint vertical weathering under the edges, like a wash
  float streak = texture2D(uBrush, vec2(p.x * 0.11 + p.z * 0.11, p.y * 0.012)).g;
  albedo *= 1.0 - smoothstep(0.55, 0.8, streak) * 0.06 * (1.0 - abs(n.y));
  // broad, soft mottling over big faces, like a second wash
  albedo *= 0.96 + 0.08 * texture2D(uBrush, (abs(n.x) > abs(n.z) ? p.zy : p.xy) * 0.013 + 0.37).g;
  // panel joints on the render, drawn as a faint, broken pencil line
  if (uPanel > 0.5 && abs(n.y) < 0.5) {
    vec2 q = abs(n.x) > abs(n.z) ? vec2(p.z, p.y) : vec2(p.x, p.y);
    float row = floor(q.y / 1.6);
    float dy = abs(fract(q.y / 1.6 + 0.5) - 0.5) * 1.6;
    float dx = abs(fract((q.x + mod(row, 2.0) * 1.6) / 3.2 + 0.5) - 0.5) * 3.2;
    vec2 aa = fwidth(q) * 0.9;
    float seam = max(1.0 - smoothstep(0.02, 0.02 + aa.y, dy), 1.0 - smoothstep(0.02, 0.02 + aa.x, dx));
    seam *= 0.45 + 0.55 * smoothstep(0.3, 0.6, br.b);
    seam *= 1.0 - smoothstep(25.0, 70.0, distance(p, cameraPosition));
    albedo *= 1.0 - seam * 0.055;
  }
  col = paintLit(albedo, n, lit, br, p.y);
#elif KIND == 1
  // glass: a deep blue that lightens toward the top of each band of panes,
  // two painted diagonal glints, the sky's colour along the top
  float band = fract((p.x + p.z) * 0.16 + p.y * 0.22);
  float glint = smoothstep(0.0, 0.025, band) * (1.0 - smoothstep(0.07, 0.1, band));
  float glint2 = smoothstep(0.28, 0.3, band) * (1.0 - smoothstep(0.31, 0.33, band));
  vec3 g = mix(vec3(0.13, 0.18, 0.28), vec3(0.3, 0.42, 0.58), clamp(0.55 + 0.5 * n.y + (br.r - 0.5) * 0.5, 0.0, 1.0));
  g = mix(g, uSkyHor * 0.75, 0.18);
  g += (glint * 0.42 + glint2 * 0.18) * mix(uSkyHor, uSun, 0.5) * mix(0.75, 1.0, lit);
  // lit rooms at dusk: warm, painted in uneven patches
  float on = step(0.45, texture2D(uBrush, floor(p.xz * 0.25 + p.y * 0.4) * 0.17).g);
  vec3 room = mix(vec3(1.0, 0.68, 0.32), vec3(1.0, 0.86, 0.55), br.r);
  col = mix(g, room, uNight * on * 0.9);
#else
  // glowing pieces: their own colour, brighter as the light goes
  vec3 albedo = uColor;
  col = paintLit(albedo, n, max(lit, 0.6), br, p.y);
  col = mix(col, uGlow, clamp(uGlowDay + uNight * 0.8, 0.0, 1.0));
#endif
#if KIND != 1
  col += uColor * lampLight(p, n, br);
#endif
  col = aerial(col, p);
  gl_FragColor = vec4(col, 1.0);
}
`;

export function solidMaterial(color, kind = 0, { glow = 0xffffff, glowDay = 0, panel = 0 } = {}) {
  const m = litMaterial({
    vertexShader: SOLID_VERT,
    fragmentShader: SOLID_FRAG,
    defines: { KIND: kind },
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uGlow: { value: new THREE.Color(glow) },
      uGlowDay: { value: glowDay },
      uPanel: { value: panel },
    },
  });
  m.userData.outline = true;
  return m;
}

/** The site's material keys (src/three/materials.js) in style B. */
export function buildingMaterials() {
  const wall = solidMaterial(0xfbf6ec, 0, { panel: 1 });
  return {
    white: wall,
    whiteShade: solidMaterial(0xe9e1d3),
    concrete: solidMaterial(0xcfc3b0),
    metal: solidMaterial(0x5d6673),
    glass: solidMaterial(0x24324a, 1),
    glassDark: solidMaterial(0x1b2638, 1),
    paneNight: solidMaterial(0x1b2638, 1),
    warm: solidMaterial(0xc98f5c, 2, { glow: 0xffc27a, glowDay: 0.12 }),
    strip: solidMaterial(0xffe1b0, 2, { glow: 0xfff0c8, glowDay: 0.35 }),
    tube: solidMaterial(0xf2545b, 2, { glow: 0xffd2a8, glowDay: 0 }),
    trunk: solidMaterial(0x5a4334),
    lamp: solidMaterial(0x4d5763),
    bulb: solidMaterial(0xfff1d6, 2, { glow: 0xfff3d8, glowDay: 0.5 }),
    paper: solidMaterial(0xfbf8f2),
  };
}
