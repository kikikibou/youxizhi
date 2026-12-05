/**
 * 搭台：整台操作台的 DOM / SVG 只在这里建一次（参数变了才整台重建），render 每帧只改变了的属性。
 * 部件照样张 13；新加的零件：屏幕外框的发言光导、「告急」灯、「暂停 HOLD」灯、「读秒」灯、带保护罩的「完美」键、
 * 照片窗里的读秒读数屏、没有照片时的名牌、评委三种面板、隐藏评委时的关卡排灯、联网时的 LINK 灯。
 */

import type { Side } from '../engine/index.ts';
import { mkGuard, mkLamp, type Guard, type Lamp } from './lamps.ts';
import {
  BUS,
  CH,
  CX0,
  CY,
  DCELL,
  DCWS,
  DCW,
  DIGIT_CY,
  DIGIT_H,
  FY,
  JLY,
  RX,
  XFY,
  cellCx,
  cellX,
  markX,
  type Layout,
} from './layout.ts';
import { fitDigits } from './metrics.ts';
import { chev, ink, nameplate, node, panel, rail, screws, sleeve, sticker } from './parts.ts';
import { CN, LAT, el, rrect, sv } from './util.ts';

export interface ScrUI {
  bz: HTMLElement;
  spkr: HTMLElement;
  /** 发言方：玻璃边缘的白光框 */
  spke: HTMLElement;
  ghost: HTMLElement;
  dimL: HTMLElement;
  dim: HTMLElement[];
  litL: HTMLElement;
  lit: HTMLElement[];
  wash: HTMLElement;
  washR: HTMLElement;
  swp: HTMLElement;
  refl: HTMLElement;
  b1: HTMLElement;
  b2: HTMLElement;
  edge: HTMLElement;
  edgeA: HTMLElement;
  spk: Lamp;
  low: Lamp;
  dn: Lamp;
  rv: Lamp;
  /** 上一次写进去的字 */
  shown: string;
}

export interface IdUI {
  side: Side;
  img: HTMLImageElement;
  npl: SVGSVGElement;
  plq: HTMLElement;
  pOff: HTMLElement;
  grd: HTMLElement;
  grdD: HTMLElement;
  dim: HTMLElement;
  shut: HTMLElement;
  nm: HTMLElement;
  st: Lamp;
  gd: Guard;
  sk: Lamp;
  used: Lamp;
}

export interface RingUI {
  d: string;
  glow: SVGPathElement;
  core: SVGPathElement;
  dot: SVGCircleElement;
  L: number;
}

export interface JudgeUI {
  seat: number;
  img: HTMLImageElement | null;
  npl: SVGSVGElement | null;
  flash: HTMLElement | null;
  nm: HTMLElement | null;
  slots: Lamp[];
  usedL: Lamp;
  gd: Guard;
}

export interface PathUI {
  glow: SVGPathElement;
  core: SVGPathElement;
  head: SVGCircleElement;
  bloom: HTMLElement;
  L: number;
  key: string | null;
  /** 最近一次被用到的帧号 */
  stamp: number;
}

export interface XfUI {
  dots: SVGPathElement;
  edge: SVGPathElement;
  pg: SVGPathElement;
  pc: SVGPathElement;
  L: number;
}

export interface UI {
  L: Layout;
  scr: Record<Side, ScrUI>;
  id: Record<Side, IdUI>;
  og: Record<Side, RingUI>;
  mw: Lamp;
  mc: Lamp;
  hold: Lamp;
  anL: SVGLineElement;
  anB: SVGCircleElement;
  last: Lamp;
  bonus: Lamp;
  grace: Lamp;
  open: Lamp;
  clear: Lamp;
  perfect: Lamp;
  gClear: Guard;
  gPerfect: Guard;
  valve: SVGGElement;
  /** 交输光导：0 = 正方 → 反方，1 = 反方 → 正方 */
  xf: [XfUI, XfUI];
  xfHit: Record<Side, SVGCircleElement>;
  fuseG: SVGLineElement;
  fuseC: SVGLineElement;
  sparkG: SVGCircleElement;
  sparkC: SVGCircleElement;
  mkG: SVGPathElement;
  mkC: SVGPathElement;
  ember: HTMLElement;
  bloomA: HTMLElement;
  bloomX: HTMLElement;
  lvT: HTMLElement;
  lvD: HTMLElement;
  lvTail: HTMLElement;
  lvGuan: HTMLElement;
  topic: { box: HTMLElement; l1: HTMLElement; l2: HTMLElement };
  cells: Lamp[];
  judges: JudgeUI[];
  paths: PathUI[];
  lip: HTMLElement;
  link: Lamp | null;
  levels: Lamp[];
  /** 手动票（不属于任何评委）的光从哪里出发 */
  voteSrc: { x: number; y: number };
}

const PATHS = 12;

function buildScreen(side: Side, pnl: Element, parts: Element): ScrUI {
  const isL = side === 'pro';
  const mx = isL ? 40 : 1036;
  const my = 16;
  const mw = 844;
  panel(pnl, mx, my, mw, 348, isL ? 11 : 12);
  const wx = mx + 42;
  const wy = my + 66;
  const bz = el(parts, 'bz', `left:${wx - 8}px;top:${wy - 8}px;width:776px;height:264px`);
  const spkr = el(bz, 'spkr');
  const g = el(bz, 'gls'); // 玻璃 762 × 250
  const refl = el(g, 'refl');
  const wash = el(g, 'gl wash', 'background:#FFFFFF');
  const washR = el(g, 'gl wash', 'background:#FF4A3D');
  const swp = el(g, 'swp');
  const { fs, top } = fitDigits(DIGIT_H, DIGIT_CY, DCW + 6);
  const mkD = (c: string, t: string): [HTMLElement, HTMLElement[]] => {
    const Ly = el(g, 'gl ' + c);
    return [
      Ly,
      DCELL.map((x, k) => {
        const s = el(Ly, 'dg', `left:${x + DCWS[k] / 2 - 90}px;top:${top}px;width:180px;font-size:${fs}px`);
        s.textContent = t[k];
        return s;
      }),
    ];
  };
  const [ghost] = mkD('dgh', '88:88');
  const [dimL, dim] = mkD('ddim', '00:00');
  const [litL, lit] = mkD('dlit', '00:00');
  const b1 = el(g, 'bootl');
  const b2 = el(g, 'bootl');
  const spke = el(g, 'spke');
  const edge = el(g, 'edge');
  const edgeA = el(g, 'edge amb');
  ghost.style.opacity = '0.045';
  // 面板刻字
  if (isL) {
    ink(parts, mx + 38, my + 18, '正方', { fs: 28, css: 'color:#15191C' });
    ink(parts, mx + 104, my + 29, 'PRO', { lat: true, fs: 13, dim: true });
  } else {
    ink(parts, mx + mw - 38, my + 18, '反方', { fs: 28, align: 'r', css: 'color:#15191C' });
    ink(parts, mx + mw - 104, my + 29, 'CON', { lat: true, fs: 13, dim: true, align: 'r' });
  }
  ink(parts, wx + 186, wy + 262, 'MIN', { lat: true, fs: 11, dim: true, align: 'c' });
  ink(parts, wx + 574, wy + 262, 'SEC', { lat: true, fs: 11, dim: true, align: 'c' });
  sticker(parts, isL ? mx + 336 : mx + mw - 336, my + 22, isL ? 'D1' : 'D2', '剩余时间', { cn: true, align: isL ? undefined : 'r' });
  // 屏上沿的告示键：发言中 | 告急 | 倒地 | 复活（反方镜像）
  const ay = my + 12;
  const ah = 40;
  const at = (x: number, w: number) => (isL ? mx + x : mx + mw - x - w);
  const f20 = `500 20px ${CN}`;
  const spk = mkLamp(parts, at(176, 140), ay, 140, ah, [{ txt: '发言中', font: f20, col: 'white', lens: true, ins: [6, 5], ls: '.2em' }]);
  const low = mkLamp(parts, at(454, 108), ay, 108, ah, [{ txt: '告急', font: f20, col: 'amber', lens: true, ins: [6, 5], ls: '.2em' }]);
  const dn = mkLamp(parts, at(574, 108), ay, 108, ah, [{ txt: '倒地', font: f20, col: 'red', lens: true, ins: [6, 5], ls: '.2em' }]);
  const rv = mkLamp(parts, at(694, 108), ay, 108, ah, [{ txt: '复活', font: f20, col: 'green', lens: true, ins: [6, 5], ls: '.2em' }]);
  return { bz, spkr, spke, ghost, dimL, dim, litL, lit, wash, washR, swp, refl, b1, b2, edge, edgeA, spk, low, dn, rv, shown: '' };
}

function buildID(side: Side, parts: Element): IdUI {
  const isL = side === 'pro';
  const px = isL ? 16 : 1544;
  const py = 476;
  const bx = isL ? px + 28 : px + 360 - 28 - 200;
  const by = py + 26;
  const win = el(parts, 'pwin', `left:${bx}px;top:${by}px`);
  screws(win, 200, 260, 5, isL ? 7 : 8);
  const gl = el(win, 'glass');
  const img = el(gl, '', 'display:none', 'img');
  img.alt = '';
  img.draggable = false;
  const npl = nameplate(isL ? 'A' : 'B', isL ? 'CREW A' : 'CREW B', 180, 240);
  gl.appendChild(npl);
  const plq = el(gl, 'plq');
  const pOff = el(el(plq, 'pt'), '', '', 'span');
  el(plq, 'crew').textContent = isL ? 'CREW A' : 'CREW B';
  // 读秒：照片窗翻成一块小读数屏
  const grd = el(gl, 'grd');
  el(grd, 'gk').textContent = '读秒';
  el(grd, 'gl2').textContent = 'GRACE';
  const gfit = fitDigits(150, 128, 168);
  const gfit2 = fitDigits(96, 128, 84);
  const grdD = el(grd, 'dg', `top:${gfit.top}px;font-size:${gfit.fs}px`);
  grdD.textContent = '5';
  grdD.dataset.f1 = `${gfit.fs}px|${gfit.top}px`;
  grdD.dataset.f2 = `${gfit2.fs}px|${gfit2.top}px`;
  el(gl, 'gsheen');
  const dim = el(gl, 'dimov');
  const shut = el(gl, 'shut');
  el(gl, 'rim');
  const nm = el(parts, 'pname', isL ? `left:${bx}px;top:${by + 276}px` : `left:${bx + 200}px;top:${by + 276}px;transform:translateX(-100%)`);
  sticker(parts, isL ? bx : bx + 200, by + 311, isL ? 'A' : 'B', isL ? '正方 · CREW A' : '反方 · CREW B', { cn: true, align: isL ? undefined : 'r' });
  const cx = isL ? px + 290 : px + 70;
  ink(parts, cx, py + 30, '倒地 / 复活', { fs: 14, dim: true, align: 'c', css: 'letter-spacing:.06em' });
  const st = mkLamp(parts, cx - 44, py + 50, 88, 78, [
    { txt: 'FAULT', font: `700 14px ${LAT}`, col: 'red', lens: true, ins: [5, 4], ls: '.1em' },
    { txt: 'AVAIL', font: `700 14px ${LAT}`, col: 'green', lens: true, ins: [5, 4], ls: '.1em' },
  ]);
  ink(parts, cx, py + 147, '跳题', { fs: 15, align: 'c', css: 'letter-spacing:.2em' });
  const sk = mkLamp(parts, cx - 30, py + 192, 60, 56, [{ txt: 'SKIP', font: `700 13px ${LAT}`, col: 'white', ls: '.12em' }]);
  const gd = mkGuard(parts, cx - 34, py + 188, 68, 64);
  const used = mkLamp(parts, cx - 36, py + 290, 72, 32, [{ txt: '已用', font: `500 15px ${CN}`, col: 'white', lens: true, ins: [5, 5], ls: '.24em' }]);
  return { side, img, npl, plq, pOff, grd, grdD, dim, shut, nm, st, gd, sk, used };
}

export function build(stage: HTMLElement, L: Layout): UI {
  stage.textContent = '';
  const hid = sv(stage, 'svg', { width: 0, height: 0, style: 'position:absolute' });
  hid.innerHTML = `<filter id="cool" color-interpolation-filters="sRGB">
    <feColorMatrix type="matrix" values="0.28 0.58 0.14 0 0  0.28 0.58 0.14 0 0  0.28 0.58 0.14 0 0  0 0 0 1 0"/>
    <feComponentTransfer><feFuncR type="table" tableValues="0.06 0.29 0.62 0.90"/><feFuncG type="table" tableValues="0.08 0.33 0.67 0.93"/><feFuncB type="table" tableValues="0.11 0.38 0.72 0.96"/></feComponentTransfer>
  </filter>`;

  const base = el(stage, 'ly');
  const pnl = el(stage, 'ly');
  const prt = sv(stage, 'svg', { class: 'ly', width: 1920, height: 1080, viewBox: '0 0 1920 1080' });
  const parts = el(stage, 'ly');
  const fx = el(stage, 'ly');

  /* --- 舱壁、横梁 --- */
  el(base, 'wall');
  el(base, 'rib');

  /* --- 上沿：两块计时屏 + 中间告警面板 --- */
  const scr = { pro: buildScreen('pro', pnl, parts), con: buildScreen('con', pnl, parts) };
  panel(pnl, 892, 16, 136, 348, 13);
  ink(parts, 960, 23, 'C&W', { lat: true, fs: 9, align: 'c', dim: true });
  const two = (a: string, b: string) => ({ fonts: [`700 13px ${LAT}`, `500 18px ${CN}`], txt: `${a}\n${b}`, ls: '.1em', gap: 7, lens: true, ins: [6, 6] as [number, number] });
  const mw = mkLamp(parts, 906, 36, 108, 70, [{ ...two('WARNING', '告警'), col: 'red' }]);
  const mc = mkLamp(parts, 906, 112, 108, 70, [{ ...two('CAUTION', '注意'), col: 'amber' }]);
  const hold = mkLamp(parts, 906, 188, 108, 70, [{ ...two('HOLD', '暂停'), col: 'white' }]);
  ink(parts, 960, 268, 'LAMP TEST', { lat: true, fs: 10, align: 'c', dim: true });
  const ann = sv(parts, 'svg', { width: 108, height: 78, viewBox: '0 0 108 78', style: 'position:absolute;left:906px;top:280px;overflow:visible' });
  ann.innerHTML = `<defs><linearGradient id="anm" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset=".5" stop-color="#C6CDD2"/><stop offset="1" stop-color="#7F898F"/></linearGradient>
    <linearGradient id="anp" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#EDF0F1"/><stop offset="1" stop-color="#D3D9DC"/></linearGradient></defs>
    <rect x="12" y="3" width="44" height="72" rx="6" fill="url(#anp)" stroke="#A3ACB2" stroke-width="1.2"/>
    <path d="M15 4.6 H53" stroke="#fff"/>
    <circle cx="34" cy="39" r="12" fill="url(#anm)" stroke="#8A949A"/><circle cx="34" cy="39" r="7" fill="#59636A"/>
    <g stroke="#6B747B" stroke-width="1.4"><path d="M60 17 H66"/><path d="M60 39 H66"/><path d="M60 61 H66"/></g>
    <g fill="#262D32" font-family="B612, Segoe UI, Arial, sans-serif" font-weight="700" font-size="11" letter-spacing="1.2"><text x="70" y="21">TEST</text><text x="70" y="43">BRT</text><text x="70" y="65">DIM</text></g>
    <line id="anL" x1="34" y1="39" x2="34" y2="39" stroke="url(#anm)" stroke-width="7" stroke-linecap="round"/>
    <circle id="anB" cx="34" cy="39" r="7" fill="url(#anm)" stroke="#7F898F" stroke-width="1"/>`;
  const anL = ann.querySelector('#anL') as SVGLineElement;
  const anB = ann.querySelector('#anB') as SVGCircleElement;

  /* --- 中控条、两侧身份板、辩题板、票数板、评委板 --- */
  panel(pnl, 16, 392, 1888, 76, 21);
  panel(pnl, 16, 476, 360, 360, 24);
  panel(pnl, 1544, 476, 360, 360, 25);
  panel(pnl, 384, 476, 1152, 120, 22);
  panel(pnl, 384, 604, 1152, 232, 23);
  panel(pnl, 16, 844, 1888, 224, 26);

  /* --- 光导（静态的槽） --- */
  const defs = sv(prt, 'defs');
  defs.innerHTML = `<filter id="bl3" filterUnits="userSpaceOnUse" x="0" y="0" width="1920" height="1080"><feGaussianBlur stdDeviation="3"/></filter>
    <filter id="bl7" filterUnits="userSpaceOnUse" x="0" y="0" width="1920" height="1080"><feGaussianBlur stdDeviation="7"/></filter>`;
  const rg = sv(prt, 'g', { fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
  rail(rg, 'M6,378 H1914', 6); // 横梁里的灯带
  const XF_D = `M${RX.pro},350 V${XFY} H${RX.con} V350`;
  const XF_R = `M${RX.con},350 V${XFY} H${RX.pro} V350`;
  rail(rg, XF_D);
  for (const x of [RX.pro, RX.con]) {
    sleeve(rg, x, 364, true);
    sleeve(rg, x, 392, true);
    node(rg, x, 350);
  }
  ink(parts, RX.pro + 16, 401, 'PRO', { lat: true, fs: 9, dim: true });
  ink(parts, RX.con - 16, 401, 'CON', { lat: true, fs: 9, dim: true, align: 'r' });
  const nC = L.maxCells;
  rail(rg, `M${CX0},${FY} H${cellX(L, nC) - 4}`, 6);
  const tk = sv(prt, 'g', { stroke: '#8E979D', 'stroke-linecap': 'round' });
  const every = nC <= 30 ? 5 : 10;
  for (let i = 0; i < nC; i++) {
    const x = cellCx(L, i);
    const big = i === 0 || (i + 1) % every === 0;
    sv(tk, 'path', { d: `M${x},${FY + 6} V${FY + (big ? 13 : 9)}`, 'stroke-width': big ? 1.6 : 1 });
  }
  const mkX = markX(L);
  rail(rg, `M${mkX},${CY - 8} V${FY + 8}`, 6);
  sv(tk, 'path', { d: `M${mkX - 6},${CY - 16} L${mkX},${CY - 10} L${mkX + 6},${CY - 16}`, 'stroke-width': 1.6, fill: 'none', stroke: '#262D32' });

  // 评委总线（隐藏评委时没有总线，票从票数板下沿进来）
  const hasJ = L.panel !== 'hidden';
  const JRX = L.judges.map((j) => j.rx);
  const dropY = L.panel === 'anonymous' ? JLY + 18 : JLY - 6;
  if (hasJ) {
    const x0 = Math.min(JRX[0], 960);
    const x1 = Math.max(JRX[JRX.length - 1], 960, L.aud?.judge ? L.aud.rx : 0);
    rail(rg, `M${x0},${BUS} H${x1}`);
    for (const x of JRX) rail(rg, `M${x},${BUS} V${dropY}`);
    // 观众模块的竖光导也接在评委总线上（只开观众选题时模块不出票，不接）
    if (L.aud?.judge) {
      rail(rg, `M${L.aud.rx},${BUS} V${JLY - 6}`);
      node(rg, L.aud.rx, BUS);
    }
    rail(rg, `M960,${BUS} V${FY}`);
    sleeve(rg, 960, 840, true);
    node(rg, 960, BUS);
    node(rg, 960, FY);
    chev(rg, 972, 812, 'u');
    if (JRX.length >= 4) {
      chev(rg, JRX[1] + 60, BUS - 11, 'r');
      chev(rg, JRX[JRX.length - 2] - 60, BUS - 11, 'l');
    }
  } else {
    rail(rg, `M960,836 V${FY}`);
    node(rg, 960, FY);
    chev(rg, 972, 812, 'u');
    // 不显示评委时没有总线：观众的光从模块上沿直接接到中轴
    if (L.aud?.judge) rail(rg, `M${L.aud.rx},${JLY - 6} V${BUS} H960 V836`);
  }
  const voteSrc = hasJ ? { x: 960, y: BUS } : { x: 960, y: 834 };

  /* 身份位外圈光导（发言时亮） */
  const ogD: Record<Side, string> = {
    pro: rrect(44 - 9, 502 - 9, 44 + 209, 502 + 269, 12),
    con: rrect(1676 - 9, 502 - 9, 1676 + 209, 502 + 269, 12),
  };
  rail(rg, ogD.pro, 6);
  rail(rg, ogD.con, 6);

  /* --- 动态光：一票的光路、引信、回血、身份位描边 --- */
  const dg = sv(prt, 'g', { fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
  const fuseG = sv(dg, 'line', { y1: FY, y2: FY, stroke: '#FFA21F', 'stroke-width': 9, filter: 'url(#bl3)', opacity: 0 });
  const fuseC = sv(dg, 'line', { y1: FY, y2: FY, stroke: '#FFB13B', 'stroke-width': 3, opacity: 0 });
  const sparkG = sv(dg, 'circle', { cy: FY, r: 12, fill: '#FF8A2A', filter: 'url(#bl7)', opacity: 0 });
  const sparkC = sv(dg, 'circle', { cy: FY, r: 4, fill: '#FFF6E6', opacity: 0 });
  const mkXf = (d: string): XfUI => {
    // 剩余时间回复的流光：和计时屏上回复中的数字同一种橙（原来是绿，站主 2026-11-29 改）
    const edge = sv(dg, 'path', { d, stroke: '#FF9F2E', 'stroke-width': 7, filter: 'url(#bl3)', opacity: 0 });
    const dots = sv(dg, 'path', { d, stroke: '#F08A1C', 'stroke-width': 3, 'stroke-dasharray': '8 14', opacity: 0 });
    const pg = sv(dg, 'path', { d, stroke: '#FF9F2E', 'stroke-width': 12, filter: 'url(#bl3)', opacity: 0 });
    const pc = sv(dg, 'path', { d, stroke: '#FFF1DC', 'stroke-width': 4, opacity: 0 });
    return { dots, edge, pg, pc, L: 0 };
  };
  const xf: [XfUI, XfUI] = [mkXf(XF_D), mkXf(XF_R)];
  const mkG = sv(dg, 'path', { d: `M${mkX},${CY - 8} V${FY + 8}`, stroke: '#B9D0E4', 'stroke-width': 9, filter: 'url(#bl3)', opacity: 0 });
  const mkC = sv(dg, 'path', { d: `M${mkX},${CY - 8} V${FY + 8}`, stroke: '#FFFFFF', 'stroke-width': 3, opacity: 0 });
  const xfHit = {
    pro: sv(dg, 'circle', { cx: RX.pro, cy: 350, r: 16, fill: '#FF9F2E', filter: 'url(#bl7)', opacity: 0 }),
    con: sv(dg, 'circle', { cx: RX.con, cy: 350, r: 16, fill: '#FF9F2E', filter: 'url(#bl7)', opacity: 0 }),
  };
  const mkRing = (side: Side): RingUI => {
    const d = ogD[side];
    const glow = sv(dg, 'path', { d, stroke: '#B9D0E4', 'stroke-width': 8, filter: 'url(#bl3)', opacity: 0 });
    const core = sv(dg, 'path', { d, stroke: '#FFFFFF', 'stroke-width': 2.6, opacity: 0 });
    const dot = sv(dg, 'circle', { r: 3.4, fill: '#FFFFFF', stroke: '#9FB8CC', 'stroke-width': 0.8, opacity: 0 });
    return { d, glow, core, dot, L: 0 };
  };
  const og = { pro: mkRing('pro'), con: mkRing('con') };
  const paths: PathUI[] = [];
  for (let k = 0; k < PATHS; k++) {
    const glow = sv(dg, 'path', { d: 'M0,0', stroke: '#94B8D8', 'stroke-width': 12, filter: 'url(#bl3)', opacity: 0 });
    const core = sv(dg, 'path', { d: 'M0,0', stroke: '#FFFFFF', 'stroke-width': 3.6, opacity: 0 });
    const head = sv(dg, 'circle', { r: 6.5, fill: '#FFFFFF', stroke: '#86AACA', 'stroke-width': 1.4, opacity: 0 });
    paths.push({ glow, core, head, bloom: null as unknown as HTMLElement, L: 0, key: null, stamp: -1 });
  }
  // 交输阀：圆形小窗里一根会转的白色流向条
  const vg = sv(prt, 'g', { transform: `translate(960,${XFY})` });
  sv(vg, 'circle', { r: 24, fill: '#E6E9EB', stroke: '#A3ACB2', 'stroke-width': 1.2 });
  sv(vg, 'circle', { r: 18, fill: '#121619', stroke: '#0A0C0E', 'stroke-width': 1.5 });
  const valve = sv(vg, 'g', { transform: 'rotate(90)' });
  sv(valve, 'rect', { x: -13, y: -3, width: 26, height: 6, rx: 2, fill: '#F3F6F8' });

  /* --- 零件层 --- */
  // 中控条：读秒 | 最后一格 | 奖励时间 | 交输阀 | OPEN | 过关（保护罩） | 完美（保护罩）
  const f16 = `500 16px ${CN}`;
  const grace = mkLamp(parts, 524, 400, 80, 60, [{ txt: '读秒', font: `500 20px ${CN}`, col: 'red', lens: true, ins: [5, 5], ls: '.2em' }]);
  const last = mkLamp(parts, 630, 400, 80, 60, [{ txt: '最后\n一格', font: f16, col: 'red', lens: true, ins: [5, 5], ls: '.14em' }]);
  const bonus = mkLamp(parts, 724, 400, 80, 60, [{ txt: '奖励\n时间', font: f16, col: 'amber', lens: true, ins: [5, 5], ls: '.14em' }]);
  const open = mkLamp(parts, 1116, 400, 80, 60, [{ txt: 'OPEN', font: `700 15px ${LAT}`, col: 'green', lens: true, ins: [5, 5], ls: '.18em' }]);
  const clear = mkLamp(parts, 1210, 400, 80, 60, [{ txt: '过关', font: `500 22px ${CN}`, col: 'orange', lens: true, ins: [5, 5], ls: '.2em' }]);
  const gClear = mkGuard(parts, 1205, 397, 90, 66);
  const perfect = mkLamp(parts, 1316, 400, 80, 60, [{ txt: '完美', font: `500 22px ${CN}`, col: 'orange', lens: true, ins: [5, 5], ls: '.2em' }]);
  const gPerfect = mkGuard(parts, 1311, 397, 90, 66);
  ink(parts, 960, 456, 'X-FEED', { lat: true, fs: 9, dim: true, align: 'c' });
  sticker(parts, 1000, 399, 'XF', '剩余时间回复', { y: true, cn: true });
  // 扶手、魔术贴
  for (const [a, b] of [
    [70, 330],
    [1590, 1850],
  ]) {
    for (const x of [a + 16, b - 16]) {
      const s = el(parts, 'hs', `left:${x - 13}px;top:${XFY - 17}px`);
      el(s, 'scr', 'left:9.5px;top:3px');
      el(s, 'scr', 'left:9.5px;top:24px');
    }
    el(parts, 'hr', `left:${a}px;top:${XFY - 7}px;width:${b - a}px`);
  }
  el(parts, 'vel', 'left:356px;top:408px;width:44px;height:44px');
  el(parts, 'pen', 'left:350px;top:425px;width:44px;transform:rotate(-8deg)');
  el(parts, 'vel', 'left:1522px;top:408px;width:44px;height:44px');
  // 身份板
  const id = { pro: buildID('pro', parts), con: buildID('con', parts) };
  // 辩题板：第 [4] /8 关 + 辩题屏
  ink(parts, 414, 524, '第', { fs: 25, css: 'color:#15191C' });
  const lbz = el(parts, 'tbz', 'left:446px;top:494px;width:58px;height:84px');
  const lw = el(lbz, 'twin');
  const lvT = el(lw, 'gl', 'background:#F6F8F9;opacity:0');
  const lf = fitDigits(51, 36, 44);
  const lf2 = fitDigits(34, 36, 22);
  const lvD = el(lw, 'dg', `left:0;top:${lf.top}px;width:46px;font-size:${lf.fs}px;color:#F3F6F8`);
  lvD.textContent = '1';
  lvD.dataset.f1 = `${lf.fs}px|${lf.top}px`;
  lvD.dataset.f2 = `${lf2.fs}px|${lf2.top}px`;
  const lvTail = ink(parts, 512, 520, `/${L.targetLevels}`, { lat: true, fs: 30, css: 'letter-spacing:.04em;color:#15191C' });
  const lvGuan = ink(parts, 512 + 22 + 18 * String(L.targetLevels).length, 524, '关', { fs: 25, css: 'color:#15191C' });
  const tbz = el(parts, 'tbz', 'left:600px;top:492px;width:900px;height:88px');
  const twin = el(tbz, 'twin');
  const tbox = el(twin, 'ttx');
  const l1 = el(tbox, 'l1', 'font-size:34px', 'span');
  const l2 = el(tbox, 'l2', '', 'span');
  // 票数板
  const bloomA = el(parts, 'bloom warm', `left:${CX0}px;top:${CY - 10}px;width:10px;height:${CH * 0.5 + 16}px`);
  const bloomX = el(parts, 'bloom cool', `left:${CX0 - 10}px;top:${CY - 12}px;width:${L.threshold * L.cp + 16}px;height:${CH + 24}px`);
  for (const P of paths) P.bloom = el(parts, 'bloom cool', `left:0;top:${CY - 14}px;width:${L.cw + 28}px;height:${CH + 28}px`);
  ink(parts, CX0, 620, '票', { fs: 19, css: 'color:#15191C' });
  ink(parts, CX0 + 30, 624, 'VOTE · FUSE', { lat: true, fs: 11, dim: true });
  for (let i = 0; i < nC; i++) {
    const x = cellCx(L, i);
    // 和「过线」两个字挤在一起的刻度数字不印
    if ((i === 0 || (i + 1) % every === 0) && Math.abs(x - mkX) > 34) {
      ink(parts, x, FY + 17, String(i + 1), { lat: true, fs: 12, dim: true, align: 'c', css: 'letter-spacing:0' });
    }
  }
  ink(parts, mkX, FY + 17, '过线', { fs: 14, align: 'c', css: 'letter-spacing:.1em;color:#15191C' });
  // 格子里的 FUSE / VOTE：字号按格宽取，左右各留 2px；太窄（小于 6px）就不印。
  // （原来一律 8px：30 格时 VOTE 比透镜窗还宽，两头被切掉）B612 粗体这四个字母约 2.4 / 2.55 个字号宽
  const fit = (room: number, per: number) => {
    const fs = Math.min(8, Math.floor((room / per) * 2) / 2);
    return fs >= 6 ? fs : 0;
  };
  const fuseFs = fit(L.cw - 6 - 4, 2.4); // 键帽内宽
  const voteFs = fit(L.cw - 6 - 4 - 4, 2.55); // 透镜窗内宽（窗左右各缩 2px）
  const cells: Lamp[] = [];
  for (let i = 0; i < nC; i++) {
    cells.push(
      mkLamp(
        parts,
        cellX(L, i),
        CY,
        L.cw,
        CH,
        [
          { txt: fuseFs ? 'FUSE' : '', font: `700 ${fuseFs}px ${LAT}`, col: 'amber', ls: '0', alt: 'red' },
          { txt: voteFs ? 'VOTE' : '', font: `700 ${voteFs}px ${LAT}`, col: 'blue', ls: '0', lens: true, ins: [2, 4] },
        ],
        'vc',
      ),
    );
  }
  const ember = el(parts, 'ember', `top:${CY + 3}px`);

  // 评委板（或关卡排灯）
  const judges: JudgeUI[] = [];
  const levels: Lamp[] = [];
  if (L.panel === 'named') {
    ink(parts, 46, 858, '评委', { fs: 15, css: 'letter-spacing:.2em;color:#15191C' });
    ink(parts, 92, 860, 'JUDGES', { lat: true, fs: 10, dim: true });
    L.judges.forEach((J, ji) => {
      const gx = J.gx;
      const fr = el(parts, 'jfr', `left:${gx}px;top:${JLY - 4}px`);
      const gl = el(fr, 'gl');
      const img = el(gl, '', 'display:none', 'img');
      img.alt = '';
      img.draggable = false;
      const num = String(ji + 1).padStart(2, '0');
      const npl = nameplate(num, 'SEAT', 82, 112, 'npl');
      gl.appendChild(npl);
      el(gl, 'gsheen');
      const flash = el(gl, 'flsh');
      el(gl, 'rim');
      const tp = el(parts, 'jtp', `left:${gx}px;top:${JLY + 126}px;width:92px`);
      el(tp, '', '', 'b').textContent = num;
      const nm = el(tp, '', '', 'span');
      const slots = [0, 1, 2]
        .slice(0, L.maxVotes)
        .map((k) => mkLamp(parts, gx + 106, JLY + k * 40, 40, 34, [{ bar: [18, 4], col: 'blue', lens: true, ins: [4, 5] }], 'jl'));
      const usedL = mkLamp(parts, gx + 100, JLY + 128, 52, 26, [{ txt: '已用', font: `500 13px ${CN}`, col: 'white', lens: true, ins: [5, 3], ls: '.16em' }]);
      const gd = mkGuard(parts, gx + 102, JLY - 4, 48, 40 * L.maxVotes + 2);
      judges.push({ seat: ji + 1, img, npl, flash, nm, slots, usedL, gd });
    });
  } else if (L.panel === 'anonymous') {
    ink(parts, 46, 858, '评委', { fs: 15, css: 'letter-spacing:.2em;color:#15191C' });
    ink(parts, 92, 860, 'JUDGES', { lat: true, fs: 10, dim: true });
    L.judges.forEach((J, ji) => {
      const gx = J.gx;
      const ly = JLY + 30;
      const slots = [0, 1, 2]
        .slice(0, L.maxVotes)
        .map((k) => mkLamp(parts, gx + 6 + k * 54, ly, 48, 44, [{ bar: [22, 4], col: 'blue', lens: true, ins: [5, 6] }], 'jl'));
      const gd = mkGuard(parts, gx + 2, ly - 4, 54 * L.maxVotes + 4, 52);
      const tp = el(parts, 'jtp num', `left:${gx + 6}px;top:${ly + 72}px`);
      el(tp, '', '', 'b').textContent = String(ji + 1).padStart(2, '0') + ' 号';
      const usedL = mkLamp(parts, gx + 6 + 54 * L.maxVotes - 62, ly + 72, 56, 26, [{ txt: '已用', font: `500 13px ${CN}`, col: 'white', lens: true, ins: [5, 3], ls: '.16em' }]);
      judges.push({ seat: ji + 1, img: null, npl: null, flash: null, nm: null, slots, usedL, gd });
    });
  } else {
    // 不显示评委：底下这块板放关卡排灯（第几关、过了几关），票从票数板下沿进来
    ink(parts, 46, 858, '关卡', { fs: 15, css: 'letter-spacing:.2em;color:#15191C' });
    ink(parts, 92, 860, 'LEVELS', { lat: true, fs: 10, dim: true });
    const n = L.targetLevels;
    // 开了观众投票：右边让给观众模块，关卡排灯在左边那段里居中
    const room = L.aud ? 1700 - L.aud.w - 40 : 1700;
    const mid = L.aud ? 56 + (L.aud.gx - 40 - 56) / 2 : 960;
    const pitch = Math.min(room / n, 176);
    const w = Math.max(24, Math.min(150, pitch - 26));
    const x0 = mid - (pitch * n) / 2;
    const fs = n > 20 ? 14 : n > 12 ? 20 : 30;
    // 每关一只两段键帽：上段是关卡号（过了就亮橙，和「过关」同一种灯），下段「当前」（正在打的这一关亮白）
    for (let i = 0; i < n; i++) {
      const x = Math.round(x0 + pitch * i + (pitch - w) / 2);
      levels.push(
        mkLamp(parts, x, 896, w, 128, [
          { txt: String(i + 1), font: `700 ${fs}px ${LAT}`, col: 'orange', lens: true, ins: [6, 7], ls: '0' },
          { txt: n > 14 ? '' : '当前', font: `500 14px ${CN}`, col: 'white', lens: true, ins: [6, 6], ls: '.2em' },
        ]),
      );
      if (n <= 20) ink(parts, x + w / 2, 1034, `第 ${i + 1} 关`, { fs: 13, dim: true, align: 'c', css: 'letter-spacing:.12em' });
    }
  }
  let link: Lamp | null = null;
  if (L.remote) {
    // 联网时连接状态的小告示灯（只给主席看：断线时亮琥珀，平时不亮）
    link = mkLamp(parts, 1808, 851, 64, 28, [{ txt: 'LINK', font: `700 11px ${LAT}`, col: 'amber', lens: true, ins: [4, 4], ls: '.16em' }]);
    link.s[0].noTest = true;
  }

  /* --- 特效层：横梁灯带 --- */
  const lip = el(fx, 'lippulse');

  const ui: UI = {
    L,
    scr,
    id,
    og,
    mw,
    mc,
    hold,
    anL,
    anB,
    last,
    bonus,
    grace,
    open,
    clear,
    perfect,
    gClear,
    gPerfect,
    valve,
    xf,
    xfHit,
    fuseG,
    fuseC,
    sparkG,
    sparkC,
    mkG,
    mkC,
    ember,
    bloomA,
    bloomX,
    lvT,
    lvD,
    lvTail,
    lvGuan,
    topic: { box: tbox, l1, l2 },
    cells,
    judges,
    paths,
    lip,
    link,
    levels,
    voteSrc,
  };
  // 路径长度要等元素进了文档才量得出
  for (const x of xf) x.L = x.pc.getTotalLength();
  og.pro.L = og.pro.core.getTotalLength();
  og.con.L = og.con.core.getTotalLength();
  return ui;
}

/** 一票的光路：评委的竖光导 → 总线 → 中轴 → 票数条下面的光导 → 那一格。观众票（aud）从观众模块的竖光导出发 */
export function votePath(ui: UI, seat: number | null, cell: number, aud = false): string {
  const L = ui.L;
  const cx = cellCx(L, Math.max(0, Math.min(L.maxCells - 1, cell)));
  if (aud && L.aud) return `M${L.aud.rx},${JLY - 6} V${BUS} H960 V${FY} H${cx} V${CY + CH + 1}`;
  const J = seat !== null ? L.judges[seat - 1] : undefined;
  if (L.panel === 'hidden' || !J) {
    const s = ui.voteSrc;
    return `M${s.x},${s.y} V${FY} H${cx} V${CY + CH + 1}`;
  }
  const y0 = L.panel === 'anonymous' ? JLY + 18 : JLY - 6;
  return `M${J.rx},${y0} V${BUS} H960 V${FY} H${cx} V${CY + CH + 1}`;
}
