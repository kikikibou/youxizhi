import './crewveil.css';
import { clockDigits, DIGITS, FACE, FACE_COLOR, faceLayout, segmentShape } from './crewface.js';

/**
 * 双人成行计时器's way in, both ends of it.
 *
 * In the town (board() in app.js, takeoff kind 'crew'): the camera has dived
 * through the café's window into the big screen on its far wall, and a flat
 * copy of that screen (crewface.js: the same glass, the same two clocks, still
 * running) takes over exactly where the TV is. Then the camera pulls back from
 * it, and the screen turns out to sit in one of the timer's own white console
 * panels, screws in its corners, 大屏 engraved over it, on the timer's pale
 * cabin wall. The motto comes under it (CSS) and goes, and the timer's page
 * opens on this same panel (crewArrive(), below).
 *
 * On the timer's front page (/srcx/, src/srcx/home/main.ts): the same panel,
 * laid out the same way for the same window, flies into the page's own 大屏
 * panel and becomes it, as the rest of the page comes up around it.
 *
 * Played by the clock, as ledveil.js is: forwards to pull back, backwards to
 * dive into the TV again (Back to the town). Without motion: it just fades.
 */

const KEY = 'youxizhi-arrive'; // (app.js leaves the note, crewArrive() reads it: { kind: 'crew', at, left, who })
const IN = [0, 0.2]; // the flat copy fades in over the TV
const PULL = [0.22, 1.32]; // the camera pulls back to the console
const END = 1.32;
const LAND = 1.0; // the front page: the panel flies into the page's own
const STILL_END = 0.45;

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const span = (t, [a, b]) => clamp01((t - a) / (b - a));
const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
const still = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** The panel's sides around its glass, in units of 1/600 of the glass's width (as the front page's 大屏 panel). */
const SIDE = 27;
const TOP = 53;
const BOTTOM = 21;

/**
 * Where the console's glass sits, for a window W × H: a little above the
 * middle, the panel about half the screen wide (most of it on a phone).
 * Both ends work it out from the window alone, so they agree.
 */
export function consoleGlass(W, H) {
  const w = Math.min(W * (W < 700 ? 0.8 : 0.54), ((H * 0.5) / 9) * 16);
  const h = (w / 16) * 9;
  const u = w / 600;
  const ph = h + (TOP + BOTTOM) * u;
  return { x: (W - w) / 2, y: H * 0.46 - ph / 2 + TOP * u, w, h };
}

/** Between two rects: the middle moves, the size zooms (evenly, as a camera would). */
function between(a, b, k) {
  const w = Math.exp(Math.log(a.w) + (Math.log(b.w) - Math.log(a.w)) * k);
  const h = (w / 16) * 9;
  const cx = a.x + a.w / 2 + (b.x + b.w / 2 - a.x - a.w / 2) * k;
  const cy = a.y + a.h / 2 + (b.y + b.h / 2 - a.y - a.h / 2) * k;
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

/** The flat screen: an svg of the TV's face (crewface.js), and set(left, who) to show the clocks. */
function faceSvg() {
  const NS = 'http://www.w3.org/2000/svg';
  const L = faceLayout();
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `${-FACE.w / 2} ${-FACE.h / 2} ${FACE.w} ${FACE.h}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('class', 'cv-face');
  const add = (tag, attrs, to = svg) => {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
    to.append(e);
    return e;
  };
  add('rect', { x: -FACE.w / 2, y: -FACE.h / 2, width: FACE.w, height: FACE.h, fill: FACE_COLOR.glass });
  const g = add('g', { transform: 'scale(1,-1)' }); // (the face's y is up)
  const pts = (len) => segmentShape(len).map((p) => p.join(',')).join(' ');
  const across = pts(L.across);
  const upright = pts(L.upright);
  const segs = L.segs.map((s) => ({
    ...s,
    el: add('polygon', { points: s.up ? upright : across, transform: `translate(${s.x} ${s.y})${s.up ? ' rotate(90)' : ''}` }, g),
  }));
  const dots = L.dots.map((d) => ({ ...d, el: add('rect', { x: d.x - L.size / 2, y: d.y - L.size / 2, width: L.size, height: L.size }, g) }));
  const bars = L.bars.map((b) => ({ ...b, el: add('rect', { x: b.x - b.w / 2, y: b.y - b.h / 2, width: b.w, height: b.h }, g) }));
  let shown = '';
  return {
    svg,
    set(left, who) {
      const key = `${left}|${who}`;
      if (key === shown) return;
      shown = key;
      const digits = left.map((s) => clockDigits(Math.max(0, s)));
      const tone = (c) => (c === who ? FACE_COLOR.lit : FACE_COLOR.idle);
      for (const s of segs) s.el.setAttribute('fill', DIGITS[digits[s.clock][s.digit]].includes(s.seg) ? tone(s.clock) : FACE_COLOR.ghost);
      for (const d of dots) d.el.setAttribute('fill', tone(d.clock));
      for (const b of bars) b.el.setAttribute('fill', b.clock === who ? FACE_COLOR.speak : FACE_COLOR.ghost);
    },
  };
}

/**
 * The console: the pale wall (its own layer, so it can go before the panel
 * does), the white panel with its screws and 大屏 engraved, the bezel, and in
 * it the screen. place(glass) lays it all out around a glass rect (CSS px);
 * the clocks keep running from `clock` ({ left, who }) while it is up.
 */
function consoleEl(clock) {
  const root = document.createElement('div');
  root.className = 'cv';
  root.setAttribute('aria-hidden', 'true');
  root.innerHTML =
    '<div class="cv-wall"></div><div class="cv-pn"><i class="cv-dz tl"></i><i class="cv-dz tr"></i><i class="cv-dz bl"></i><i class="cv-dz br"></i>' +
    '<div class="cv-h"><b>大屏</b><span>Main display</span></div><div class="cv-bz"><div class="cv-gls"></div></div></div>';
  const wall = root.querySelector('.cv-wall');
  const pn = root.querySelector('.cv-pn');
  const face = faceSvg();
  root.querySelector('.cv-gls').append(face.svg);

  // (the speaker's clock runs down by the wall clock, from when it was read)
  let base = clock;
  let t0 = performance.now();
  const shown = () => {
    const left = base.left.slice();
    left[base.who] = Math.max(0, left[base.who] - Math.floor((performance.now() - t0) / 1000));
    return { left, who: base.who };
  };
  const tick = () => {
    const c = shown();
    face.set(c.left, c.who);
  };
  tick();
  const ticker = setInterval(tick, 200);

  let at = null;
  return {
    root,
    wall,
    pn,
    /** The glass rect it was last laid out around. */
    get glass() {
      return at;
    },
    place(g) {
      at = g;
      const u = g.w / 600;
      root.style.setProperty('--u', `${u.toFixed(4)}px`);
      const s = pn.style;
      s.left = `${(g.x - SIDE * u).toFixed(2)}px`;
      s.top = `${(g.y - TOP * u).toFixed(2)}px`;
      s.width = `${(g.w + 2 * SIDE * u).toFixed(2)}px`;
      s.height = `${(g.h + (TOP + BOTTOM) * u).toFixed(2)}px`;
    },
    /** What the clocks show now ({ left, who }), for the page it opens on. */
    clock: shown,
    /** Show what the TV shows now again ({ left, who }), and run on from there. */
    sync(c) {
      base = { left: c.left.slice(), who: c.who };
      t0 = performance.now();
      tick();
    },
    stop() {
      clearInterval(ticker);
    },
  };
}

/** The bounding box of the TV's corners on the screen; or, without them, a glass a little bigger than the screen. */
function faceRect(f, W, H) {
  if (f?.pts?.length === 4 && f.pts.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))) {
    const xs = f.pts.map((p) => p.x);
    const ys = f.pts.map((p) => p.y);
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    const w = Math.max(...xs) - x;
    if (w > 1) return { x, y: (y + Math.max(...ys)) / 2 - ((w / 16) * 9) / 2, w, h: (w / 16) * 9 };
  }
  const w = Math.max(W, (H / 9) * 16) * 1.12;
  const h = (w / 16) * 9;
  return { x: (W - w) / 2, y: (H - h) / 2, w, h };
}

/**
 * The town's end (takeoff kind 'crew'): `face()` says where the café's TV is
 * on the screen now and what it shows (World.crewScreen()). Same shape as
 * ledVeil(): { el, end, play(±1), seek(t), remove() }, plus clock().
 * It also sets --cv-motto on `host`: how far below the middle the motto goes
 * (under the panel).
 */
export function crewVeil(host, { face }) {
  const W = window.innerWidth;
  const H = window.innerHeight;
  const f = face?.() ?? null;
  const c = consoleEl({ left: f?.left ?? [705, 720], who: f?.who ?? 0 });
  host.prepend(c.root);
  const from = faceRect(f, W, H);
  const to = consoleGlass(W, H);
  const u = to.w / 600;
  host.style.setProperty('--cv-motto', `${(to.y + to.h + BOTTOM * u + Math.max(30, 40 * u) - H / 2).toFixed(1)}px`);
  const quiet = still();

  let T = 0;
  function render(T) {
    if (quiet) {
      c.root.style.opacity = String(span(T, [0, END]));
      c.place(to);
      return;
    }
    c.root.style.opacity = String(span(T, IN));
    c.place(between(from, to, ease(span(T, PULL))));
  }

  let raf = 0;
  let timer = 0;
  const stop = () => {
    cancelAnimationFrame(raf);
    clearTimeout(timer);
  };
  render(0);

  return {
    el: c.root,
    end: END,
    clock: () => c.clock(),
    /** Back again on the town's page (kept while away, the TV's clocks stopped with it): the clocks again as the TV shows them. */
    sync() {
      const now = face?.();
      if (Array.isArray(now?.left)) c.sync(now);
    },
    /** Play forwards (1, pull back to the console) or backwards (-1, dive into the TV again and go); resolves at the end. */
    play(d = 1) {
      stop();
      const goal = d > 0 ? END : 0;
      const from = T;
      const t0 = performance.now();
      return new Promise((resolve) => {
        const finish = () => {
          stop();
          T = goal;
          render(T);
          resolve();
        };
        const tick = (now) => {
          T = Math.min(END, Math.max(0, from + (d * (now - t0)) / 1000));
          if (T === goal) return finish();
          render(T);
          raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        timer = setTimeout(finish, Math.abs(goal - from) * 1000 + 250);
      });
    },
    seek(t) {
      stop();
      T = t;
      render(T);
    },
    remove() {
      stop();
      c.stop();
      c.root.remove();
    },
  };
}

/** The note app.js leaves as it goes, with what the clocks showed then. */
export function leaveNote(clock) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ kind: 'crew', at: Date.now(), left: clock.left, who: clock.who }));
  } catch {
    /* storage unavailable: the page just opens */
  }
}

/**
 * The front page's end: if it was opened by the town's way in (the note,
 * once, within 20 s), lay out the same console over the page and fly it into
 * `target()` (the page's own 大屏 glass), the wall going and the page coming
 * up around it; the panel lands on the page's and gives way to it. Where that
 * glass is out of sight (a phone, it is further down), the console just goes.
 * index.html's own little script hides the page (html.is-arriving) until
 * this is up, so the page never shows before it.
 */
export function crewArrive(target) {
  const root = document.documentElement;
  let note = null;
  try {
    note = JSON.parse(sessionStorage.getItem(KEY) || 'null');
    sessionStorage.removeItem(KEY);
  } catch {
    /* no storage: no arrival */
  }
  if (note?.kind !== 'crew' || !(Date.now() - note.at < 20e3) || !Array.isArray(note.left)) {
    root.classList.remove('is-arriving');
    return;
  }
  const lost = Math.floor((Date.now() - note.at) / 1000);
  const left = note.left.slice();
  const who = note.who === 1 ? 1 : 0;
  left[who] = Math.max(0, left[who] - lost);
  const c = consoleEl({ left, who });
  c.root.classList.add('cv-arrive');
  document.body.append(c.root);
  const W = window.innerWidth;
  const H = window.innerHeight;
  const from = consoleGlass(W, H);
  c.place(from);
  root.classList.remove('is-arriving');

  const quiet = still();
  const dest = () => {
    const r = target()?.getBoundingClientRect();
    if (!r || r.width < 40) return null;
    // (only if most of it is on the screen)
    const seen = Math.max(0, Math.min(r.bottom, H) - Math.max(r.top, 0)) / r.height;
    return seen > 0.6 ? { x: r.left, y: r.top, w: r.width, h: r.height } : null;
  };
  const to = quiet ? null : dest();
  const end = to ? LAND : STILL_END;
  const t0 = performance.now();
  const frame = (now) => {
    const t = Math.min(end, (now - t0) / 1000);
    if (to) {
      // (the target is measured again each frame: the page may still be settling)
      const goal = dest() || to;
      c.place(between(from, goal, ease(span(t, [0, 0.82]))));
      c.wall.style.opacity = String(1 - ease(span(t, [0.08, 0.6])));
      c.pn.style.opacity = String(1 - span(t, [0.78, 1]));
    } else {
      c.root.style.opacity = String(1 - ease(span(t, [0, STILL_END])));
    }
    if (t < end) requestAnimationFrame(frame);
    else {
      c.stop();
      c.root.remove();
    }
  };
  requestAnimationFrame(frame);
  // (a background tab gets no frames: it is just gone)
  setTimeout(() => {
    c.stop();
    c.root.remove();
  }, end * 1000 + 1500);
}
