import './cm.js';
import * as THREE from 'three';
import { SEA } from '../three/sea.js';
import { U } from './paint.js';

/*
 * A painted sea behind the 其他 page (where the site has its sea, sea.js):
 * the water in a few flat tones — the sky's colour toward the horizon, a
 * deeper one near the shore — broken by short level strokes of light and
 * shade that drift slowly, as a background painter lays waves; under the sun
 * a column of bright dashes. Far off, the haze takes it (aerial).
 */

const VERT = /* glsl */ `
varying vec3 vWorldPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAG = /* glsl */ `
uniform vec3 uSkyTop;
uniform vec3 uSkyMid;
uniform vec3 uSkyHor;
uniform vec3 uSea;
uniform vec3 uSun;
uniform vec3 uSunDir;
uniform vec3 uFog;
uniform float uFogNear;
uniform float uFogFar;
uniform float uNight;
uniform float uTime;
uniform float uAloof;
uniform sampler2D uBrush;
varying vec3 vWorldPos;
void main() {
  vec3 p = vWorldPos;
  vec3 V = normalize(cameraPosition - p);
  float dist = distance(p, cameraPosition);
  // grazing (far) water mirrors the sky near the horizon; steep (near) water
  // shows its own deeper colour: in three flat bands, their edges brushed
  float graze = 1.0 - clamp(V.y * 3.2, 0.0, 1.0);
  vec2 drift = vec2(uTime * 0.6, uTime * 0.15);
  vec3 br = texture2D(uBrush, (p.xz + drift) * vec2(0.012, 0.05)).rgb;
  float g = graze + (br.r - 0.5) * 0.18 * (1.0 - uAloof);
  vec3 col = uSea;
  col = mix(col, mix(uSea, uSkyMid, 0.55), smoothstep(0.42, 0.46, g));
  col = mix(col, mix(uSkyMid, uSkyHor, 0.5), smoothstep(0.78, 0.82, g));
  // waves: short level strokes, lighter and darker, smaller with distance
  float scale = 1.0 / (1.0 + dist * 0.012);
  vec3 w = texture2D(uBrush, (p.xz + drift * 1.6) * vec2(0.035, 0.16) * scale + 0.3).rgb;
  float lite = smoothstep(0.66, 0.7, w.r) * (1.0 - uAloof * 0.7);
  float dark = smoothstep(0.7, 0.74, 1.0 - w.g) * (1.0 - uAloof * 0.7);
  col = mix(col, mix(col, uSkyHor, 0.55), lite * 0.6);
  col = mix(col, col * 0.86, dark * 0.5);
  // the sun's path: bright dashes where the water mirrors it
  vec3 R = reflect(-V, vec3(0.0, 1.0, 0.0));
  float s = max(dot(R, uSunDir), 0.0);
  float path = smoothstep(0.9, 0.99, s) * smoothstep(0.55, 0.62, w.b + (s - 0.95) * 2.0);
  col = mix(col, mix(uSun, vec3(1.0), 0.4), path * 0.8 * (1.0 - uNight));
  // far off, into the haze of the horizon
  col = mix(col, uFog, smoothstep(uFogNear, uFogFar, dist) * 0.88);
  gl_FragColor = vec4(col, 1.0);
}
`;

/** The sea in the 其他 page's own frame (quay line at SEA.quay), as the site's. */
export function createSea() {
  const geo = new THREE.PlaneGeometry(SEA.width, SEA.depth);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0.04, SEA.quay - SEA.depth / 2);
  const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: U });
  // (in the lines' normal pass as itself: left out, the lines were found on
  // the ground under it, seen edge-on, and drawn over the water)
  mat.userData.outline = true;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return mesh;
}
