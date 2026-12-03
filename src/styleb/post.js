import './cm.js';
import * as THREE from 'three';
import { U } from './paint.js';

/*
 * The finishing pass:
 *  - the street lamp's beam: inside its cone (a mask drawn from the cone's
 *    shape) the picture shows the other time of day, rendered in a second
 *    pass limited to the cone's box on screen (as the live site does it);
 *  - ink lines found from a normal + depth pass (outlined surfaces write
 *    alpha 1, leaves and grass 0.5 = "no ink here", the sky 0), drawn a
 *    little wobbly and broken, in a graphite grey, like pencil under a wash;
 *  - a watercolour finish: washes darken a little at their edges, pigment
 *    settles into the paper's tooth;
 *  - the lettering, drawn sharp at the screen's own resolution in a pass of
 *    its own (tText; as the site draws it, World.renderText; already in
 *    the site's tone-mapped colours: crispA in WorldB.js), laid in over
 *    the lines;
 *  - the glow round the lamp's lens, a light grade and a soft vignette.
 */

const VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const FRAG = /* glsl */ `
uniform sampler2D tColor;
uniform sampler2D tOther;
uniform sampler2D tMask;
uniform sampler2D tNormal;
uniform sampler2D tDepth;
uniform sampler2D tText;  // the lettering, premultiplied, at the screen's resolution
uniform sampler2D uBrush;
uniform vec2 uRes;
uniform float uNear;
uniform float uFar;
uniform float uLine;    // line width in pixels
uniform float uInk;     // 0 = no lines
uniform float uBeam;    // 0 = no beam
uniform vec2 uGlowPos;  // the lamp's lens on screen (px)
uniform float uGlowR;
uniform vec3 uGlowCol;
uniform float uGlowK;
uniform float uWet;
uniform float uAloof;
uniform float uHaze;      // as the light changes (day <-> night) a soft haze swells over the bright parts
uniform float uSplitOn;   // the debate page's split line, drawn over the picture
uniform vec2 uSplitO;     // a point on it (aspect NDC)
uniform vec2 uSplitD;     // its direction
uniform vec3 uSplitCol;
uniform float uPaper;     // 0: no paper grain or vignette (the site's 颗粒/暗角 switch)
varying vec2 vUv;

float viewZ(vec2 uv) {
  float d = texture2D(tDepth, uv).r * 2.0 - 1.0;
  return (2.0 * uNear * uFar) / (uFar + uNear - d * (uFar - uNear));
}
float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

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
    // the pencil wobbles a little along its line
    vec3 wob = texture2D(uBrush, vUv * uRes / 900.0).rgb;
    // (read half a pixel over: each read blends four pixels, so a line's
    // edge comes out graded, not stepped)
    vec2 uv = vUv + (wob.rg - 0.5) * px * 1.4 * (1.0 - uAloof) + px * 0.5;
    vec4 nC = texture2D(tNormal, uv);
    float e = 0.0;
    if (nC.a > 0.6) {
      float zC = viewZ(uv);
      vec3 n0 = nC.xyz * 2.0 - 1.0;
      float w = uLine;
      vec2 offs[8];
      offs[0] = vec2(w, 0.0); offs[1] = vec2(-w, 0.0); offs[2] = vec2(0.0, w); offs[3] = vec2(0.0, -w);
      offs[4] = vec2(w, w) * 0.7; offs[5] = vec2(-w, w) * 0.7; offs[6] = vec2(w, -w) * 0.7; offs[7] = vec2(-w, -w) * 0.7;
      for (int i = 0; i < 8; i++) {
        vec2 q = uv + offs[i] * px;
        vec4 nN = texture2D(tNormal, q);
        if (nN.a < 0.4) {
          e = max(e, 1.0 - nN.a * 2.0); // against the sky (an edge pixel half sky: half a line)
        } else if (nN.a > 0.6) {
          vec3 n1 = nN.xyz * 2.0 - 1.0;
          float zN = viewZ(q);
          e = max(e, smoothstep(0.2, 0.45, 1.0 - dot(n0, n1)));
          e = max(e, smoothstep(0.012, 0.03, (zN - zC) / zC));
        }
      }
      // thinner and fainter far off; broken here and there like a pencil line
      e *= 1.0 - smoothstep(90.0, 320.0, zC);
      float brk = texture2D(uBrush, vUv * uRes / 2600.0 + 0.41).g;
      e *= mix(0.6 + 0.4 * smoothstep(0.3, 0.6, brk), 1.0, uAloof);
    }
    // graphite: the local colour, darkened and greyed
    // a light graphite line, a little of the local colour darkened (lighter
    // still, and colder, when detached)
    vec3 ink = mix(col * vec3(0.5, 0.46, 0.49), vec3(0.42, 0.41, 0.43), 0.3);
    ink = mix(ink, col * vec3(0.6, 0.63, 0.68), uAloof * 0.5);
    col = mix(col, ink, e * mix(0.4, 0.34, uAloof) * uInk);
  }

  // the lettering, over the lines
  vec4 t = texture2D(tText, vUv);
  col = col * (1.0 - t.a) + t.rgb;

  // the lamp's lens: a soft glow (over the lines, as light is)
  if (uGlowK > 0.0) {
    vec2 d = (vUv * uRes - uGlowPos) / uGlowR;
    float r2 = dot(d, d);
    col += uGlowCol * uGlowK * (exp(-r2) * 0.55 + exp(-r2 * 0.08) * 0.18);
  }

  // the split line (as the site draws it: a thin stroke in the accent)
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
  // the light changing: the bright parts swell a little (the site's bloom haze)
  if (uHaze > 0.0) {
    float lb = dot(col, vec3(0.299, 0.587, 0.114));
    col += (col + 0.1) * smoothstep(0.45, 0.95, lb) * 0.22 * uHaze;
  }
  // vignette
  vec2 v = vUv - 0.5;
  col *= 1.0 - dot(v, v) * 0.22 * (1.0 - uAloof) * uPaper;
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
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        tColor: { value: this.color.texture },
        tOther: { value: this.other.texture },
        tMask: { value: this.mask.texture },
        tNormal: { value: this.normal.texture },
        tDepth: { value: this.normal.depthTexture },
        tText: { value: null },
        uBrush: U.uBrush,
        uRes: { value: new THREE.Vector2(2, 2) },
        uNear: { value: 0.1 },
        uFar: { value: 1000 },
        uLine: { value: 1 },
        uInk: { value: 1 },
        uBeam: { value: 0 },
        uGlowPos: { value: new THREE.Vector2() },
        uGlowR: { value: 10 },
        uGlowCol: U.uHalo,
        uGlowK: { value: 0 },
        uWet: { value: 1 },
        uAloof: U.uAloof,
        uHaze: { value: 0 },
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
   * as much as the rest of the lines; their edges are smoothed in the shader
   * instead, by reading it between pixels, see FRAG.)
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
      this.mat.uniforms.tColor.value = this.color.texture;
      this.mat.uniforms.tOther.value = this.other.texture;
      this.mat.uniforms.tMask.value = this.mask.texture;
    }
    for (const rt of [this.color, this.other, this.mask, this.normal]) rt.setSize(w, h);
    this.size.set(w, h);
    this.mat.uniforms.uRes.value.set(w, h);
    // about a pixel and a half at 1080 lines, never thinner than one pixel
    // (fine: about a pixel at 1080 lines, never under one)
    this.mat.uniforms.uLine.value = Math.max(1, Math.min(w, h) / 1100);
  }

  /** Swap every mesh to its normal-pass material (outlined → normals, leaves → mask). */
  collect(scene) {
    this.swap = [];
    scene.traverse((o) => {
      if (!o.isMesh || !o.visible) return;
      if (o.userData.maskMaterial) this.swap.push([o, o.material, o.userData.maskMaterial]);
      else if (o.material.userData?.outline) this.swap.push([o, o.material, this.normalMat]);
      else this.swap.push([o, o.material, null]); // sky and clouds: not in the normal pass
    });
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
    u.uBeam.value = 0;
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
      r.render(scene, camera);
      this.other.scissorTest = false;
      r.shadowMap.autoUpdate = auto;
      beam.main();
      u.uBeam.value = 1;
    }

    if (this.ink) {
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
    u.uNear.value = camera.near;
    u.uFar.value = camera.far;
    u.uInk.value = this.ink ? 1 : 0;
    before?.();
    r.setRenderTarget(null);
    r.render(this.qScene, this.qCam);
  }
}
