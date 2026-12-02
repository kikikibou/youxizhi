import './cm.js';
import * as THREE from 'three';
import { U, PAINT_GLSL, litMaterial } from './paint.js';
import { rng } from './textures.js';

/*
 * The ground: a painted lawn (green in brush patches) with a pale paved
 * forecourt in front of the building, and a field of grass blades between
 * it and the camera that sway in the wind.
 */

const GROUND_VERT = /* glsl */ `
#include <common>
#include <shadowmap_pars_vertex>
varying vec3 vWorldPos;
void main() {
  #include <beginnormal_vertex>
  #include <defaultnormal_vertex>
  #include <begin_vertex>
  #include <project_vertex>
  #include <worldpos_vertex>
  vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
  #include <shadowmap_vertex>
}
`;

const GROUND_FRAG = /* glsl */ `
#include <common>
#include <packing>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
${PAINT_GLSL}
uniform vec3 uPaving;
uniform vec3 uGrassRoot;
uniform float uPaveR; // the paving starts this far from the plaza's middle (the buildings stand round its rim)
varying vec3 vWorldPos;
void main() {
  vec3 p = vWorldPos;
  vec3 n = vec3(0.0, 1.0, 0.0);
  vec3 br = texture2D(uBrush, p.xz * 0.045).rgb;
  vec3 br2 = texture2D(uBrush, p.xz * 0.011 + 0.3).rgb;
  float sh = getShadowMask();
  float lit = lightAmount(n, sh, br);
  // lawn: patches of lighter and darker green laid with a broad brush
  vec3 lawn = uGround * (0.86 + 0.26 * br2.g) * (0.94 + 0.12 * br.r);
  lawn = mix(lawn, uGrassRoot, smoothstep(0.6, 0.75, br2.r) * 0.35);
  // the paved forecourt: big slabs, joints drawn in a darker line
  vec2 slab = p.xz / vec2(3.0, 1.5);
  vec2 f = abs(fract(slab) - 0.5);
  float joint = 1.0 - smoothstep(0.46, 0.49, max(f.x, f.y));
  vec3 pave = uPaving * (0.94 + 0.1 * br.r) * mix(0.82, 1.0, joint);
  float rr = length(p.xz) + (br2.g - 0.5) * 1.6 + (br.g - 0.5) * 0.5;
  // (the lawn in the plaza's middle; paving from its rim outward, as the site's ground)
  float onPave = smoothstep(uPaveR - 0.15, uPaveR + 0.15, rr);
  // (detached: a flat, even lawn, greyer)
  lawn = mix(lawn, uGround * mix(1.0, 0.95, onPave), uAloof * 0.7);
  lawn = mix(lawn, vec3(dot(lawn, vec3(0.299, 0.587, 0.114))) * vec3(0.95, 1.0, 0.98), 0.35 * uAloof);
  vec3 albedo = mix(lawn, pave, onPave);
  vec3 col = paintLit(albedo, n, lit, br, 0.0);
  col += albedo * lampLight(p, n, br) * 1.3;
  col = aerial(col, p);
  gl_FragColor = vec4(col, 1.0);
}
`;

export function createGround() {
  const geo = new THREE.CircleGeometry(700, 64);
  geo.rotateX(-Math.PI / 2);
  const mat = litMaterial({ vertexShader: GROUND_VERT, fragmentShader: GROUND_FRAG, uniforms: { uPaveR: { value: 43.5 } } });
  mat.userData.outline = true;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

/* ------------------------------- grass blades ------------------------------ */

const BLADE_GLSL = /* glsl */ `
attribute vec3 iRoot;
attribute vec4 iBlade; // height, width, yaw, lean
attribute float iTint;
uniform float uTime;
uniform float uWind;
vec3 bladePoint() {
  float y = position.y; // 0 root .. 1 tip
  float h = iBlade.x;
  vec3 p = vec3(position.x * iBlade.y * (1.0 - y * 0.85), y * h, 0.0);
  p.z += iBlade.w * y * y * h;
  float c = cos(iBlade.z), s = sin(iBlade.z);
  p = vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z);
  // wind: a slow swell that rolls across the field, and a flutter
  float swell = sin(uTime * 1.6 - iRoot.x * 0.18 - iRoot.z * 0.1) * 0.5 + 0.5;
  float flutter = sin(uTime * 4.7 + iRoot.x * 3.1 + iRoot.z * 2.3);
  p.x += (swell * 0.28 + flutter * 0.04) * y * y * h * uWind;
  p.z += (swell * 0.1) * y * y * h * uWind;
  return iRoot + p;
}
`;

const BLADE_VERT = /* glsl */ `
#include <common>
#include <shadowmap_pars_vertex>
${BLADE_GLSL}
varying vec3 vWorldPos;
varying float vY;
varying float vTint;
void main() {
  vec4 worldPosition = vec4(bladePoint(), 1.0);
  vec4 mvPosition = viewMatrix * worldPosition;
  gl_Position = projectionMatrix * mvPosition;
  vWorldPos = worldPosition.xyz;
  vY = position.y;
  vTint = iTint;
  vec3 transformedNormal = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
  #include <shadowmap_vertex>
}
`;

const BLADE_FRAG = /* glsl */ `
#include <common>
#include <packing>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
${PAINT_GLSL}
uniform vec3 uGrassRoot;
uniform vec3 uGrassTip;
varying vec3 vWorldPos;
varying float vY;
varying float vTint;
void main() {
  float sh = getShadowMask();
  vec3 br = texture2D(uBrush, vWorldPos.xz * 0.05).rgb;
  float lit = mix(1.0, smoothstep(0.38, 0.62, sh + (br.g - 0.5) * 0.5), uShadowK);
  vec3 albedo = mix(uGrassRoot, uGrassTip, smoothstep(0.0, 1.0, vY) * (0.7 + 0.5 * vTint));
  albedo = mix(albedo, uGround, 0.25 * (1.0 - vY));
  vec3 col = mix(albedo * uShade * 0.95, albedo * uSun * (0.95 + 0.1 * vY), lit);
  col += (albedo + 0.15) * lampLight(vWorldPos, vec3(0.0, 1.0, 0.0), br) * (0.6 + 0.6 * vY);
  col = aerial(col, vWorldPos);
  gl_FragColor = vec4(col, 1.0);
}
`;

const BLADE_MASK_VERT = /* glsl */ `
${BLADE_GLSL}
void main() { gl_Position = projectionMatrix * viewMatrix * vec4(bladePoint(), 1.0); }
`;

/**
 * Blades scattered over `areas`: [{ x0, x1, z0, z1, share }], `count` in all.
 * Kept off the forecourt (z < paveEdge).
 */
export function createGrass({ count = 24000, areas, paveR = 43.5, seed = 7, clear = [] }) {
  const r = rng(seed);
  // one blade: a narrow, tapering strip in three segments
  const pos = [];
  const idx = [];
  const segs = 3;
  for (let i = 0; i <= segs; i++) {
    const y = i / segs;
    pos.push(-0.5, y, 0, 0.5, y, 0);
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  const root = new Float32Array(count * 3);
  const blade = new Float32Array(count * 4);
  const tint = new Float32Array(count);
  const total = areas.reduce((s, a) => s + a.share, 0);
  const v = new THREE.Vector3();
  let n = 0;
  // (areas picked at random per blade, so a lower quality can simply draw
  // the first part of the list and still cover every area evenly)
  for (let tries = 0; tries < count * 1.3 && n < count; tries++) {
    let pick = r() * total;
    const a = areas.find((q) => (pick -= q.share) <= 0) || areas[areas.length - 1];
    {
      v.set(a.x0 + r() * (a.x1 - a.x0), 0, a.z0 + r() * (a.z1 - a.z0));
      if (a.m) v.applyMatrix4(a.m);
      const x = v.x;
      const z = v.z;
      if (Math.hypot(x, z) > paveR + (r() - 0.5) * 1.2) continue;
      // (none right at a camera's feet: a blade a metre off fills the picture)
      if (clear.some((c) => Math.hypot(x - c[0], z - c[1]) < c[2])) continue;
      // tufts: some blades taller, clumped
      const tall = (r() < 0.12 ? 1.7 : 1) * (a.tall ?? 1);
      root.set([x, 0, z], n * 3);
      blade.set([(0.28 + r() * 0.42) * tall, 0.05 + r() * 0.05, r() * 6.28, 0.15 + r() * 0.35], n * 4);
      tint[n] = r();
      n++;
    }
  }
  geo.setAttribute('iRoot', new THREE.InstancedBufferAttribute(root, 3));
  geo.setAttribute('iBlade', new THREE.InstancedBufferAttribute(blade, 4));
  geo.setAttribute('iTint', new THREE.InstancedBufferAttribute(tint, 1));
  geo.instanceCount = n;
  // (round all the blades: three skips them when they are out of sight)
  const box = new THREE.Box3();
  for (let i = 0; i < n; i++) box.expandByPoint(v.set(root[i * 3], 0, root[i * 3 + 2]));
  geo.boundingSphere = box.isEmpty() ? new THREE.Sphere(new THREE.Vector3(), 1) : box.getBoundingSphere(new THREE.Sphere());
  geo.boundingSphere.radius += 3;
  const mat = litMaterial({ vertexShader: BLADE_VERT, fragmentShader: BLADE_FRAG, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.userData.maskMaterial = new THREE.ShaderMaterial({
    vertexShader: BLADE_MASK_VERT,
    fragmentShader: 'void main() { gl_FragColor = vec4(0.5, 0.5, 1.0, 0.5); }',
    uniforms: { uTime: U.uTime, uWind: U.uWind },
    side: THREE.DoubleSide,
  });
  return { mesh, count: n };
}
