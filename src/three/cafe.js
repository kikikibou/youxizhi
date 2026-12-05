import * as THREE from 'three';

/**
 * 双人成行计时器's café, in the tip of the 辩论 plaza's left sky bridge arm
 * (debate() in buildings.js). The two arms stop short of each other; the
 * left one's cut end, which faces the other tower and is never seen from the
 * plaza, wears the clash point's grapefruit plate. At the card's close-up
 * (pages.js) the upper part of that plate swings up on its top edge like a
 * serving hatch and becomes an awning, and the cut-open arm shows a small
 * café: a window bar for two along the sill, side by side, facing the other
 * tower (two stools, two cups), a coffee bar against its back wall under
 * shelves and a menu, two tables for two, pendant lamps under a slatted
 * timber ceiling; and on the far wall, where the arm meets the tower, a big
 * screen with nothing on it but the timer's two clocks, 正方's and 反方's,
 * running down by turns. Boarding (入座) drops the camera through the window
 * into that screen.
 *
 * All in the debate building's frame. cafeShell() lays the arm's shell, the
 * plate's fixed frame and the furniture into the building's own Builder
 * (merged with the rest); createCafe() makes the moving hatch, the screen's
 * clocks and the menu. update() says whether anything that casts a shadow moved.
 */

/** The left arm's box (debate() in buildings.js): x along the bridge, zb its back face, zf its front. */
export const ARM = { x0: -6.6, x1: -0.2, zb: -10.45, zf: -4.45, y0: 21.5, y1: 24.6 };

const T = 0.22; // the shell's walls
const FLOOR = ARM.y0 + 0.22; // the café's floor
const CEIL = ARM.y1 - 0.3; // its ceiling
const IN0 = ARM.zb + T; // the back wall's inner face
const IN1 = ARM.zf - T; // the front wall's
const END = -5.9; // the far wall's face (where the arm meets the tower): the screen hangs on it
const SILL = FLOOR + 1.05; // the window bar's top, and the hatch's bottom edge
const PLATE = [-0.3, -0.15]; // the clash point's plate (x), as on the right arm's tip
const JAMB = 0.28; // the plate's fixed sides (z), either side of the hatch
const MID = (ARM.zb + ARM.zf) / 2; // the window's middle
const SEATS = [MID + 0.7, MID - 0.7]; // the window bar's two places (z)
const OPEN = 1.78; // how far the hatch swings up (radians): an awning tilted up a little

// The screen on the far wall (16:9), its middle: pages.js aims the dive at it.
const TV = { w: 2.56, h: 1.44, y: FLOOR + 1.55, z: MID };
export const CAFE_SCREEN = [END + 0.065, TV.y, TV.z];

const easeOutBack = (t) => 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2;
const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/**
 * The arm's shell and everything in the café that stays put, into the
 * building's Builder `b` (in place of the solid arm). Seen from outside it is
 * the same box as before, and with the hatch shut, the same grapefruit tip.
 */
export function cafeShell(b) {
  const { x0, x1, zb, zf, y0, y1 } = ARM;
  // The shell: floor slab, roof slab, back and front walls, the far end.
  b.box('white', [x0, y0, zb], [x1, FLOOR - 0.02, zf]);
  b.box('white', [x0, CEIL, zb], [x1, y1, zf]);
  b.box('white', [x0, y0, zb], [x1, y1, IN0]);
  b.box('white', [x0, y0, IN1], [x1, y1, zf]);
  b.box('white', [x0, y0, zb], [END, y1, zf]);
  // The plate's fixed parts: its two sides and the sill under the hatch.
  // (A hair over the arm's edges, as the plate was: coplanar faces flicker.)
  const [p0, p1] = PLATE;
  b.box('orange', [p0, y0 - 0.03, zb - 0.03], [p1, y1 + 0.03, zb + JAMB]);
  b.box('orange', [p0, y0 - 0.03, zf - JAMB], [p1, y1 + 0.03, zf + 0.05]);
  b.box('orange', [p0, y0 - 0.03, zb + JAMB], [p1, SILL, zf - JAMB]);

  // Inside: a terrazzo floor; the parapet under the window bar; the bar
  // itself, walnut; the front wall's window band seen from inside.
  b.box('concrete', [END, FLOOR - 0.02, IN0], [-0.6, FLOOR, IN1]);
  b.box('white', [-0.6, FLOOR - 0.02, IN0], [p0, SILL - 0.05, IN1]);
  b.box('trunk', [-1.0, SILL - 0.05, IN0], [p0, SILL, IN1]);
  b.box('glass', [END, y0 + 0.75, IN1 - 0.02], [-0.6, y1 - 0.45, IN1]);
  // A slatted timber ceiling, lit warm, and a cove light along each wall.
  for (let x = END + 0.35; x < -0.7; x += 0.42) b.box('warm', [x - 0.07, CEIL - 0.07, IN0], [x + 0.07, CEIL, IN1]);
  for (const [za, zc] of [[IN0, IN0 + 0.1], [IN1 - 0.1, IN1]]) b.box('strip', [END, CEIL - 0.1, za], [-0.6, CEIL - 0.07, zc]);

  // The window bar's two stools (grapefruit seats) and two cups, side by side.
  for (const z of SEATS) {
    const x = -1.5;
    b.cyl('metal', x, z, FLOOR, FLOOR + 0.03, 0.2, 20);
    b.cyl('metal', x, z, FLOOR, FLOOR + 0.7, 0.028, 8);
    const ring = new THREE.TorusGeometry(0.16, 0.012, 6, 24);
    ring.rotateX(Math.PI / 2);
    b.geo('metal', ring, x, FLOOR + 0.3, z);
    b.cyl('orange', x, z, FLOOR + 0.7, FLOOR + 0.77, 0.2, 20);
    cup(b, -0.62, z);
  }
  // A lamp over each place, and one over each table.
  for (const z of SEATS) pendant(b, -0.85, z, SILL + 0.78);

  // The coffee bar against the back wall: a timber front, a dark top; the
  // espresso machine, a grinder, cups; open shelves over it.
  const [bx0, bx1] = [-5.45, -2.55];
  b.box('warm', [bx0, FLOOR, IN0], [bx1, FLOOR + 0.98, IN0 + 0.6]);
  b.box('stone', [bx0 - 0.04, FLOOR + 0.98, IN0], [bx1 + 0.04, FLOOR + 1.03, IN0 + 0.64]);
  const top = FLOOR + 1.03;
  b.box('metal', [-4.55, top, IN0 + 0.08], [-3.85, top + 0.4, IN0 + 0.5]);
  b.box('stone', [-4.5, top + 0.4, IN0 + 0.1], [-3.9, top + 0.43, IN0 + 0.46]);
  for (const x of [-4.4, -4.0]) b.box('stone', [x - 0.05, top + 0.12, IN0 + 0.5], [x + 0.05, top + 0.22, IN0 + 0.58]);
  b.box('strip', [-4.48, top + 0.3, IN0 + 0.5], [-3.92, top + 0.33, IN0 + 0.51]);
  for (const x of [-4.4, -4.2, -4.0]) b.cyl('white', x, IN0 + 0.28, top + 0.43, top + 0.5, 0.035, 10);
  b.cyl('stone', -3.5, IN0 + 0.3, top, top + 0.3, 0.09, 12);
  b.taper('glass', -3.5, IN0 + 0.3, top + 0.3, top + 0.46, 0.05, 0.1, 12);
  for (let x = -5.25; x < -4.8; x += 0.12) b.cyl('white', x, IN0 + 0.4, top, top + 0.09, 0.04, 10);
  b.cyl('glass', -3.0, IN0 + 0.35, top, top + 0.02, 0.17, 20); // a cake stand, its dome
  b.geo('glass', new THREE.SphereGeometry(0.15, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), -3.0, top + 0.02, IN0 + 0.35);
  for (const y of [FLOOR + 1.62, FLOOR + 2.04]) {
    b.box('trunk', [bx0, y, IN0], [bx1, y + 0.04, IN0 + 0.26]);
    for (let x = bx0 + 0.2, k = 0; x < bx1 - 0.1; x += 0.24, k++) {
      if (k % 4 === 3) continue;
      const key = ['white', 'pot', 'white', 'glass'][k % 4];
      b.cyl(key, x, IN0 + 0.13, y + 0.04, y + 0.04 + (key === 'glass' ? 0.2 : 0.11), key === 'glass' ? 0.06 : 0.045, 10);
    }
  }
  // (the menu board hangs on the back wall right of the shelves: createCafe)
  b.box('trunk', [-2.28, FLOOR + 1.12, IN0], [-1.02, FLOOR + 2.06, IN0 + 0.03]);

  // Two tables for two, the chairs facing each other across them.
  // (the nearer one's lamp would hang in front of the screen, seen from the gap: none)
  for (const [tx, tz, lamp] of [[-2.7, IN1 - 0.85, false], [-4.35, MID - 0.95, true]]) {
    b.cyl('metal', tx, tz, FLOOR, FLOOR + 0.03, 0.22, 20);
    b.cyl('metal', tx, tz, FLOOR, FLOOR + 0.72, 0.03, 8);
    b.cyl('white', tx, tz, FLOOR + 0.72, FLOOR + 0.75, 0.32, 24);
    for (const s of [-1, 1]) chair(b, tx, tz + s * 0.56, s);
    cup(b, tx + 0.05, tz - 0.14, FLOOR + 0.75);
    cup(b, tx - 0.05, tz + 0.14, FLOOR + 0.75);
    if (lamp) pendant(b, tx, tz, FLOOR + 1.85);
  }
  // A low cabinet under the screen.
  b.box('trunk', [END, FLOOR, MID - 1.1], [END + 0.42, FLOOR + 0.52, MID + 1.1]);
  b.box('stone', [END, FLOOR + 0.52, MID - 1.13], [END + 0.45, FLOOR + 0.55, MID + 1.13]);
  // The screen's dark bezel on the far wall (the picture itself: createCafe).
  b.box('stone', [END, TV.y - TV.h / 2 - 0.05, TV.z - TV.w / 2 - 0.05], [END + 0.06, TV.y + TV.h / 2 + 0.05, TV.z + TV.w / 2 + 0.05]);
}

/** A cup of coffee on its saucer at (x, z), standing on height y. */
function cup(b, x, z, y = SILL) {
  b.cyl('white', x, z, y, y + 0.012, 0.075, 16);
  b.taper('white', x, z, y + 0.012, y + 0.085, 0.034, 0.045, 14);
  b.cyl('trunk', x, z, y + 0.07, y + 0.078, 0.041, 14);
  b.box('white', [x + 0.04, y + 0.03, z - 0.006], [x + 0.07, y + 0.07, z + 0.006]);
}

/** A pendant lamp hanging from the ceiling at (x, z), its shade's rim at y. */
function pendant(b, x, z, y) {
  b.box('metal', [x - 0.006, y + 0.2, z - 0.006], [x + 0.006, CEIL, z + 0.006]);
  b.taper('metal', x, z, y, y + 0.2, 0.17, 0.035, 18);
  b.cyl('bulb', x, z, y - 0.01, y + 0.06, 0.07, 12);
}

/** A café chair at (x, z), its back away from the table (side s: ±1 along z). */
function chair(b, x, z, s) {
  const seat = FLOOR + 0.45;
  b.box('trunk', [x - 0.2, seat - 0.04, z - 0.2], [x + 0.2, seat, z + 0.2]);
  for (const [dx, dz] of [[-0.17, -0.17], [0.17, -0.17], [-0.17, 0.17], [0.17, 0.17]]) b.box('metal', [x + dx - 0.015, FLOOR, z + dz - 0.015], [x + dx + 0.015, seat - 0.04, z + dz + 0.015]);
  const zb = z + s * 0.19;
  b.box('trunk', [x - 0.2, seat + 0.1, zb - 0.02], [x + 0.2, seat + 0.42, zb + 0.02]);
  for (const dx of [-0.17, 0.17]) b.box('metal', [x + dx - 0.015, seat, zb - 0.015], [x + dx + 0.015, seat + 0.42, zb + 0.015]);
}

/** The menu board: chalk on black, the café's name over a short list. */
function menuTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 384;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#25282a';
  ctx.fillRect(0, 0, 512, 384);
  ctx.fillStyle = '#f3efe4';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.font = `italic 600 46px Georgia, "Times New Roman", serif`;
  ctx.fillText('Tête-à-Tête', 256, 56);
  ctx.font = `600 15px "Microsoft YaHei", "PingFang SC", sans-serif`;
  ctx.fillStyle = 'rgba(243, 239, 228, 0.6)';
  ctx.fillText('C A F É  ·  双 人 座', 256, 100);
  ctx.fillRect(96, 122, 320, 2);
  const items = [['美式', '18'], ['拿铁', '22'], ['正方特调', '24'], ['反方特调', '24'], ['双人套餐', '40']];
  ctx.font = `500 30px "Microsoft YaHei", "PingFang SC", sans-serif`;
  items.forEach(([name, price], i) => {
    const y = 160 + i * 44;
    ctx.fillStyle = '#f3efe4';
    ctx.textAlign = 'left';
    ctx.fillText(name, 92, y);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#f2ce3b';
    ctx.fillText(price, 420, y);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const DIGITS = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg'];
const CLOCK = { lit: new THREE.Color('#f3f6f8'), idle: new THREE.Color('#7d868c'), ghost: new THREE.Color('#1d2327'), speak: new THREE.Color('#f26a1b') };

/**
 * The big screen's face: dark glass with the timer's two clocks on it,
 * 正方's on the left and 反方's on the right, in seven-segment digits whose
 * unlit segments show faintly. They are shapes, not a picture, so they stay
 * sharp however close the camera comes (入座's dive ends with the screen
 * filling the view). The one speaking runs down, bright, with a grapefruit
 * bar under it; they take turns every 8 s. Faces +z in its own frame.
 */
function clockScreen() {
  const group = new THREE.Group();
  const basic = (color) => new THREE.MeshBasicMaterial({ color, toneMapped: false });
  group.add(new THREE.Mesh(new THREE.PlaneGeometry(TV.w, TV.h), basic(0x121619)));

  // A segment: a long hexagon with mitred tips (they meet at a digit's corners).
  const D = { w: 0.19, h: 0.44, t: 0.048, gap: 0.01, space: 0.05, colon: 0.13 };
  const seg = (len) => {
    const a = len / 2;
    const b = D.t / 2;
    const s = new THREE.Shape().moveTo(-a, 0).lineTo(-a + b, b).lineTo(a - b, b).lineTo(a, 0).lineTo(a - b, -b).lineTo(-a + b, -b).closePath();
    return new THREE.ShapeGeometry(s);
  };
  const SY = D.h / 2 - D.t / 2; // the top and bottom segments' middles, up and down from the digit's
  const SX = D.w / 2 - D.t / 2; // the side segments', left and right
  // per digit: a, g, d across; b, c, e, f upright
  const across = { a: [0, SY], g: [0, 0], d: [0, -SY] };
  const upright = { b: [SX, SY / 2], c: [SX, -SY / 2], e: [-SX, -SY / 2], f: [-SX, SY / 2] };
  const mat = basic(0xffffff);
  const mesh = (geo, n) => {
    const m = new THREE.InstancedMesh(geo, mat, n);
    m.frustumCulled = false;
    group.add(m);
    return m;
  };
  const segA = mesh(seg(D.w - D.t - 2 * D.gap), 8 * 3);
  const segU = mesh(seg(SY - 2 * D.gap).rotateZ(Math.PI / 2), 8 * 4);
  const dots = mesh(new THREE.PlaneGeometry(D.t, D.t), 4);
  const bars = mesh(new THREE.PlaneGeometry(4 * D.w + 2 * D.space + D.colon, 0.03), 2);

  // Where everything sits: the two clocks either side of the middle, a little above it.
  const half = 2 * D.w + D.space + D.colon / 2; // a clock's half-width
  const y0 = 0.05;
  const place = new THREE.Matrix4();
  const at = (m, i, x, y) => m.setMatrixAt(i, place.makeTranslation(x, y, 0.004));
  const cols = [-(D.colon / 2 + D.w * 1.5 + D.space), -(D.colon / 2 + D.w / 2), D.colon / 2 + D.w / 2, D.colon / 2 + D.w * 1.5 + D.space];
  for (let side = 0; side < 2; side++) {
    const cx = (side ? 1 : -1) * (half + 0.08);
    cols.forEach((dx, k) => {
      const n = side * 4 + k;
      Object.values(across).forEach(([x, y], j) => at(segA, n * 3 + j, cx + dx + x, y0 + y));
      Object.values(upright).forEach(([x, y], j) => at(segU, n * 4 + j, cx + dx + x, y0 + y));
    });
    at(dots, side * 2, cx, y0 + SY * 0.42);
    at(dots, side * 2 + 1, cx, y0 - SY * 0.42);
    at(bars, side, cx, y0 - D.h / 2 - 0.13);
  }

  let shown = '';
  const TURN = 8;
  const update = (time) => {
    const r = time % (2 * TURN);
    const turns = Math.floor(time / (2 * TURN)) * TURN;
    const who = r < TURN ? 0 : 1;
    const left = [705 - turns - Math.min(r, TURN), 720 - turns - Math.max(0, r - TURN)].map((s) => Math.ceil((((s % 720) + 720) % 720) - 1e-6));
    const key = `${left}|${who}`;
    if (key === shown) return;
    shown = key;
    left.forEach((s, side) => {
      const m = Math.floor(s / 60);
      const digits = [Math.floor(m / 10), m % 10, Math.floor((s % 60) / 10), s % 10];
      const lit = side === who ? CLOCK.lit : CLOCK.idle;
      digits.forEach((v, k) => {
        const n = side * 4 + k;
        Object.keys(across).forEach((name, j) => segA.setColorAt(n * 3 + j, DIGITS[v].includes(name) ? lit : CLOCK.ghost));
        Object.keys(upright).forEach((name, j) => segU.setColorAt(n * 4 + j, DIGITS[v].includes(name) ? lit : CLOCK.ghost));
      });
      dots.setColorAt(side * 2, lit);
      dots.setColorAt(side * 2 + 1, lit);
      bars.setColorAt(side, side === who ? CLOCK.speak : CLOCK.ghost);
    });
    for (const m of [segA, segU, dots, bars]) m.instanceColor.needsUpdate = true;
  };
  update(0);
  return { group, update };
}

/**
 * The moving hatch (the plate's upper part, hinged on its top edge) and the
 * café's other moving or drawn pieces: the big screen's clocks and the menu board.
 */
export function createCafe(mats) {
  const group = new THREE.Group();
  const shadowed = (m) => ((m.castShadow = m.receiveShadow = true), m);
  const { zb, zf, y1 } = ARM;
  const [p0, p1] = PLATE;

  // The hatch: grapefruit outside, inside a lining striped white and
  // grapefruit like a café's awning, and a light strip along its free edge
  // (when it is up: an awning over the bar, lit underneath).
  const pivot = new THREE.Group();
  const top = y1 + 0.03;
  pivot.position.set(p1, top, MID);
  group.add(pivot);
  const h = top - SILL;
  const len = zf - zb - 2 * JAMB;
  const part = (mat, [ax, ay, az], [bx, by, bz]) => {
    const g = new THREE.BoxGeometry(bx - ax, by - ay, bz - az).translate((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
    pivot.add(shadowed(new THREE.Mesh(g, mat)));
  };
  part(mats.orange, [p0 - p1, -h, -len / 2], [0, 0, len / 2]);
  const n = 11; // stripes (odd: white at both ends)
  const sw = (len - 0.12) / n;
  for (let i = 0; i < n; i++) {
    const z0 = -len / 2 + 0.06 + i * sw;
    part(i % 2 ? mats.orange : mats.white, [p0 - p1 - 0.025, -h + 0.06, z0], [p0 - p1, -0.08, z0 + sw]);
  }
  part(mats.strip, [p0 - p1 - 0.05, -h + 0.12, -len / 2 + 0.2], [p0 - p1 - 0.025, -h + 0.2, len / 2 - 0.2]);

  // The big screen: the timer's two clocks on its dark glass (clockScreen).
  const clocks = clockScreen();
  clocks.group.rotation.y = Math.PI / 2;
  clocks.group.position.set(...CAFE_SCREEN);
  group.add(clocks.group);

  // The menu board, right of the shelves.
  const menu = new THREE.Mesh(new THREE.PlaneGeometry(1.16, 0.87), new THREE.MeshBasicMaterial({ map: menuTexture(), toneMapped: false, color: 0xdedad2 }));
  menu.position.set(-1.65, FLOOR + 1.59, IN0 + 0.035);
  group.add(menu);

  let open = 0; // 0 shut … 1 up
  let want = 0;
  let from = 0;
  let k = 1; // the hatch's tween, 0 … 1
  let wait = 0; // seconds before it starts

  return {
    group,
    /** Swing the hatch up (true) or shut; `instant`: there already; `delay`: in seconds. */
    set(up, instant = false, delay = 0) {
      const to = up ? 1 : 0;
      if (instant) {
        open = want = to;
        k = 1;
        wait = 0;
        pivot.rotation.z = OPEN * open;
        return;
      }
      if (to === want) return;
      from = open;
      want = to;
      k = 0;
      wait = delay;
    },
    /** `here`: its site is the one in view (the clocks run then). */
    update(dt, time, night, here) {
      if (here) clocks.update(time);
      if (k >= 1) return false;
      if (wait > 0) {
        wait -= dt;
        return false;
      }
      k = Math.min(1, k + dt / (want ? 1.15 : 0.8));
      open = from + (want - from) * (want ? easeOutBack(k) : easeInOut(k));
      pivot.rotation.z = OPEN * open;
      return true;
    },
  };
}
