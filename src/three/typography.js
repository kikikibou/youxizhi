import * as THREE from 'three';

/**
 * Text that lives *inside* the 3D world: drawn to a canvas with the site's web
 * fonts, then mapped onto a plane. Because it is real geometry it gets
 * perspective, occlusion (the lamp pole passes in front of it) and it turns a
 * different colour wherever it sits inside the lamp's beam on screen — the
 * signature trick of the reference poster. Where it changes colour comes from
 * the reveal mask (MASK below).
 */
/**
 * Shared uniforms for the reveal mask (see devices.js): a screen-sized texture
 * that is white wherever the scene shows the opposite time of day. Letters
 * inside it switch colour. World keeps these values up to date.
 */
export const MASK = {
  tMask: { value: null },
  uMaskRes: { value: new THREE.Vector2(1, 1) },
};

/**
 * Lettering drawn sharp: in a pass of its own at the canvas's full
 * resolution, after the scene, which "auto" may draw coarser
 * (World.renderText). Its blocks are on TEXT_LAYER. Lettering that tests depth
 * (facade signs, the lettering on the ground) tests itself against the
 * scene's (tDepth, in the 3D's own pixels) to stay hidden behind what stands
 * in front of it; the titles don't test depth, no building cuts into them, but
 * they give way where something drawn after them stands (overTitles: the
 * lamps, the split's line), as they did when they were in the scene.
 */
export const TEXT_LAYER = 3;
export const CRISP = {
  tDepth: { value: null },
  tSceneColor: { value: null },
  uViewRes: { value: new THREE.Vector2(1, 1) },
  uNear: { value: 0.3 },
  uFar: { value: 2000 },
};

/**
 * For a material drawn after the titles in the scene: it leaves a mark in the
 * frame's alpha (alpha falls where it stands), which the sharp titles read to
 * give way to it (see CRISP).
 */
export function overTitles(m) {
  m.blending = THREE.CustomBlending;
  m.blendSrc = THREE.SrcAlphaFactor;
  m.blendDst = THREE.OneMinusSrcAlphaFactor;
  m.blendSrcAlpha = THREE.ZeroFactor;
  m.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
  return m;
}

export const MASK_GLSL = /* glsl */ `
  uniform sampler2D tMask;
  uniform vec2 uMaskRes;
  float beamCoverage(vec2 p) {
    return clamp(texture2D(tMask, p / uMaskRes).r, 0.0, 1.0);
  }
`;

// ('Anton Extra' has what Anton lacks: Greek capitals and ← →, drawn from
// Anton's own letters, see main.js; the Chinese font after Oswald is for the
// odd wide character in a caps line, such as an ideographic space.)
export const FONTS = {
  display: { family: '"Anton", "Anton Extra", "Oswald", Impact, sans-serif', weight: 400, lh: 1.08, pad: 0.18 },
  caps: { family: '"Oswald", "Anton", "Noto Sans SC Variable", sans-serif', weight: 600, lh: 1.25, pad: 0.2, spacing: 0.08 },
  cn: { family: '"Noto Sans SC Variable", "PingFang SC", "Microsoft YaHei", sans-serif', weight: 900, lh: 1.2, pad: 0.2 },
  script: { family: '"Great Vibes", cursive', weight: 400, lh: 0.95, pad: 0.45 }, // (lh: its letters are small for their size)
};

/** Chinese or Japanese (kana) copy, set in the Chinese font rather than a Latin one. */
export const isCJK = (s) => /[\u3040-\u30ff\u3400-\u9fff]/.test(s || '');

// Great Vibes leaves a word-sized gap after an apostrophe (as in the footer,
// see ui.js): script lines are set in pieces with it closed up (em).
const APOSTROPHE = { before: 0.02, after: -0.09 };

// A combining dot below (U+0323) after a character puts a dot under it, e.g.
// a low octave in numbered musical notation. The fonts don't place the mark
// under digits themselves, so it is drawn here from the font's own full stop.
const DOT_BELOW = String.fromCharCode(0x0323);
const DOT_GAP = 0.1; // between the letter's foot and the dot (em)

export async function loadFonts(texts) {
  if (!document.fonts) return;
  const jobs = [];
  for (const [key, f] of Object.entries(FONTS)) {
    const sample = texts.filter((t) => t.f === key).map((t) => t.t).join('') || 'A';
    jobs.push(document.fonts.load(`${f.weight} 64px ${f.family}`, sample).catch(() => {}));
  }
  await Promise.all(jobs);
}

function drawText(text, fontKey, align = 'left', tracking, minPad = 0, weight, squeeze = 1) {
  // (tracking: letter spacing in em, instead of the font's own;
  //  minPad: room round the letters in em, e.g. for a tag behind them;
  //  weight: instead of the font's own, e.g. a lighter Chinese;
  //  squeeze: the letters set narrower, by this much)
  const sq = squeeze;
  const f = { ...FONTS[fontKey], spacing: tracking ?? FONTS[fontKey].spacing, weight: weight ?? FONTS[fontKey].weight };
  f.pad = Math.max(f.pad, minPad);
  const px = 200;
  const lines = String(text).split('\n');
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const font = `${f.weight} ${px}px ${f.family}`;
  ctx.font = font;
  if (f.spacing && 'letterSpacing' in ctx) ctx.letterSpacing = `${f.spacing * px}px`;
  // Each line as [piece, x] runs (one run unless an apostrophe needs closing
  // up), the text without its dots below, and where those go (character indexes).
  const runs = lines.map((raw) => {
    let l = '';
    const dots = [];
    for (const ch of raw) {
      if (ch !== DOT_BELOW) l += ch;
      else if (l) dots.push(l.length - 1);
    }
    if (fontKey !== 'script' || !/[’']/.test(l)) return { parts: [[l, 0]], width: ctx.measureText(l).width * sq, l, dots };
    const parts = [];
    let x = 0;
    for (const s of l.split(/([’'])/)) {
      if (!s) continue;
      const apos = s === '’' || s === "'";
      if (apos) x += APOSTROPHE.before * px;
      parts.push([s, x]);
      x += ctx.measureText(s).width * sq + (apos ? APOSTROPHE.after * px : 0);
    }
    return { parts, width: x, l, dots: [] }; // (no dots in a line set in pieces)
  });
  const widths = runs.map((r) => r.width);
  const pad = px * f.pad;
  const lineH = px * f.lh;
  const w = Math.ceil(Math.max(...widths) + pad * 2);
  const h = Math.ceil(lineH * lines.length + pad * 2);
  canvas.width = w;
  canvas.height = h;
  ctx.font = font;
  if (f.spacing && 'letterSpacing' in ctx) ctx.letterSpacing = `${f.spacing * px}px`;
  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'middle';
  // ink: the letters' own bounds in canvas pixels (for a tag fitted round them)
  const ink = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  runs.forEach(({ parts, l, dots }, i) => {
    let x0 = pad;
    if (align === 'center') x0 = (w - widths[i]) / 2;
    if (align === 'right') x0 = w - pad - widths[i];
    const y = pad + lineH * (i + 0.5);
    for (const [s, dx] of parts) {
      const x = x0 + dx;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(sq, 1);
      ctx.fillText(s, 0, 0);
      ctx.restore();
      const m = ctx.measureText(s);
      ink.x0 = Math.min(ink.x0, x - m.actualBoundingBoxLeft * sq);
      ink.x1 = Math.max(ink.x1, x + m.actualBoundingBoxRight * sq);
      ink.y0 = Math.min(ink.y0, y - m.actualBoundingBoxAscent);
      ink.y1 = Math.max(ink.y1, y + m.actualBoundingBoxDescent);
    }
    if (dots.length) {
      // Centred under the letter's ink (the line up to it ends with it),
      // a gap below the baseline (the foot of an H).
      const dot = ctx.measureText('.');
      const top = y + ctx.measureText('H').actualBoundingBoxDescent + DOT_GAP * px;
      const dy = top + dot.actualBoundingBoxAscent;
      for (const j of dots) {
        const upto = ctx.measureText(l.slice(0, j + 1));
        const ch = ctx.measureText(l[j]);
        const cx = x0 + (upto.actualBoundingBoxRight - (ch.actualBoundingBoxLeft + ch.actualBoundingBoxRight) / 2) * sq;
        ctx.fillText('.', cx - (dot.actualBoundingBoxRight - dot.actualBoundingBoxLeft) / 2, dy);
      }
      ink.y1 = Math.max(ink.y1, dy + dot.actualBoundingBoxDescent);
    }
  });
  // (baseY: the first line's baseline; the text is set on its middle)
  const baseY = pad + lineH / 2 - ctx.measureText(runs[0].l || 'H').alphabeticBaseline;
  return { canvas, px, w, h, pad, ink, baseY, lastY: pad + lineH * (lines.length - 0.5) };
}

const vert = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/**
 * The site's last step for a linear colour: its exposure, three's Neutral
 * tone mapping and the sRGB encoding (as World's final pass does). For style
 * B, whose picture is drawn in display colours and never tone-mapped: its
 * lettering (TONE_A) and its sky's clouds come out in the site's colours
 * with it, the night's brightened letters a deep red and not a pale pink.
 */
export const TONE_A_GLSL = /* glsl */ `
  vec3 toSRGB(vec3 c) {
    c = max(c, 0.0);
    return mix(pow(c, vec3(0.41666)) * 1.055 - 0.055, c * 12.92, vec3(lessThanEqual(c, vec3(0.0031308))));
  }
  vec3 toneA(vec3 color, float exposure) {
    color *= exposure;
    float x = min(color.r, min(color.g, color.b));
    float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
    color -= offset;
    float peak = max(color.r, max(color.g, color.b));
    if (peak >= 0.76) {
      float d = 0.24;
      float newPeak = 1.0 - d * d / (peak + d - 0.76);
      color *= newPeak / peak;
      float g = 1.0 - 1.0 / (0.15 * (peak - newPeak) + 1.0);
      color = mix(color, vec3(newPeak), g);
    }
    return toSRGB(color);
  }
`;

const frag = /* glsl */ `
  uniform sampler2D map;
  uniform vec3 uIn;
  uniform vec3 uOut;
  uniform float uOpacity;
  uniform vec2 uHalo; // light-box halo: x outside the beam, y inside it
  uniform vec3 uHaloCol;
  uniform vec4 uTag; // a tag behind the letters: its rectangle in uv (none when empty)
  uniform vec3 uTagCol;
  varying vec2 vUv;
  ${MASK_GLSL}
  #ifdef TONE_A
  uniform float uToneExp;
  ${TONE_A_GLSL}
  #endif
  #ifdef CRISP
  uniform sampler2D tDepth;
  uniform sampler2D tSceneColor;
  uniform vec2 uViewRes;
  uniform float uNear;
  uniform float uFar;
  float distanceAt(float depth) { return (uNear * uFar) / (uFar - (uFar - uNear) * depth); }
  #endif
  void main() {
    #ifdef CRISP
    vec2 sp = gl_FragCoord.xy / uViewRes;
    #ifdef CRISP_DEPTH
    // (behind what the scene drew here, by more than a hair: hidden)
    if (distanceAt(gl_FragCoord.z) > distanceAt(texture2D(tDepth, sp).r) * 1.01 + 0.15) discard;
    #endif
    // (giving way where something drawn after the titles stands: overTitles)
    float under = clamp(texture2D(tSceneColor, sp).a, 0.0, 1.0);
    float cov = beamCoverage(sp * uMaskRes);
    #else
    float cov = beamCoverage(gl_FragCoord.xy);
    #endif
    float a = texture2D(map, vUv).a;
    // (premultiplied: the letters cover what is behind them, the halo adds light)
    vec3 own = mix(uOut, uIn, cov);
    #ifdef TONE_A
    own = toneA(own, uToneExp);
    #endif
    vec3 c = own * a;
    float glow = mix(uHalo.x, uHalo.y, cov);
    if (glow > 0.0) {
      // Blurred copies of the letters (coarse mip levels) make a soft glow
      // in the sign's colour round the lit letters.
      // (kept well below the letters' own brightness: a strong glow filled
      // the gaps between them and the lettering read as smudged)
      float h = textureLod(map, vUv, 4.5).a * 0.5 + textureLod(map, vUv, 6.0).a * 0.5;
      vec3 hc = uHaloCol;
      #ifdef TONE_A
      hc = toSRGB(hc); // (B lays the halo over its picture as it stands)
      #endif
      c += hc * clamp(h, 0.0, 1.0) * 0.5 * glow * (1.0 - a);
    }
    if (uTag.z > uTag.x) {
      // (edges anti-aliased over one pixel)
      vec2 d = min(vUv - uTag.xy, uTag.zw - vUv) / fwidth(vUv);
      float t = clamp(min(d.x, d.y) + 0.5, 0.0, 1.0);
      vec3 tc = uTagCol;
      #ifdef TONE_A
      tc = toneA(tc, uToneExp);
      #endif
      c += tc * t * (1.0 - a);
      a += t * (1.0 - a);
    }
    c *= uOpacity;
    a *= uOpacity;
    #ifdef CRISP
    c *= under;
    a *= under;
    #endif
    if (max(a, max(c.r, max(c.g, c.b))) < 0.004) discard;
    gl_FragColor = vec4(c, a);
  }
`;

// Day/night colour pairs (linear, so values above 1 bloom a little at night).
// (Shared objects: setTextColors() changes them in place for a colour scheme.)
const ORANGE = new THREE.Color(0xff7d10);
const NAVY = new THREE.Color(0x0d1f3c);
const WHITE = new THREE.Color(0xffffff);
const CREAM = new THREE.Color(0xfff0d8);
const SIGN = new THREE.Color(0xff7d10); // a lit sign: the accent, brightened when lit
const PALETTE = {
  // By day the beam is night, so letters inside it are white; by night the
  // beam is daylight, so letters inside it turn navy.
  cone: { dayIn: WHITE, dayOut: ORANGE, nightIn: NAVY, nightOut: ORANGE },
  orange: { dayIn: ORANGE, dayOut: ORANGE, nightIn: ORANGE, nightOut: ORANGE },
  white: { dayIn: WHITE, dayOut: WHITE, nightIn: ORANGE, nightOut: ORANGE },
  // Script lettering: orange where the big letters are white (inside the beam), white elsewhere.
  inverse: { dayIn: ORANGE, dayOut: WHITE, nightIn: ORANGE, nightOut: CREAM },
  // Ink: the scheme's dark ink by day, cream by night (and swapped inside the beam).
  ink: { dayIn: WHITE, dayOut: NAVY, nightIn: NAVY, nightOut: CREAM },
  // Facade signs are light boxes: accent by day, lit (brighter, with a halo)
  // wherever it is night, i.e. outside the reveal at night and inside it by day.
  sign: { dayIn: SIGN, dayOut: ORANGE, nightIn: ORANGE, nightOut: SIGN },
  // Motto: ink outside the beam, accent inside it, so that where it crosses
  // the title's letters it never takes their colour (they are white/navy there).
  motto: { dayIn: ORANGE, dayOut: NAVY, nightIn: ORANGE, nightOut: CREAM },
  // White letters on a red tag (see spec.tag).
  tag: { dayIn: WHITE, dayOut: WHITE, nightIn: CREAM, nightOut: CREAM },
};
// A page may give its own (cluster.scriptColor): the four colours by name.
const NAMED = { accent: ORANGE, ink: NAVY, light: WHITE, cream: CREAM };
const paletteOf = (c) =>
  typeof c === 'object' ? Object.fromEntries(Object.entries(c).map(([k, v]) => [k, NAMED[v]])) : PALETTE[c || 'cone'];

/** Lettering colours for a colour scheme (see palettes.js). */
export function setTextColors({ accent, ink, light, cream }) {
  ORANGE.set(accent);
  NAVY.set(ink);
  WHITE.set(light);
  CREAM.set(cream);
  // (barely lighter: mixing in linear light, a little white already turns
  // the accent pink and the lit letters read pale instead of vivid)
  SIGN.set(accent).lerp(WHITE, 0.03);
}

export class TextBlock {
  /**
   * @param {object} spec  { t, f, s, p:[x,y,z], r:[x,y,z], c, align }
   */
  constructor(spec, maxAniso = 8) {
    // spec.tag { padX, padY } (em): a red tag round the letters, drawn with them
    const tag = spec.tag && { padX: 0.45, padY: 0.25, ...spec.tag };
    const { canvas, px, w, h, pad: padPx, ink, baseY, lastY } = drawText(spec.t, spec.f, spec.align, spec.tracking, tag ? tag.padX + 0.1 : 0, spec.weight, spec.squeeze);
    const tex = new THREE.CanvasTexture(canvas);
    tex.anisotropy = maxAniso;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    this.spec = spec;
    this.palette = paletteOf(spec.c);
    this.glow = spec.c === 'orange' || spec.c === 'cone' ? 1.35 : 1.0;
    const scale = spec.s / px; // spec.s = font size in metres
    const pad = padPx;
    this.glyphWidth = (w - 2 * pad) * scale;
    this.foot = (h / 2 - ink.y1) * scale; // the letters' lowest point (local y, metres)
    this.lastLine = (h / 2 - lastY) * scale; // the middle of the last line (0 for one line)
    // The block's own canvas (px at a 200px font) and how it maps to the
    // mesh (metres, y up, about its middle): used to lay blocks out by their
    // letters, see c.place in buildCluster. (inkLeft / inkRight: the letters'
    // ends, baseline: the first line's, in local metres)
    const ax = spec.anchor === 'left' ? (w / 2 - padPx) * scale : spec.anchor === 'right' ? -(w / 2 - padPx) * scale : 0;
    this.canvasW = w;
    this.canvasH = h;
    this.unit = scale;
    this.inkLeft = (ink.x0 - w / 2) * scale + ax;
    this.inkRight = (ink.x1 - w / 2) * scale + ax;
    this.baseline = (h / 2 - baseY) * scale;
    this.material = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      uniforms: {
        map: { value: tex },
        uIn: { value: new THREE.Color() },
        uOut: { value: new THREE.Color() },
        uOpacity: { value: 0 },
        uHalo: { value: new THREE.Vector2() },
        uHaloCol: { value: new THREE.Color() },
        uTag: { value: new THREE.Vector4(0, 0, 0, 0) },
        uTagCol: { value: new THREE.Color() },
        tMask: MASK.tMask,
        uMaskRes: MASK.uMaskRes,
        ...CRISP,
      },
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    if (tag) {
      const x0 = ink.x0 - tag.padX * px;
      const x1 = ink.x1 + tag.padX * px;
      const y0 = ink.y0 - tag.padY * px;
      const y1 = ink.y1 + tag.padY * px;
      this.material.uniforms.uTag.value.set(x0 / w, 1 - y1 / h, x1 / w, 1 - y0 / h);
    }
    const geo = new THREE.PlaneGeometry(w * scale, h * scale, spec.bend ? 64 : 1, 1);
    // anchor: which point of the glyph run sits at spec.p
    const shift = (w * scale) / 2 - pad * scale;
    if (spec.anchor === 'left') geo.translate(shift, 0, 0);
    if (spec.anchor === 'right') geo.translate(-shift, 0, 0);
    if (spec.bend) {
      // Wrapped round a cylinder of this radius whose axis is spec.p:
      // the middle of the line faces +z (turned by spec.r).
      const R = spec.bend;
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const a = pos.getX(i) / R;
        pos.setXYZ(i, Math.sin(a) * R, pos.getY(i), Math.cos(a) * R);
      }
      geo.computeVertexNormals();
    }
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.position.set(...spec.p);
    if (spec.r) this.mesh.rotation.set(...spec.r);
    this.mesh.renderOrder = 6;
  }

  /** Drawn sharp, in the lettering's own pass (see CRISP). */
  crisp() {
    // (lettering that doesn't test depth, the titles, stays uncut by buildings)
    this.material.defines = this.material.depthTest ? { CRISP: '', CRISP_DEPTH: '' } : { CRISP: '' };
    this.material.needsUpdate = true;
    this.mesh.layers.set(TEXT_LAYER);
    return this;
  }

  update(night, opacity) {
    const u = this.material.uniforms;
    const p = this.palette;
    u.uIn.value.copy(p.dayIn).lerp(p.nightIn, night);
    u.uOut.value.copy(p.dayOut).lerp(p.nightOut, night);
    if (this.spec.c === 'sign') {
      // Lit where it is night: brighter letters (much more washes the
      // colour out in the tone mapping) in a glow of the accent colour.
      const lit = 1.3;
      u.uOut.value.multiplyScalar(1 + (lit - 1) * night);
      u.uIn.value.multiplyScalar(1 + (lit - 1) * (1 - night));
      u.uHalo.value.set(night, 1 - night);
      u.uHaloCol.value.copy(ORANGE);
    } else if (night > 0) {
      const k = 1 + (this.glow - 1) * night;
      u.uOut.value.multiplyScalar(k);
    }
    // A tag is the title's own colour, glowing with it at night like the
    // title letters (see 'cone' and glow).
    if (this.spec.tag) u.uTagCol.value.copy(ORANGE).multiplyScalar(1 + 0.35 * night);
    u.uOpacity.value = opacity;
    this.mesh.visible = opacity > 0.003;
  }
}

/**
 * The poster's title stack, laid out from measured glyph widths:
 *
 *        CLEFT IN THE DAY
 *   思域 ················ OF REASON
 *   T E R R I T O R Y
 *        ~ script lettering across ~
 */
export function buildCluster(c, aniso) {
  const group = new THREE.Group();
  group.position.set(...c.p);
  group.rotation.set(...(c.r || [0, 0, 0]));
  const S = c.size;
  const blocks = [];
  const add = (spec) => {
    const b = new TextBlock(spec, aniso);
    // The stack stands in front of the scene like a poster's title: no
    // building cuts into it. (The lamp is drawn after it, so it still passes
    // in front, see props.js.)
    b.material.depthTest = false;
    group.add(b.mesh);
    blocks.push(b);
    return b;
  };
  const title = add({ t: c.title, f: 'display', s: S, p: [0, 0, 0], c: 'cone' });
  const half = title.glyphWidth / 2;
  const cap = S * 0.74; // Anton cap height
  const rowY = cap / 2 + S * 0.5;
  if (c.layout === 'name') {
    // The site's name (home page): "Jeu de" in script leads into the big
    // title like a signature, the Chinese name sits top right, a caption
    // line top left.
    if (c.script) add({ t: c.script, f: 'script', s: S * 0.72, p: [-half - S * 0.05, rowY * 0.8, 0.3], r: [0, 0, 0.12], anchor: 'left', c: c.scriptColor || 'ink' });
    // (cnShift: how far left of the title's right end the Chinese name ends,
    // in title sizes; keeps it clear of whatever stands in front, e.g. a lamp)
    if (c.cn) add({ t: c.cn, f: 'cn', s: S * (c.cnSize ?? 0.62), p: [half - S * (c.cnShift ?? 0), rowY + S * 0.24, 0.05], anchor: 'right', c: 'cone' });
    // A motto in script under the title, in the same ink as "Jeu de" and
    // right-aligned with the Chinese name above it: the two script lines
    // frame the title on a diagonal.
    if (c.decor) {
      // Tilted like "Jeu de" (the two run parallel); it starts just below the
      // title and rises across the foot of its last letters.
      const d = add({ t: c.decor, f: 'script', s: S * 0.36, p: [half - S * (c.cnShift ?? 0), -cap * 0.3, 0.3], r: [0, 0, 0.11], anchor: 'right', c: 'motto' });
      d.mesh.renderOrder = 6.5; // over the title letters (sorting by distance put it under), before the lamp (7)
    }
    // caption under the title (above it would meet the header)
    // (capsSize / capsTracking: a short line, such as an address, reads
    // better a little larger and more widely spaced)
    // (capsTag: white letters on a tag in the title's colour, its left edge in line with the title's)
    const cs = S * (c.capsSize ?? 0.16);
    const tag = c.capsTag ? { padX: 0.42, padY: 0.26 } : null;
    const x = tag ? -half + S * 0.09 + tag.padX * cs : -half + S * 0.08;
    if (c.caps) add({ t: c.caps, f: 'caps', s: cs, tracking: c.capsTracking, tag, p: [x, -cap / 2 - S * 0.2 - cs * 0.5, 0.05], anchor: 'left', c: tag ? 'tag' : 'cone' });
    return { group, blocks };
  }
  // c.place: blocks laid out by hand, in the title's plane as the specs from
  // Claude Design give them: x to the right, y down, in px of the title set at
  // 200px, from the top left of the title's canvas (its ink starts at about
  // x 40, its capitals stand from y 27 to the baseline at y 201). Per role
  // (cn, of, caps, script), one entry for the whole text, or a list with one
  // per line of it, each
  //   { left | right: x of the letters' left / right end, base: y of their baseline,
  //     scale (of the title's size), rotate (degrees clockwise), tracking (em),
  //     font, weight, color (a PALETTE role; instead of the role's own),
  //     squeeze (set narrower by this much) }
  // or { shift: [x, y] } to move the usual layout.
  // (the script's colours: each page's own, see scriptColor in pages.js)
  const scriptColor = c.scriptColor || 'inverse';
  const u = title.unit;
  const plane = (x, y) => [(x - title.canvasW / 2) * u, (title.canvasH / 2 - y) * u];
  const FONT = { cn: 'cn', of: isCJK(c.of) ? 'cn' : 'display', caps: 'caps', script: 'script' };
  const shiftOf = (role) => {
    const p = c.place?.[role];
    return p && !Array.isArray(p) ? p.shift : null; // (not an array's own shift)
  };
  const placed = (role) => {
    const p = c.place?.[role];
    if (!p || shiftOf(role)) return false;
    const list = Array.isArray(p) ? p : [p];
    const texts = Array.isArray(p) ? String(c[role]).split('\n') : [String(c[role])];
    list.forEach((q, i) => {
      if (texts[i] == null) return;
      const rot = -((q.rotate || 0) * Math.PI) / 180;
      const z = role === 'script' ? 0.3 : 0.05;
      const script = role === 'script';
      const b = add({ t: texts[i], f: q.font || FONT[role], weight: q.weight, squeeze: q.squeeze, s: S * q.scale, tracking: q.tracking, r: [0, 0, rot], p: [0, 0, z], c: q.color || (script ? scriptColor : 'cone') });
      // (the block turns about its letters' end on the baseline, which lands on the given point)
      const [x, y] = plane(q.left ?? q.right, q.base);
      const lx = q.left != null ? b.inkLeft : b.inkRight;
      const ly = b.baseline;
      b.mesh.position.set(x - lx * Math.cos(rot) + ly * Math.sin(rot), y - lx * Math.sin(rot) - ly * Math.cos(rot), z);
      if (role === 'script') b.mesh.renderOrder = 6.5; // over the big letters
    });
    return true;
  };
  const shift = (role, b) => {
    const s = shiftOf(role);
    if (s && b) b.mesh.position.add(new THREE.Vector3(s[0] * u, -s[1] * u, 0));
  };

  const cn = !placed('cn') && c.cn && add({ t: c.cn, f: 'cn', s: S * 0.56, p: [-half + S * 0.02, rowY + S * 0.06, 0.05], anchor: 'left', c: 'cone' });
  shift('cn', cn);
  if (c.of && !placed('of')) {
    // (kana or Chinese: in the Chinese font, a little smaller than the Chinese title)
    const cjk = isCJK(c.of);
    const of = add({ t: c.of, f: cjk ? 'cn' : 'display', s: S * (cjk ? 0.4 : 0.46), p: [half, rowY - S * 0.04, 0.05], anchor: 'right', c: 'cone' });
    // (broken in two with \n: the last line takes the place of a single one, the first stands above it)
    of.mesh.position.y -= of.lastLine;
    // One too long for the room right of the Chinese title is set smaller,
    // standing on the same line.
    const room = 2 * half - (cn ? S * 0.02 + cn.glyphWidth + S * 0.3 : 0);
    if (of.glyphWidth > room) {
      const k = room / of.glyphWidth;
      of.mesh.scale.setScalar(k);
      of.mesh.position.y += of.foot * (1 - k);
    }
    shift('of', of);
  }
  if (c.caps && !placed('caps'))
    shift('caps', add({ t: c.caps, f: 'caps', s: S * 0.16, p: [-half + S * 0.25, rowY + S * 0.62, 0.05], r: [0, 0, -0.08], anchor: 'left', c: 'cone' }));
  if (c.script && !placed('script')) {
    // Each page may tilt and shift it a little (scriptTilt, scriptShift in title sizes).
    const [dx, dy] = c.scriptShift || [0, 0];
    // (a long one may be broken in two with \n: the lines are centred on each other)
    const sc = add({ t: c.script, f: 'script', s: S * 0.34, align: 'center', p: [S * (0.15 + dx), rowY * 0.55 + S * dy, 0.3], r: [0, 0, c.scriptTilt ?? -0.26], c: scriptColor });
    sc.mesh.renderOrder = 6.5; // over the big letters (sorting by distance used to put it under)
    shift('script', sc);
  }
  return { group, blocks };
}
