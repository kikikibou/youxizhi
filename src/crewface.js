/**
 * 双人成行计时器's big screen face, as the café's TV shows it (src/three/cafe.js)
 * and as its way in draws it again flat (crewveil.js): dark glass with the
 * timer's two clocks, 正方's left and 反方's right, in seven-segment digits
 * whose unlit segments show faintly; the one speaking bright, with a
 * grapefruit bar under it. One set of numbers for both, so the flat one lies
 * exactly over the TV's when the camera has dived into it.
 * Units: the TV's own (metres), its middle at 0, y up.
 */

/** The screen (16:9, the same as the timer page's own screen glass). */
export const FACE = { w: 2.56, h: 1.44 };
/** Which segments each digit lights. */
export const DIGITS = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg'];
/** Colours: lit (the speaker's clock), idle (the other's), the unlit segments, the speaker's bar, the glass. */
export const FACE_COLOR = { lit: '#f3f6f8', idle: '#7d868c', ghost: '#1d2327', speak: '#f26a1b', glass: '#121619' };

/** A digit: width, height, segment thickness, the gap at a segment's tips; the space between digits; the colon's width. */
const D = { w: 0.19, h: 0.44, t: 0.048, gap: 0.01, space: 0.05, colon: 0.13 };
const SY = D.h / 2 - D.t / 2; // the top and bottom segments' middles, up and down from the digit's
const SX = D.w / 2 - D.t / 2; // the side segments', left and right
const Y0 = 0.05; // the clocks sit a little above the middle

/**
 * Where everything is, for whoever draws it: segments (a long hexagon with
 * mitred tips: `len` along it, across if `up` is false), the colon's dots
 * (squares, side `D.t`) and the bars under the clocks. `clock` 0 = 正方's,
 * 1 = 反方's; `digit` 0–3 left to right; `seg` a–g.
 */
export function faceLayout() {
  const across = { a: [0, SY], g: [0, 0], d: [0, -SY] };
  const upright = { b: [SX, SY / 2], c: [SX, -SY / 2], e: [-SX, -SY / 2], f: [-SX, SY / 2] };
  const half = 2 * D.w + D.space + D.colon / 2; // a clock's half-width
  const cols = [-(D.colon / 2 + D.w * 1.5 + D.space), -(D.colon / 2 + D.w / 2), D.colon / 2 + D.w / 2, D.colon / 2 + D.w * 1.5 + D.space];
  const segs = [];
  const dots = [];
  const bars = [];
  for (let clock = 0; clock < 2; clock++) {
    const cx = (clock ? 1 : -1) * (half + 0.08);
    cols.forEach((dx, digit) => {
      for (const [seg, [x, y]] of Object.entries(across)) segs.push({ clock, digit, seg, x: cx + dx + x, y: Y0 + y, up: false });
      for (const [seg, [x, y]] of Object.entries(upright)) segs.push({ clock, digit, seg, x: cx + dx + x, y: Y0 + y, up: true });
    });
    dots.push({ clock, x: cx, y: Y0 + SY * 0.42 }, { clock, x: cx, y: Y0 - SY * 0.42 });
    bars.push({ clock, x: cx, y: Y0 - D.h / 2 - 0.13, w: 4 * D.w + 2 * D.space + D.colon, h: 0.03 });
  }
  return { segs, dots, bars, size: D.t, across: D.w - D.t - 2 * D.gap, upright: SY - 2 * D.gap };
}

/** A segment's outline (a long hexagon, mitred tips), lying along x, `len` long: [x, y] pairs. */
export function segmentShape(len) {
  const a = len / 2;
  const b = D.t / 2;
  return [
    [-a, 0],
    [-a + b, b],
    [a - b, b],
    [a, 0],
    [a - b, -b],
    [-a + b, -b],
  ];
}

/** A clock's four digits for `s` seconds left (mm:ss). */
export function clockDigits(s) {
  const m = Math.floor(s / 60);
  return [Math.floor(m / 10), m % 10, Math.floor((s % 60) / 10), s % 10];
}

/**
 * What the TV shows at `time` (seconds of the world's clock): both clocks'
 * seconds left and whose turn it is. They take turns every 8 s, the one
 * speaking running down, from 11:45 and 12:00.
 */
export function faceAt(time) {
  const TURN = 8;
  const r = time % (2 * TURN);
  const turns = Math.floor(time / (2 * TURN)) * TURN;
  const who = r < TURN ? 0 : 1;
  // (going round every 12 minutes, 12:00 down to 00:01: a full clock shows 12:00, not 00:00)
  const left = [705 - turns - Math.min(r, TURN), 720 - turns - Math.max(0, r - TURN)].map((s) => {
    const v = ((Math.ceil(s - 1e-6) % 720) + 720) % 720;
    return v === 0 ? 720 : v;
  });
  return { left, who };
}
