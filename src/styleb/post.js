import './cm.js';
import * as THREE from 'three';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { U } from './paint.js';
import { TONE_A_GLSL } from '../three/typography.js';

/*
 * The finishing pass:
 *  - the street lamp's beam: inside its cone (a mask drawn from the cone's
 *    shape) the picture shows the other time of day, rendered in a second
 *    pass limited to the cone's box on screen (as the live site does it);
 *  - ink lines found from a normal + depth pass (outlined surfaces write
 *    alpha 1, leaves and grass 0.5 = "no ink here", the sky 0), in a
 *    graphite grey, like pencil under a wash (INK_FRAG, a pass of its own
 *    at the picture's size); their steps then
 *    smoothed along the line (FXAA: the normal pass isn't multisampled, so
 *    a line keeps to the pixel grid, and its steps crawl as the camera moves);
 *  - a watercolour finish: washes darken a little at their edges, pigment
 *    settles into the paper's tooth;
 *  - the lettering, drawn sharp at the screen's own resolution in a pass of
 *    its own (tText; as the site draws it, World.renderText; already in
 *    the site's tone-mapped colours: crispA in WorldB.js), laid in last,
 *    over everything below, with the site's own grain and vignette;
 *  - the site's glow (World.js's bloom, with its numbers): round the lights
 *    by night, and a soft haze over the bright parts while the light
 *    changes; under the lettering, as on the site;
 *  - the glow round the lamp's lens, a light grade and a soft vignette
 *    (on the picture; the lettering keeps the site's colours).
 */

// How bright a light is on the site (its emissive luminance, linear; see
// solidMaterial's `bloom`) rides in the normal pass's alpha: outlined
// surfaces write 1 there, and a light 1 - 0.35 * bright / 8 (so still over
// the lines' 0.6 for "outlined"; leaves write 0.5, the sky 0). (Not in the
// picture's own alpha: the leaves' alpha-to-coverage writes theirs there.)
const GLOW_SPAN = 8;

// The picture back in the site's linear light, before its tone curve (as
// typography.js's toneA; near enough: the curve's desaturation of the
// brightest left out, and a white taken as no more than 1.5); for adding
// the glow through that curve (FRAG)
const UNTONE_GLSL = /* glsl */ `
vec3 untone(vec3 col, float exposure) {
  vec3 c = mix(pow((col + 0.055) / 1.055, vec3(2.4)), col / 12.92, vec3(lessThanEqual(col, vec3(0.04045))));
  float pk = max(c.r, max(c.g, c.b));
  if (pk > 0.76) c *= min(0.0576 / (1.0 - min(pk, 0.995)) - 0.24 + 0.76, 1.5) / pk;
  float y = min(c.r, min(c.g, c.b));
  c += y < 0.04 ? sqrt(max(y, 0.0) / 6.25) - y : 0.04;
  return c / exposure;
}
`;
const GLOW_K = 0.35;

/*
 * The bloom's bright pass, read straight from the picture (at half its
 * size): the lettering laid in, as the site's bloom source has it; each
 * pixel as bright as it is on the site: the picture's own (back to linear
 * light) or, for a light, its emissive's; then the site's threshold.
 */
const BRIGHT_FRAG = /* glsl */ `
uniform sampler2D tColor;
uniform sampler2D tNormal;
uniform sampler2D tText;
uniform vec2 uNormalRes;
uniform float uThreshold;
uniform float uKnee;
varying vec2 vUv;
const vec3 W = vec3(0.2126, 0.7152, 0.0722);
vec3 lin(vec3 c) { return mix(pow((c + 0.055) / 1.055, vec3(2.4)), c / 12.92, vec3(lessThanEqual(c, vec3(0.04045)))); }
// one normal-pass pixel: its light's brightness (0: not a light)
float bright(ivec2 q) {
  float a = texelFetch(tNormal, clamp(q, ivec2(0), ivec2(uNormalRes) - 1), 0).a;
  return a > 0.6 ? (1.0 - a) / ${GLOW_K.toFixed(2)} * ${GLOW_SPAN.toFixed(1)} : 0.0;
}
void main() {
  vec3 c = texture2D(tColor, vUv).rgb;
  vec4 t = texture2D(tText, vUv);
  c = c * (1.0 - t.a) + t.rgb;
  // (the four normal-pass pixels under this one, each read on its own:
  // blending their alphas would make up lights between leaves and walls)
  ivec2 q = ivec2(floor(vUv * uNormalRes - 0.5));
  float e = 0.25 * (bright(q) + bright(q + ivec2(1, 0)) + bright(q + ivec2(0, 1)) + bright(q + ivec2(1, 1)));
  // (the rest as bright as it shows, in linear light: not back through the
  // site's tone curve, the painted walls are whiter than the site's and that
  // made them far brighter than its)
  c = lin(c);
  float L = dot(c, W);
  vec3 src = c;
  float v = L;
  if (e > L) {
    // a light: its own colour, deeper than its look on screen (the site's
    // glow carries the emissive's colour, the tone curve whitens the light
    // itself); a white-hot one glows warm, as the site's lamps do (their
    // emissive is a warm white, #fff0c8)
    vec3 h = pow(c, vec3(1.6));
    float hi = max(h.r, max(h.g, h.b));
    float sat = 1.0 - min(h.r, min(h.g, h.b)) / max(hi, 1e-3);
    h = mix(vec3(1.0, 0.87, 0.58) * hi, h, smoothstep(0.15, 0.5, sat));
    src = h * (e / max(dot(h, W), 1e-3));
    v = e;
  }
  gl_FragColor = vec4(src * smoothstep(uThreshold, uThreshold + uKnee, v), 1.0);
}
`;

// Post.hold: no depth written where the mask, read over the 5 × 5 pixels
// round this one, shows anything of the other time.
const HOLD_FRAG = /* glsl */ `
uniform sampler2D tMask;
uniform vec2 uPx;
varying vec2 vUv;
void main() {
  float m = 0.0;
  for (int i = -1; i <= 1; i++)
    for (int j = -1; j <= 1; j++) m = max(m, texture2D(tMask, vUv + vec2(float(i), float(j)) * 1.5 * uPx).r);
  if (m > 0.0) discard;
  gl_FragColor = vec4(0.0);
}
`;

const VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const INK_FRAG = /* glsl */ `
uniform sampler2D tColor;
uniform sampler2D tOther;
uniform sampler2D tMask;
uniform sampler2D tNormal;
uniform sampler2D tDepth;
uniform sampler2D uBrush;
uniform vec2 uRes;
uniform float uNear;
uniform float uFar;
uniform float uLine;    // line width in pixels
uniform vec2 uTan;      // the camera's tan(half the field of view), across and up
uniform float uInk;     // 0 = no lines
uniform float uBeam;    // 0 = no beam
uniform float uWet;
uniform float uAloof;
varying vec2 vUv;

float viewZ(ivec2 q) {
  float d = texelFetch(tDepth, q, 0).r * 2.0 - 1.0;
  return (2.0 * uNear * uFar) / (uFar + uNear - d * (uFar - uNear));
}
float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
// two normals of the same face
float same(vec3 a, vec3 b) { return 1.0 - smoothstep(0.1, 0.25, 1.0 - dot(a, b)); }
vec3 normalAt(ivec2 q) { return normalize(texelFetch(tNormal, clamp(q, ivec2(0), ivec2(uRes) - 1), 0).xyz * 2.0 - 1.0); }
vec3 picture(vec2 uv) {
  vec3 c = texture2D(tColor, uv).rgb;
  if (uBeam > 0.0) c = mix(c, texture2D(tOther, uv).rgb, clamp(texture2D(tMask, uv).r, 0.0, 1.0) * uBeam);
  return c;
}

void main() {
  vec2 px = 1.0 / uRes;
  vec3 col = picture(vUv);

  // watercolour: a wash pools a little darker along its edge
  if (uWet > 0.0) {
    vec2 o = px * 2.5;
    // (from the main picture only: four reads, not twelve)
    float around = (lum(texture2D(tColor, vUv + vec2(o.x, 0.0)).rgb) + lum(texture2D(tColor, vUv - vec2(o.x, 0.0)).rgb) +
                    lum(texture2D(tColor, vUv + vec2(0.0, o.y)).rgb) + lum(texture2D(tColor, vUv - vec2(0.0, o.y)).rgb)) * 0.25;
    float here = lum(texture2D(tColor, vUv).rgb);
    float pool = max(around - here, 0.0);
    col *= 1.0 - smoothstep(0.0, 0.25, pool) * 0.22 * uWet * (1.0 - uAloof);
  }

  if (uInk > 0.0) {
    // Read pixel by pixel (this pass is drawn at the normal pass's size), at
    // whole-pixel offsets: whether an edge is found must not depend on where
    // it falls inside a pixel, or a line near the threshold comes out dotted
    // and the dots crawl as the camera moves. (Lines used to wobble and break
    // by a brush texture fixed to the screen: the same crawl; gone. The
    // finishing pass smooths the lines' steps, FXAA.)
    // Thin things: a face only a pixel wide here and there (a column's side
    // seen almost edge-on, a rail's underside) came and went as the camera
    // moved, and the line where it meets the next face with it, in dashes.
    // So a crease is drawn by how wide its faces are (none for a face a
    // pixel wide, half for two, whole from three; a strip whose width wavers
    // gives a line that wavers a little in weight, not one that comes and
    // goes), and fades as its faces turn edge-on; thin parts keep their
    // outline from the step in depth, which doesn't break up.
    ivec2 P = ivec2(gl_FragCoord.xy);
    vec3 ray = normalize(vec3(((vec2(P) + 0.5) / uRes * 2.0 - 1.0) * uTan, -1.0));
    ivec2 hiP = ivec2(uRes) - 1;
    vec4 nC = texelFetch(tNormal, P, 0);
    float e = 0.0;
    if (nC.a > 0.6) {
      float zC = viewZ(P);
      float wC = 1.0 / zC;
      vec3 n0 = normalize(nC.xyz * 2.0 - 1.0);
      int k = max(1, int(uLine + 0.5));
      ivec2 dirs[8];
      dirs[0] = ivec2(k, 0); dirs[1] = ivec2(0, k); dirs[2] = ivec2(k, k); dirs[3] = ivec2(k, -k);
      dirs[4] = -dirs[0]; dirs[5] = -dirs[1]; dirs[6] = -dirs[2]; dirs[7] = -dirs[3];
      // the eight neighbours (a: 1 outlined, 0.5 leaves, 0 sky) and how far
      // each is (1/depth)
      vec4 N1[8];
      float W1[8];
      for (int i = 0; i < 8; i++) {
        ivec2 q = clamp(P + dirs[i], ivec2(0), hiP);
        N1[i] = texelFetch(tNormal, q, 0);
        N1[i].xyz = normalize(N1[i].xyz * 2.0 - 1.0);
        W1[i] = N1[i].a > 0.6 ? 1.0 / viewZ(q) : wC; // (not outlined: taken as flat)
      }
      for (int i = 0; i < 8; i++) {
        vec4 nN = N1[i];
        if (nN.a < 0.4) {
          e = 1.0; // against the sky
        } else if (nN.a > 0.6) {
          int j = (i + 4) % 8; // the other side
          if (i % 4 < 2) {
            // (creases along the axes only; how wide the faces are is read
            // only where there is one: few pixels)
            vec3 n1 = nN.xyz;
            float seen = min(abs(dot(n0, ray)), abs(dot(n1, ray)));
            float c = smoothstep(0.2, 0.45, 1.0 - dot(n0, n1)) * smoothstep(0.1, 0.25, seen);
            if (c > e) {
              ivec2 d = dirs[i];
              float wide = same(n1, normalAt(P + 2 * d)) * (0.5 + 0.5 * same(n1, normalAt(P + 3 * d))) *
                           same(n0, N1[j].xyz) * (0.5 + 0.5 * same(n0, normalAt(P - 2 * d)));
              e = max(e, c * wide);
            }
          }
          // depth: the neighbour farther than the surface here would put it,
          // by a fraction of a percent (enough for a column standing proud
          // of its glass). (1/depth runs straight across a flat face on
          // screen, so it is foretold from the pixel on the other side: a
          // face seen edge-on, the ground or the sea far off, isn't taken for
          // an edge)
          e = max(e, smoothstep(0.004, 0.01, ((2.0 * wC - W1[j]) - W1[i]) / wC));
        }
      }
      // fainter far off
      e *= 1.0 - smoothstep(90.0, 320.0, zC);
    }
    // graphite: the local colour, darkened and greyed
    // a light graphite line, a little of the local colour darkened (lighter
    // still, and colder, when detached)
    vec3 ink = mix(col * vec3(0.5, 0.46, 0.49), vec3(0.42, 0.41, 0.43), 0.3);
    ink = mix(ink, col * vec3(0.6, 0.63, 0.68), uAloof * 0.5);
    col = mix(col, ink, e * mix(0.34, 0.3, uAloof) * uInk);
  }
  gl_FragColor = vec4(col, 1.0);
}
`;

const FRAG = /* glsl */ `
uniform sampler2D tInked; // INK_FRAG's picture (at its own size, uRes)
uniform sampler2D tMask;
uniform sampler2D tText;  // the lettering, premultiplied, at the screen's resolution
uniform sampler2D uBrush;
uniform vec2 uRes;
uniform float uFxaa;    // 1: smooth the lines' steps
uniform float uBeam;    // 0 = no beam
uniform vec2 uGlowPos;  // the lamp's lens on screen (px)
uniform float uGlowR;
uniform vec3 uGlowCol;
uniform float uGlowK;
uniform float uWet;
uniform float uAloof;
uniform sampler2D tBloom; // the site's glow (linear light), see Post.renderBloom
uniform float uBloom;
uniform float uToneExp;
uniform float uSplitOn;   // the debate page's split line, drawn over the picture
uniform vec2 uSplitO;     // a point on it (aspect NDC)
uniform vec2 uSplitD;     // its direction
uniform vec3 uSplitCol;
uniform float uPaper;     // 0: no paper grain or vignette (the site's 颗粒/暗角 switch)
varying vec2 vUv;

float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
// (World's finalShader's grain hash, for the lettering)
float hashA(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
${TONE_A_GLSL}
${UNTONE_GLSL}

// The lines' steps smoothed along the line: FXAA (NVIDIA's, as three's
// FXAAShader has it), its thresholds a little higher so the brushwork is
// left alone and only lines, outlines and shadow edges are touched.
const float FX_STEP[5] = float[5](1.5, 2.0, 2.0, 2.0, 4.0);
float fxL(vec2 uv) { return lum(texture2D(tInked, uv).rgb); }
vec3 fxaa(vec2 uv, vec2 t) {
  vec3 mC = texture2D(tInked, uv).rgb;
  float m = lum(mC);
  float n = fxL(uv + vec2(0.0, t.y));
  float s = fxL(uv - vec2(0.0, t.y));
  float e = fxL(uv + vec2(t.x, 0.0));
  float w = fxL(uv - vec2(t.x, 0.0));
  float hi = max(max(max(n, e), max(s, w)), m);
  float con = hi - min(min(min(n, e), min(s, w)), m);
  if (con < max(0.0625, 0.125 * hi)) return mC;
  float ne = fxL(uv + t);
  float nw = fxL(uv + vec2(-t.x, t.y));
  float se = fxL(uv + vec2(t.x, -t.y));
  float sw = fxL(uv - t);
  // a pixel standing out from all round it (a thin line's own): blended a little
  float f = smoothstep(0.0, 1.0, clamp(abs((2.0 * (n + e + s + w) + ne + nw + se + sw) / 12.0 - m) / con, 0.0, 1.0));
  float pixBlend = f * f * 0.5;
  // the edge's direction, and which side of this pixel it runs
  bool isH = abs(n + s - 2.0 * m) * 2.0 + abs(ne + se - 2.0 * e) + abs(nw + sw - 2.0 * w) >=
             abs(e + w - 2.0 * m) * 2.0 + abs(ne + nw - 2.0 * n) + abs(se + sw - 2.0 * s);
  float pL = isH ? n : e;
  float nL = isH ? s : w;
  float st = isH ? t.y : t.x;
  float opp = pL;
  float grad = abs(pL - m);
  if (abs(pL - m) < abs(nL - m)) {
    st = -st;
    opp = nL;
    grad = abs(nL - m);
  }
  // walk along it both ways to where it ends
  vec2 uvE = uv + (isH ? vec2(0.0, st) : vec2(st, 0.0)) * 0.5;
  vec2 es = isH ? vec2(t.x, 0.0) : vec2(0.0, t.y);
  float eL = (m + opp) * 0.5;
  float gT = grad * 0.25;
  vec2 pUv = uvE + es;
  vec2 nUv = uvE - es;
  float pD = fxL(pUv) - eL;
  float nD = fxL(nUv) - eL;
  bool pEnd = abs(pD) >= gT;
  bool nEnd = abs(nD) >= gT;
  for (int i = 0; i < 5; i++) {
    if (pEnd && nEnd) break;
    if (!pEnd) {
      pUv += es * FX_STEP[i];
      pD = fxL(pUv) - eL;
      pEnd = abs(pD) >= gT;
    }
    if (!nEnd) {
      nUv -= es * FX_STEP[i];
      nD = fxL(nUv) - eL;
      nEnd = abs(nD) >= gT;
    }
  }
  if (!pEnd) pUv += es * 8.0;
  if (!nEnd) nUv -= es * 8.0;
  float pDist = isH ? pUv.x - uv.x : pUv.y - uv.y;
  float nDist = isH ? uv.x - nUv.x : uv.y - nUv.y;
  bool toward = (pDist <= nDist ? pD : nD) >= 0.0;
  float edgeBlend = toward == (m - eL >= 0.0) ? 0.0 : 0.5 - min(pDist, nDist) / (pDist + nDist);
  float b = max(pixBlend, edgeBlend);
  return texture2D(tInked, uv + (isH ? vec2(0.0, st) : vec2(st, 0.0)) * b).rgb;
}

void main() {
  vec3 col = uFxaa > 0.5 ? fxaa(vUv, 1.0 / uRes) : texture2D(tInked, vUv).rgb;

  // the site's glow, added as the site adds it: in linear light, before its
  // tone curve (so a light's own bright face doesn't burn out to white: what
  // the curve makes of the glow is added to the picture); not inside the
  // beam, which shows the other time of day; under the lettering
  if (uBloom > 0.5) {
    float keep = uBeam > 0.0 ? 1.0 - clamp(texture2D(tMask, vUv).r, 0.0, 1.0) * uBeam : 1.0;
    vec3 x = untone(col, uToneExp);
    col += toneA(x + texture2D(tBloom, vUv).rgb * keep, uToneExp) - toneA(x, uToneExp);
  }

  // the lamp's lens: a soft glow (over the lines, as light is; under the
  // lettering: its wide halo reached letters the site's own glow hardly
  // touches, and lit them pale)
  if (uGlowK > 0.0) {
    vec2 d = (vUv * uRes - uGlowPos) / uGlowR;
    float r2 = dot(d, d);
    col += uGlowCol * uGlowK * (exp(-r2) * 0.55 + exp(-r2 * 0.08) * 0.18);
  }

  // the split line (as the site draws it: a thin stroke in the accent, under
  // the lettering)
  if (uSplitOn > 0.0) {
    float aspect = uRes.x / uRes.y;
    vec2 sp = vec2((vUv.x * 2.0 - 1.0) * aspect, vUv.y * 2.0 - 1.0) - uSplitO;
    float dl = abs(sp.x * uSplitD.y - sp.y * uSplitD.x);
    float wpx = 2.0 / uRes.y; // one pixel in these units
    float line = 1.0 - smoothstep(0.0032 * mix(1.0, 0.6, uAloof), 0.0032 * mix(1.0, 0.6, uAloof) + wpx, dl);
    col = mix(col, uSplitCol, line * 0.95 * uSplitOn);
  }

  // grade: a touch more colour
  float l = lum(col);
  col = mix(vec3(l), col, mix(1.08, 0.94, uAloof));
  // detached: brighter and colder overall
  col = mix(col, col * vec3(0.97, 1.0, 1.04) * 1.03, uAloof);
  // paper: grain and a faint tooth, the pigment settling more in the darks
  vec3 paper = texture2D(uBrush, vUv * uRes / 380.0 + 0.5).rgb;
  col *= 1.0 + (-0.015 + ((paper.b - 0.5) * 0.05 + (paper.g - 0.5) * 0.02) * (0.6 + 0.8 * (1.0 - l)) * (0.6 + 0.4 * uWet)) * uPaper;
  // vignette
  vec2 v = vUv - 0.5;
  col *= 1.0 - dot(v, v) * 0.22 * (1.0 - uAloof) * uPaper;

  // The lettering, over all that, finished as the site's last pass finishes
  // it (World's finalShader): its grain and its vignette, which is stronger
  // than the picture's. (Laid in before the grade, paper, lens glow and the
  // picture's lighter vignette, the titles came out brighter and redder
  // than the site's towards the screen's edges, 2026-12-05.)
  vec4 t = texture2D(tText, vUv);
  vec3 letters = t.rgb + (hashA(floor(gl_FragCoord.xy)) - 0.5) * 0.03 * uPaper * t.a;
  col = col * (1.0 - t.a) + letters * (1.0 - dot(v, v) * 0.55 * uPaper);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

export class Post {
  constructor(renderer, { samples = 4 } = {}) {
    this.renderer = renderer;
    this.samples = samples;
    this.color = this.makeColor(samples);
    this.other = new THREE.WebGLRenderTarget(2, 2, { samples, type: THREE.UnsignedByteType });
    this.mask = new THREE.WebGLRenderTarget(2, 2, { samples, depthBuffer: false });
    this.normal = this.makeNormal();
    this.normalMat = new THREE.MeshNormalMaterial();
    // the picture with its washes and lines, at its own size (INK_FRAG)
    this.inked = new THREE.WebGLRenderTarget(2, 2, { depthBuffer: false, type: THREE.UnsignedByteType });
    this.inkMat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: INK_FRAG,
      uniforms: {
        tColor: { value: this.color.texture },
        tOther: { value: this.other.texture },
        tMask: { value: this.mask.texture },
        tNormal: { value: this.normal.texture },
        tDepth: { value: this.normal.depthTexture },
        uBrush: U.uBrush,
        uRes: { value: new THREE.Vector2(2, 2) },
        uNear: { value: 0.1 },
        uFar: { value: 1000 },
        uLine: { value: 1 },
        uTan: { value: new THREE.Vector2(1, 1) },
        uInk: { value: 1 },
        uBeam: { value: 0 },
        uWet: { value: 1 },
        uAloof: U.uAloof,
      },
      depthTest: false,
      depthWrite: false,
    });
    this.inkQuad = new FullScreenQuad(this.inkMat);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        tInked: { value: this.inked.texture },
        tMask: { value: this.mask.texture },
        tText: { value: null },
        uBrush: U.uBrush,
        uRes: { value: new THREE.Vector2(2, 2) },
        uFxaa: { value: 1 },
        uBeam: { value: 0 },
        uGlowPos: { value: new THREE.Vector2() },
        uGlowR: { value: 10 },
        uGlowCol: U.uHalo,
        uGlowK: { value: 0 },
        uWet: { value: 1 },
        uAloof: U.uAloof,
        tBloom: { value: null },
        uBloom: { value: 0 },
        uToneExp: U.uToneExp,
        uSplitOn: { value: 0 },
        uSplitO: { value: new THREE.Vector2() },
        uSplitD: { value: new THREE.Vector2(0, 1) },
        uSplitCol: { value: new THREE.Color(0xf2545b) },
        uPaper: { value: 1 },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    this.quad.frustumCulled = false;
    this.qScene = new THREE.Scene();
    this.qScene.add(this.quad);
    this.qCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.ink = true;
    this.swap = [];
    this.size = new THREE.Vector2(2, 2);
    this.masked = false; // (whether the mask holds anything: cleared once the reveal is gone)
    this.other.resolveDepthBuffer = this.mask.resolveDepthBuffer = false;
    // The other time of day is drawn only where the mask shows it, not in all
    // of its box (a lamp's cone, the 消遣 page's ribbons: its box is often the
    // whole screen, and drawing the town a second time over it cost about as
    // much as the first): drawn before anything else of that pass, this holds
    // the depth at the near plane wherever the mask (a little grown: the
    // picture reads the other time with its neighbours' share) is empty, and
    // the town there fails the depth test before it is painted. It sits in the
    // town's scene (WorldB), unseen but in that pass: a render of its own
    // would end with the samples resolved and thrown away (three.js).
    this.hold = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, -1.0, 1.0); }`,
        fragmentShader: HOLD_FRAG,
        uniforms: { tMask: { value: this.mask.texture }, uPx: { value: new THREE.Vector2(0.5, 0.5) } },
        depthFunc: THREE.AlwaysDepth,
        colorWrite: false,
      }),
    );
    this.hold.frustumCulled = false;
    this.hold.renderOrder = -1e9;
    this.hold.visible = false;

    // the site's glow (World.js: an UnrealBloomPass, its last step left out;
    // here its bright pass reads the picture directly, see BRIGHT_FRAG)
    this.bloom = new UnrealBloomPass(new THREE.Vector2(2, 2), 0, 0.4, 0.9);
    this.bloom.highPassUniforms.smoothWidth.value = 0.9;
    this.bloomOn = false;
    this.brightMat = new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: BRIGHT_FRAG,
      uniforms: {
        tColor: { value: this.color.texture },
        tNormal: { value: this.normal.texture },
        tText: this.mat.uniforms.tText,
        uNormalRes: { value: new THREE.Vector2(2, 2) },
        uThreshold: { value: 0.9 },
        uKnee: { value: 0.9 },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.bloomQuad = new FullScreenQuad(null);
    this.mat.uniforms.tBloom.value = this.bloom.renderTargetsHorizontal[0].texture;
    this.glowMats = []; // the lights' normal-pass materials (collect)
  }

  /**
   * The glow's settings for this frame (World.updatePost's numbers):
   * n the time of day (0 day, 1 night), on the 夜间光晕 switch.
   */
  setBloom(n, on) {
    const b = this.bloom;
    const haze = Math.pow(Math.sin(Math.PI * n), 1.5);
    b.strength = 0.45 * n + 0.42 * haze;
    b.threshold = THREE.MathUtils.lerp(0.9, 0.78, haze);
    b.highPassUniforms.smoothWidth.value = THREE.MathUtils.lerp(0.9, 0.01, haze);
    b.radius = THREE.MathUtils.lerp(0.4, 0.6, Math.max(n, haze));
    this.bloomOn = on && b.strength > 0.004;
  }

  /** World.renderBloom, the bright pass swapped for BRIGHT_FRAG. */
  renderBloom() {
    const b = this.bloom;
    const r = this.renderer;
    const quad = this.bloomQuad;
    const autoClear = r.autoClear;
    const clear = r.getClearColor(new THREE.Color());
    const alpha = r.getClearAlpha();
    r.autoClear = false;
    r.setClearColor(0x000000, 0);
    const hp = this.brightMat.uniforms;
    hp.tColor.value = this.color.texture;
    hp.uThreshold.value = b.threshold;
    hp.uKnee.value = b.highPassUniforms.smoothWidth.value;
    quad.material = this.brightMat;
    r.setRenderTarget(b.renderTargetBright);
    r.clear();
    quad.render(r);
    let input = b.renderTargetBright;
    for (let i = 0; i < b.nMips; i++) {
      const m = b.separableBlurMaterials[i];
      quad.material = m;
      m.uniforms.colorTexture.value = input.texture;
      m.uniforms.direction.value = UnrealBloomPass.BlurDirectionX;
      r.setRenderTarget(b.renderTargetsHorizontal[i]);
      r.clear();
      quad.render(r);
      m.uniforms.colorTexture.value = b.renderTargetsHorizontal[i].texture;
      m.uniforms.direction.value = UnrealBloomPass.BlurDirectionY;
      r.setRenderTarget(b.renderTargetsVertical[i]);
      r.clear();
      quad.render(r);
      input = b.renderTargetsVertical[i];
    }
    const cm = b.compositeMaterial;
    quad.material = cm;
    cm.uniforms.bloomStrength.value = b.strength;
    cm.uniforms.bloomRadius.value = b.radius;
    cm.uniforms.bloomTintColors.value = b.bloomTintColors;
    r.setRenderTarget(b.renderTargetsHorizontal[0]);
    r.clear();
    quad.render(r);
    r.setClearColor(clear, alpha);
    r.autoClear = autoClear;
  }

  /**
   * The picture's target; its depth kept (resolved from the samples), for
   * the sharp lettering to hide behind what stands in front of it (CRISP).
   */
  makeColor(samples) {
    const rt = new THREE.WebGLRenderTarget(2, 2, { samples, type: THREE.UnsignedByteType, depthTexture: new THREE.DepthTexture(2, 2) });
    rt.depthTexture.type = THREE.UnsignedIntType;
    return rt;
  }

  /**
   * The normal + depth target for the lines. (Not multisampled: that cost
   * as much as the rest of the lines; their steps are smoothed afterwards
   * instead, see FRAG's fxaa.)
   */
  makeNormal() {
    const rt = new THREE.WebGLRenderTarget(2, 2, { depthTexture: new THREE.DepthTexture(2, 2) });
    rt.depthTexture.type = THREE.UnsignedIntType;
    return rt;
  }

  setSize(w, h, samples) {
    if (samples !== undefined && samples !== this.samples) {
      this.samples = samples;
      for (const k of ['color', 'other', 'mask']) {
        this[k].depthTexture?.dispose();
        this[k].dispose();
      }
      this.color = this.makeColor(samples);
      this.other = new THREE.WebGLRenderTarget(w, h, { samples, type: THREE.UnsignedByteType });
      this.mask = new THREE.WebGLRenderTarget(w, h, { samples, depthBuffer: false });
      this.other.resolveDepthBuffer = this.mask.resolveDepthBuffer = false;
      this.masked = true; // (a fresh target: cleared on the next frame without a reveal)
      this.inkMat.uniforms.tColor.value = this.color.texture;
      this.inkMat.uniforms.tOther.value = this.other.texture;
      this.inkMat.uniforms.tMask.value = this.mat.uniforms.tMask.value = this.hold.material.uniforms.tMask.value = this.mask.texture;
    }
    this.hold.material.uniforms.uPx.value.set(1 / w, 1 / h);
    for (const rt of [this.color, this.other, this.mask, this.normal, this.inked]) rt.setSize(w, h);
    this.bloom.setSize(w, h);
    this.brightMat.uniforms.uNormalRes.value.set(w, h);
    this.size.set(w, h);
    this.mat.uniforms.uRes.value.set(w, h);
    this.inkMat.uniforms.uRes.value.set(w, h);
    // (fine: about a pixel at 1080 lines, never under one)
    this.inkMat.uniforms.uLine.value = Math.max(1, Math.min(w, h) / 1100);
  }

  /**
   * Swap every mesh to its normal-pass material (outlined → normals, leaves
   * → mask; a light → normals, its brightness in the alpha: GLOW_SPAN).
   * (Points too, the chest's sparkles: left out, they drew their colours in
   * as normals, and pencil lines and glow round them.)
   */
  collect(scene) {
    this.swap = [];
    const glow = new Map(this.glowMats.map((g) => [g.userData.src, g]));
    scene.traverse((o) => {
      if (!(o.isMesh || o.isPoints) || !o.visible) return;
      if (o.userData.maskMaterial) this.swap.push([o, o.material, o.userData.maskMaterial]);
      else if (o.material.userData?.bloom) {
        if (!glow.has(o.material)) {
          // (no blending: the alpha goes in as it is)
          const g = new THREE.MeshNormalMaterial({ blending: THREE.NoBlending });
          g.userData.src = o.material;
          glow.set(o.material, g);
        }
        this.swap.push([o, o.material, glow.get(o.material)]);
      } else if (o.material.userData?.outline) this.swap.push([o, o.material, this.normalMat]);
      else this.swap.push([o, o.material, null]); // sky and clouds: not in the normal pass
    });
    this.glowMats = [...glow.values()];
  }

  /**
   * beam: null, or { maskScene, box: Vector4 (px; null when the cone is off
   * screen), main(), other() } where main/other set the shared uniforms to
   * each time of day.
   */
  /** Clear the reveal mask (nothing revealed: the lettering reads it too). */
  clearMask() {
    const r = this.renderer;
    const clear = r.getClearColor(new THREE.Color());
    const alpha = r.getClearAlpha();
    r.setClearColor(0x000000, 0);
    r.setRenderTarget(this.mask);
    r.clear();
    r.setClearColor(clear, alpha);
    this.masked = false;
  }

  /** `before`: called just before the finishing pass (the lettering's own pass, see WorldB.renderText). */
  render(scene, camera, beam = null, before = null) {
    const r = this.renderer;
    const u = this.mat.uniforms;
    const k = this.inkMat.uniforms;
    u.uBeam.value = k.uBeam.value = 0;
    const on = beam && beam.box;
    if (!on && this.masked) this.clearMask();
    if (on) {
      this.masked = true;
      // the mask first (the lettering reads it to change colour in the beam):
      // white where the other time of day shows
      const clear = r.getClearColor(new THREE.Color());
      const alpha = r.getClearAlpha();
      r.setClearColor(0x000000, 0);
      r.setRenderTarget(this.mask);
      r.clear();
      r.render(beam.maskScene, camera);
      r.setClearColor(clear, alpha);
    }
    beam?.main();
    r.setRenderTarget(this.color);
    r.render(scene, camera);

    if (on) {
      // the other time of day, only inside the cone's box on screen
      beam.other();
      const auto = r.shadowMap.autoUpdate;
      r.shadowMap.autoUpdate = false;
      this.other.scissor.copy(beam.box);
      this.other.scissorTest = true;
      r.setRenderTarget(this.other);
      this.hold.visible = true; // (only where the mask shows it: Post.hold)
      r.render(scene, camera);
      this.hold.visible = false;
      this.other.scissorTest = false;
      r.shadowMap.autoUpdate = auto;
      beam.main();
      u.uBeam.value = k.uBeam.value = 1;
    }

    // (the lights' brightness for the glow rides in the normal pass: drawn
    // for the glow too when the lines are off)
    if (this.ink || this.bloomOn) {
      const night = U.uNight.value;
      for (const g of this.glowMats) {
        const src = g.userData.src;
        const [day, full] = src.userData.bloom;
        const e = (day + (full - day) * night) * (src.userData.on === 0 ? 0.05 : 1);
        g.opacity = 1 - GLOW_K * Math.min(1, e / GLOW_SPAN);
      }
      const hidden = [];
      for (const [o, , m] of this.swap) {
        if (m) o.material = m;
        else if (o.visible) {
          o.visible = false;
          hidden.push(o);
        }
      }
      const auto = r.shadowMap.autoUpdate;
      r.shadowMap.autoUpdate = false;
      const clear = r.getClearColor(new THREE.Color());
      const alpha = r.getClearAlpha();
      r.setClearColor(0x000000, 0);
      r.setRenderTarget(this.normal);
      r.clear();
      r.render(scene, camera);
      r.setClearColor(clear, alpha);
      r.shadowMap.autoUpdate = auto;
      for (const [o, m] of this.swap) o.material = m;
      for (const o of hidden) o.visible = true;
    }
    k.uNear.value = camera.near;
    k.uFar.value = camera.far;
    k.uTan.value.set(1 / camera.projectionMatrix.elements[0], 1 / camera.projectionMatrix.elements[5]);
    k.uInk.value = u.uFxaa.value = this.ink ? 1 : 0;
    // the washes and lines (no clearing: the quad covers it all)
    const autoClear = r.autoClear;
    r.autoClear = false;
    r.setRenderTarget(this.inked);
    this.inkQuad.render(r);
    r.autoClear = autoClear;
    before?.();
    // (after the lettering's own pass: the glow's source has it laid in)
    if (this.bloomOn) this.renderBloom();
    u.uBloom.value = this.bloomOn ? 1 : 0;
    r.setRenderTarget(null);
    r.render(this.qScene, this.qCam);
  }
}
