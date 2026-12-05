/**
 * 规则动画的舞台：1920 × 1080，白色飞船操作台的零件放大成讲解画面。
 * 只有 build()（搭一次）和 apply()（每帧把 Frame 写进 DOM）两件事；apply 不记任何「上一帧」的状态，
 * 只是为了省事，同样的值不重复写。
 */

import { CARD_INFO, CAT_EN, CAT_NAME, EVENT_CARDS, type EventCat } from '../engine/index.ts';
import { OPTION_ROWS, SEARCH } from './copy.ts';
import { BAR, cellX, clamp, ease, H, JUDGE, judgeX, lampX, PHONE, SIDE_X, W, type BannerKind, type Frame, type SideF, type Tone } from './frame.ts';
import { PHONE_SEAT } from './steps.ts';

const NCELL = BAR.n;
const NLEVEL = 8;
const NJUDGE = 7;
const POOL = { callouts: 4, rings: 3, dots: 8, board: 3, sparks: 28 };

/* ------------------------------------------------------------------ DOM 小工具 */

type El = HTMLElement | SVGElement;
const cache = new WeakMap<El, Record<string, string>>();
function css(el: El, prop: string, v: string) {
  let c = cache.get(el);
  if (!c) cache.set(el, (c = {}));
  if (c[prop] === v) return;
  c[prop] = v;
  if (prop.startsWith('--')) (el as HTMLElement).style.setProperty(prop, v);
  else (el as HTMLElement).style.setProperty(prop, v);
}
const op = (el: El, o: number) => css(el, 'opacity', o <= 0.001 ? '0' : o >= 0.999 ? '1' : o.toFixed(3));
const vis = (el: El, o: number) => css(el, 'visibility', o <= 0.001 ? 'hidden' : 'visible');
function attr(el: El, k: string, v: string) {
  let c = cache.get(el);
  if (!c) cache.set(el, (c = {}));
  if (c['@' + k] === v) return;
  c['@' + k] = v;
  el.setAttribute(k, v);
}
function text(el: El, v: string) {
  let c = cache.get(el);
  if (!c) cache.set(el, (c = {}));
  if (c['#text'] === v) return;
  c['#text'] = v;
  el.textContent = v;
}
function klass(el: El, v: string) {
  let c = cache.get(el);
  if (!c) cache.set(el, (c = {}));
  if (c['#class'] === v) return;
  c['#class'] = v;
  el.setAttribute('class', v);
}
function div(parent: Element, cls = '', txt?: string): HTMLDivElement {
  const e = document.createElement('div');
  if (cls) e.className = cls;
  if (txt !== undefined) e.textContent = txt;
  parent.appendChild(e);
  return e;
}
const SVGNS = 'http://www.w3.org/2000/svg';
function svg<K extends keyof SVGElementTagNameMap>(parent: Element, tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const e = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  parent.appendChild(e);
  return e;
}
function fasteners(p: HTMLElement) {
  for (const c of ['tl', 'tr', 'bl', 'br']) div(p, `dz ${c}`);
}
function lamp(parent: Element, t: string, cls = '') {
  return div(parent, `lamp ${cls}`.trim(), t);
}
/** 伪随机（固定种子）：火花方向、紧固件角度 */
function rnd(seed: number): number {
  let s = (seed + 0x6d2b79f5) | 0;
  let x = Math.imul(s ^ (s >>> 15), 1 | s);
  x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
}

/* ------------------------------------------------------------------ 人像 */

/** 辩手：头 + 肩膀的剪影。正方短发，反方齐耳短发（只是让两人分得开） */
function crew(parent: Element, side: 'pro' | 'con') {
  const s = svg(parent, 'svg', { viewBox: '0 0 380 236', class: 'ex-crew' });
  const defs = svg(s, 'defs');
  const lg = svg(defs, 'linearGradient', { id: `bg-${side}`, x1: 0, y1: 0, x2: 0, y2: 1 });
  svg(lg, 'stop', { offset: 0, 'stop-color': '#eef2f4' });
  svg(lg, 'stop', { offset: 1, 'stop-color': '#c3cbd0' });
  svg(s, 'rect', { x: 0, y: 0, width: 380, height: 236, fill: `url(#bg-${side})` });
  const g = svg(s, 'g', { class: 'ex-fig' });
  svg(g, 'path', { d: 'M86 236 C86 168 136 146 190 146 C244 146 294 168 294 236 Z', fill: '#2b333a' });
  svg(g, 'rect', { x: 172, y: 126, width: 36, height: 30, rx: 10, fill: '#2b333a' });
  svg(g, 'circle', { cx: 190, cy: 96, r: 46, fill: '#2b333a' });
  if (side === 'pro') svg(g, 'path', { d: 'M142 92 C140 52 168 40 192 40 C222 40 242 58 238 92 C228 70 206 62 190 64 C172 66 152 72 142 92 Z', fill: '#1b2126' });
  else svg(g, 'path', { d: 'M140 112 C132 58 162 40 190 40 C220 40 250 58 240 112 L232 116 C232 84 216 68 190 68 C164 68 148 84 148 116 Z', fill: '#1b2126' });
  // 玻璃上一道斜反光
  svg(s, 'path', { d: 'M230 0 L290 0 L150 236 L90 236 Z', fill: 'rgba(255,255,255,0.10)' });
  return s;
}

/** 评委：小一号的剪影 */
function judgeFig(parent: Element, i: number) {
  const s = svg(parent, 'svg', { viewBox: '0 0 80 78', class: 'ex-jfig' });
  svg(s, 'rect', { x: 0, y: 0, width: 80, height: 78, fill: '#d9dfe3' });
  const g = svg(s, 'g', { fill: '#2b333a' });
  svg(g, 'path', { d: 'M14 78 C14 58 26 50 40 50 C54 50 66 58 66 78 Z' });
  svg(g, 'circle', { cx: 40, cy: 32, r: 14 });
  if (i % 3 === 1) svg(g, 'path', { d: 'M25 34 C24 18 34 14 40 14 C48 14 57 19 55 34 L52 35 C52 25 47 21 40 21 C33 21 28 25 28 35 Z', fill: '#1b2126' });
  return s;
}

/* ------------------------------------------------------------------ 搭舞台 */

interface SideUI {
  root: HTMLElement;
  win: HTMLElement;
  fig: SVGGElement;
  dim: HTMLElement;
  bubble: HTMLElement;
  dots: HTMLElement[];
  no: HTMLElement;
  skip: HTMLElement;
  skipT: HTMLElement;
  lSpk: HTMLElement;
  lDown: HTMLElement;
  lRev: HTMLElement;
  glass: HTMLElement;
  digits: HTMLElement;
  clockBox: HTMLElement;
  /** 名牌上的「正方 / 反方」（立场互换时对调） */
  name: HTMLElement;
  cn: HTMLElement;
  /** 立场互换的戳、发言锁定的锁牌 */
  swapT: HTMLElement;
  lockP: HTMLElement;
  lockT: HTMLElement;
  lockN: HTMLElement;
}

export interface StageUI {
  root: HTMLElement;
  head: HTMLElement;
  headN: HTMLElement;
  headT: HTMLElement;
  arena: HTMLElement;
  title: HTMLElement;
  titleBig: HTMLElement;
  titleSub: HTMLElement;
  vs: HTMLElement;
  vsTxt: HTMLElement;
  vsStrike: HTMLElement;
  vsTogether: HTMLElement;
  sides: Record<'pro' | 'con', SideUI>;
  mid: HTMLElement;
  topic: HTMLElement;
  topicTxt: HTMLElement;
  reel: HTMLElement;
  reelStrip: HTMLElement;
  reelFirst: HTMLElement;
  reelLast: HTMLElement;
  levels: HTMLElement[];
  levelRow: HTMLElement;
  bar: HTMLElement;
  cells: HTMLElement[];
  thLine: HTMLElement;
  thLabel: HTMLElement;
  barLabel: HTMLElement;
  judges: HTMLElement;
  jframes: HTMLElement[];
  jlamps: HTMLElement[][];
  over: SVGSVGElement;
  arrows: { line: SVGLineElement; halo: SVGLineElement; dot: SVGCircleElement }[];
  pipe: { g: SVGGElement; flow: SVGPathElement; head: SVGPathElement };
  callouts: HTMLElement[];
  rings: HTMLElement[];
  dots: HTMLElement[];
  board: HTMLElement;
  boardLines: HTMLElement[];
  chip: HTMLElement;
  count: HTMLElement;
  countN: HTMLElement;
  countArc: SVGCircleElement;
  summary: HTMLElement;
  sumRows: { row: HTMLElement; n: HTMLElement; t: HTMLElement }[];
  fx: {
    root: HTMLElement;
    flash: HTMLElement;
    vig: HTMLElement;
    rings: HTMLElement[];
    band: HTMLElement;
    sweep: HTMLElement;
    rails: HTMLElement[];
    txt: HTMLElement;
    big: HTMLElement;
    sub: HTMLElement;
    sparks: HTMLElement[];
  };
  sub: HTMLElement;
  subTxt: HTMLElement;
  evp: HTMLElement;
  evpT: HTMLElement;
  cat: HTMLElement;
  catChips: HTMLElement[];
  opt: HTMLElement;
  optRows: { row: HTMLElement; sw: HTMLElement | null }[];
  search: HTMLElement;
  seQ: HTMLElement;
  seCaret: HTMLElement;
  seRes: HTMLElement;
  phone: HTMLElement;
  phoneFrame: HTMLIFrameElement;
  phoneHl: HTMLElement;
  ev: {
    root: HTMLElement;
    band: HTMLElement;
    stripes: HTMLElement[];
    alarm: HTMLElement;
    card: HTMLElement;
    catBig: HTMLElement;
    catEn: HTMLElement;
    name: HTMLElement;
    en: HTMLElement;
    line: HTMLElement;
    tag: HTMLElement;
    hold: HTMLElement;
  };
}

const REEL_N = 9;
const REEL_H = 96;

export function build(stage: HTMLElement): StageUI {
  stage.replaceChildren();
  div(stage, 'ex-bg');

  /* ---- 顶上的章节标题 ---- */
  const head = div(stage, 'ex-head');
  const headN = div(head, 'ex-head-n');
  const headT = div(head, 'ex-head-t');

  /* ---- 会被镜头放大的那一层 ---- */
  const arena = div(stage, 'ex-arena');

  const side = (sd: 'pro' | 'con'): SideUI => {
    const root = div(arena, `pn ex-side ex-${sd}`);
    fasteners(root);
    const win = div(root, 'ex-win');
    const s = crew(win, sd);
    const fig = s.querySelector('.ex-fig') as SVGGElement;
    const dim = div(win, 'ex-win-dim');
    const skip = div(win, 'ex-skip');
    const skipT = div(skip, 'ex-skip-t', '跳题');
    const swapT = div(win, 'ex-swapst', '⇄ 立场互换');
    const bubble = div(root, 'ex-bubble');
    const dots = [div(bubble, 'ex-bd'), div(bubble, 'ex-bd'), div(bubble, 'ex-bd')];
    const no = div(bubble, 'ex-no');
    const nm = div(root, 'stk ex-name');
    const b = document.createElement('b');
    b.textContent = sd === 'pro' ? 'A' : 'B';
    nm.append(b);
    const cn = document.createElement('span');
    cn.className = 'cn';
    cn.textContent = sd === 'pro' ? '正方' : '反方';
    nm.append(cn);
    const lockP = div(root, 'ex-lockp');
    div(lockP, 'ex-lockp-i');
    const lockT = div(lockP, 'ex-lockp-t');
    const lockN = div(lockP, 'ex-lockp-n');
    const lamps = div(root, 'ex-lamps');
    const lSpk = lamp(lamps, '发言中');
    const lDown = lamp(lamps, '倒地');
    const lRev = lamp(lamps, '复活');
    const clockBox = div(root, 'ex-clock');
    const glass = div(clockBox, 'ex-glass');
    div(glass, 'ex-ghost', '88:88');
    const digits = div(glass, 'ex-dg', '12:00');
    return { root, win, fig, dim, bubble, dots, no, skip, skipT, lSpk, lDown, lRev, glass, digits, clockBox, name: nm, cn, swapT, lockP, lockT, lockN };
  };
  const sides = { pro: side('pro'), con: side('con') };

  /* ---- 中间：辩题屏 + 关卡灯 ---- */
  const mid = div(arena, 'pn ex-mid');
  fasteners(mid);
  const topic = div(mid, 'ex-topic');
  const topicTxt = div(topic, 'ex-topic-t');
  const reel = div(topic, 'ex-reel');
  const reelStrip = div(reel, 'ex-reel-s');
  const reelFirst = div(reelStrip, 'ex-reel-c ex-topic-t');
  for (let i = 1; i <= REEL_N; i++) {
    const c = div(reelStrip, 'ex-reel-c');
    const bars = div(c, 'ex-reel-bars');
    const n = 3 + Math.floor(rnd(i * 11 + 3) * 4);
    for (let k = 0; k < n; k++) css(div(bars, 'ex-reel-b'), 'width', `${Math.round(60 + rnd(i * 37 + k * 7) * 130)}px`);
  }
  const reelLast = div(reelStrip, 'ex-reel-c ex-topic-t');
  [...reelStrip.children].forEach((c, i) => css(c as HTMLElement, 'top', `${i * REEL_H}px`));
  const levelRow = div(mid, 'ex-levels');
  const levels = Array.from({ length: NLEVEL }, (_, i) => lamp(levelRow, String(i + 1), 'ex-level'));

  /* ---- 票数条 ---- */
  const bar = div(arena, 'pn ex-bar');
  fasteners(bar);
  const barLabel = div(bar, 'ex-bar-l');
  const cells = Array.from({ length: NCELL }, (_, i) => {
    const c = div(bar, 'ex-cell');
    css(c, 'left', `${BAR.x - 250 + i * BAR.pitch}px`);
    return c;
  });
  const thLine = div(bar, 'ex-th');
  const thLabel = div(bar, 'ex-th-l');
  const scale = (i: number, t: string) => css(div(bar, 'ex-scale', t), 'left', `${cellX(i) - 250}px`);
  scale(0, '1');
  scale(NCELL - 1, String(NCELL));

  /* ---- 评委 ---- */
  const judges = div(arena, 'pn ex-judges');
  fasteners(judges);
  div(judges, 'ex-jlabel', '评委');
  const jframes: HTMLElement[] = [];
  const jlamps: HTMLElement[][] = [];
  for (let i = 0; i < NJUDGE; i++) {
    const fr = div(judges, 'ex-jframe');
    css(fr, 'left', `${judgeX(i) - 250 - 40}px`);
    judgeFig(fr, i);
    const n = div(fr, 'ex-jn', String(i + 1).padStart(2, '0'));
    n.setAttribute('aria-hidden', 'true');
    jframes.push(fr);
    jlamps.push(
      Array.from({ length: 3 }, (_, k) => {
        const l = div(judges, 'ex-jl');
        css(l, 'left', `${lampX(i, k) - 250 - 12}px`);
        div(l, 'ex-jl-f');
        return l;
      }),
    );
  }

  /* ---- 中间的讲解：VS、算式、读秒 ---- */
  const vs = div(arena, 'ex-vs');
  const vsTxt = div(vs, 'ex-vs-t', 'VS');
  const vsStrike = div(vs, 'ex-vs-x');
  const vsTogether = div(vs, 'ex-vs-ok', '一起闯关');

  const board = div(arena, 'ex-board');
  const boardLines = Array.from({ length: POOL.board }, () => div(board, 'ex-bl'));

  const count = div(arena, 'ex-count');
  const cs = svg(count, 'svg', { viewBox: '0 0 240 240', class: 'ex-count-ring' });
  svg(cs, 'circle', { cx: 120, cy: 120, r: 108, fill: 'none', stroke: 'rgba(255,255,255,0.12)', 'stroke-width': 10 });
  const countArc = svg(cs, 'circle', { cx: 120, cy: 120, r: 108, fill: 'none', stroke: '#ff4a3d', 'stroke-width': 10, 'stroke-linecap': 'round', transform: 'rotate(-90 120 120)', 'stroke-dasharray': String(2 * Math.PI * 108) });
  const countN = div(count, 'ex-count-n', '5');
  div(count, 'ex-count-l', '读秒');

  /* ---- 箭头、光导（一层 SVG），标注、圈、光点 ---- */
  const over = svg(arena, 'svg', { viewBox: `0 0 ${W} ${H}`, class: 'ex-over' });
  const pg = svg(over, 'g', { class: 'ex-pipe' });
  svg(pg, 'path', { d: 'M486 521 H1434', fill: 'none', stroke: '#d2d7db', 'stroke-width': 14, 'stroke-linecap': 'round' });
  svg(pg, 'path', { d: 'M486 521 H1434', fill: 'none', stroke: '#bcc3c8', 'stroke-width': 8, 'stroke-linecap': 'round' });
  const flow = svg(pg, 'path', { d: 'M486 521 H1434', fill: 'none', stroke: '#ffa634', 'stroke-width': 6, 'stroke-linecap': 'round', 'stroke-dasharray': '22 26' });
  const headP = svg(pg, 'path', { d: '', fill: '#ffa634' });
  const arrows = Array.from({ length: POOL.callouts }, () => {
    const g = svg(over, 'g');
    const halo = svg(g, 'line', { stroke: '#fff', 'stroke-width': 9, 'stroke-linecap': 'round' });
    const line = svg(g, 'line', { stroke: '#15191c', 'stroke-width': 4, 'stroke-linecap': 'round' });
    const dot = svg(g, 'circle', { r: 9, fill: '#15191c', stroke: '#fff', 'stroke-width': 4 });
    return { line, halo, dot };
  });
  const rings = Array.from({ length: POOL.rings }, () => div(arena, 'ex-ring'));
  const callouts = Array.from({ length: POOL.callouts }, () => div(arena, 'ex-call'));
  const dots = Array.from({ length: POOL.dots }, () => div(arena, 'ex-dot'));
  const chip = div(arena, 'stk stk-y ex-chip');

  /* ---- 突发事件生效中的小牌（辩题屏下面）、主持人后台的事件卡清单（盖在票数条和评委上） ---- */
  const evp = div(arena, 'ex-evp');
  const evpT = div(evp, 'ex-evp-t');
  const cat = div(arena, 'pn ex-cat');
  fasteners(cat);
  const catH = div(cat, 'ex-cat-h');
  div(catH, 'ex-cat-ht', '主持人后台 · 突发事件');
  div(catH, 'ex-cat-hs', '建房时选好用哪几张卡');
  const catChips: HTMLElement[] = [];
  const cols = div(cat, 'ex-cat-cols');
  for (const c of ['crisis', 'chance', 'challenge'] as EventCat[]) {
    const col = div(cols, `ex-cat-col k-${c}`);
    const h = div(col, 'ex-cat-ch');
    div(h, 'ex-cat-chn', CAT_NAME[c]);
    div(h, 'ex-cat-che', CAT_EN[c]);
    EVENT_CARDS.forEach((card, k) => {
      if (CARD_INFO[card].cat !== c) return;
      const chipEl = div(col, 'ex-cat-c');
      div(chipEl, 'ex-cat-sw');
      div(chipEl, 'ex-cat-n', CARD_INFO[card].name);
      div(chipEl, 'ex-cat-e', CARD_INFO[card].en);
      catChips[k] = chipEl;
    });
  }

  /* ---- 片头、小结 ---- */
  const title = div(stage, 'ex-title');
  const titleBig = div(title, 'ex-title-big');
  const titleSub = div(title, 'ex-title-sub');
  const summary = div(stage, 'ex-sum');
  const sumRows = Array.from({ length: 3 }, () => {
    const row = div(summary, 'pn ex-sum-r');
    fasteners(row);
    const n = div(row, 'ex-sum-n');
    const t = div(row, 'ex-sum-t');
    return { row, n, t };
  });

  /* ---- 第 12 章：主办方的可选项 ---- */
  const opt = div(stage, 'pn ex-opt');
  fasteners(opt);
  const optH = div(opt, 'ex-opt-h');
  div(optH, 'ex-opt-ht', '主办方可选项');
  div(optH, 'ex-opt-hs', 'OPTIONS');
  const optRows = OPTION_ROWS.map((r) => {
    const row = div(opt, 'ex-opt-r');
    const l = div(row, 'ex-opt-l');
    div(l, 'ex-opt-n', r.label);
    if (r.sub) div(l, 'ex-opt-s', r.sub);
    let sw: HTMLElement | null = null;
    if (r.toggle) {
      sw = div(row, 'ex-opt-sw');
      div(sw, 'ex-opt-knob');
    } else div(row, 'ex-opt-v', r.value);
    return { row, sw };
  });

  /* ---- 第 11 章：搜索框和一条结果 ---- */
  const search = div(stage, 'ex-search');
  const bar0 = div(search, 'pn ex-se-bar');
  const ic = svg(bar0, 'svg', { viewBox: '0 0 40 40', class: 'ex-se-ic' });
  svg(ic, 'circle', { cx: 17, cy: 17, r: 11, fill: 'none', stroke: 'currentColor', 'stroke-width': 4 });
  svg(ic, 'path', { d: 'M25 25 L35 35', stroke: 'currentColor', 'stroke-width': 4.5, 'stroke-linecap': 'round' });
  const seQ = div(bar0, 'ex-se-q');
  const seCaret = div(bar0, 'ex-se-caret');
  div(bar0, 'ex-se-go', '搜索');
  const seRes = div(search, 'pn ex-se-res');
  fasteners(seRes);
  const thumb = div(seRes, 'ex-se-thumb');
  div(thumb, 'ex-se-play');
  const seTxt = div(seRes, 'ex-se-txt');
  div(seTxt, 'ex-se-title', SEARCH.title);
  div(seTxt, 'ex-se-meta', SEARCH.meta);

  /* ---- 右边：评委的手机（里面是真的评委端，main.ts 喂状态） ---- */
  const phone = div(stage, 'ex-phone');
  css(phone, 'left', `${PHONE.x}px`);
  css(phone, 'top', `${PHONE.y}px`);
  const tagEl = div(phone, 'stk ex-phone-tag');
  const tagB = document.createElement('b');
  tagB.textContent = String(PHONE_SEAT).padStart(2, '0');
  const tagS = document.createElement('span');
  tagS.className = 'cn';
  tagS.textContent = '号评委的手机';
  tagEl.append(tagB, tagS);
  const body = div(phone, 'ex-phone-b');
  css(body, 'padding', `${PHONE.pad}px`);
  const scr = div(body, 'ex-phone-s');
  css(scr, 'width', `${(PHONE.w * PHONE.k).toFixed(1)}px`);
  css(scr, 'height', `${(PHONE.h * PHONE.k).toFixed(1)}px`);
  const phoneFrame = document.createElement('iframe');
  phoneFrame.className = 'ex-phone-f';
  phoneFrame.title = `${PHONE_SEAT} 号评委手机上的评委端（演示）`;
  phoneFrame.tabIndex = -1;
  phoneFrame.setAttribute('aria-hidden', 'true');
  phoneFrame.src = `./judge.html?embed&seat=${PHONE_SEAT}`;
  css(phoneFrame, 'width', `${PHONE.w}px`);
  css(phoneFrame, 'height', `${PHONE.h}px`);
  css(phoneFrame, 'transform', `scale(${PHONE.k})`);
  scr.appendChild(phoneFrame);
  const phoneHl = div(scr, 'ex-phone-hl');

  /* ---- 突发事件：警报、事件卡（照着大屏的样子：左边分类色块，右边卡名） ---- */
  const evRoot = div(stage, 'exev');
  const evBand = div(evRoot, 'exev-band');
  const stripes = [div(evBand, 'exev-st l'), div(evBand, 'exev-st r')];
  const alarm = div(evBand, 'exev-alarm');
  div(alarm, 'exev-alarm-b', '突发事件');
  div(alarm, 'exev-alarm-s', 'EVENT ALERT');
  const evCard = div(evBand, 'exev-card');
  const catB = div(evCard, 'exev-cat');
  const catBig = div(catB, 'exev-cat-b');
  const catEn = div(catB, 'exev-cat-e');
  div(catB, 'exev-cat-k', 'EVENT CARD');
  const evBody = div(evCard, 'exev-body');
  const nameRow = div(evBody, 'exev-nr');
  const evName = div(nameRow, 'exev-name');
  const evEn = div(nameRow, 'exev-en');
  const evLine = div(evBody, 'exev-line');
  const foot = div(evBody, 'exev-foot');
  const evTag = div(foot, 'exev-tag');
  const evHold = div(foot, 'exev-hold');

  /* ---- 横幅（和大屏一样的过线 / 过关 / 完美 / 成功 / 失败） ---- */
  const fxRoot = div(stage, 'exfx');
  const flash = div(fxRoot, 'exfx-flash');
  const vig = div(fxRoot, 'exfx-vig');
  const fxRings = [div(fxRoot, 'exfx-ring'), div(fxRoot, 'exfx-ring'), div(fxRoot, 'exfx-ring')];
  const band = div(fxRoot, 'exfx-band');
  const rails = [div(band, 'exfx-rail l'), div(band, 'exfx-rail r')];
  const sweep = div(band, 'exfx-sweep');
  const txt = div(band, 'exfx-txt');
  const big = div(txt, 'exfx-big');
  const sub = div(txt, 'exfx-sub');
  const sp = div(fxRoot, 'exfx-sparks');
  const sparks = Array.from({ length: POOL.sparks }, (_, i) => {
    const s = div(sp, 'exfx-sp');
    s.dataset.c = String(i % 4);
    return s;
  });

  /* ---- 字幕 ---- */
  const subBox = div(stage, 'ex-sub');
  const subTxt = div(subBox, 'ex-sub-t');

  return {
    root: stage,
    head,
    headN,
    headT,
    arena,
    title,
    titleBig,
    titleSub,
    vs,
    vsTxt,
    vsStrike,
    vsTogether,
    sides,
    mid,
    topic,
    topicTxt,
    reel,
    reelStrip,
    reelFirst,
    reelLast,
    levels,
    levelRow,
    bar,
    cells,
    thLine,
    thLabel,
    barLabel,
    judges,
    jframes,
    jlamps,
    over,
    arrows,
    pipe: { g: pg, flow, head: headP },
    callouts,
    rings,
    dots,
    board,
    boardLines,
    chip,
    count,
    countN,
    countArc,
    summary,
    sumRows,
    fx: { root: fxRoot, flash, vig, rings: fxRings, band, sweep, rails, txt, big, sub, sparks },
    sub: subBox,
    subTxt,
    evp,
    evpT,
    cat,
    catChips,
    opt,
    optRows,
    search,
    seQ,
    seCaret,
    seRes,
    phone,
    phoneFrame,
    phoneHl,
    ev: { root: evRoot, band: evBand, stripes, alarm, card: evCard, catBig, catEn, name: evName, en: evEn, line: evLine, tag: evTag, hold: evHold },
  };
}

/* ------------------------------------------------------------------ 每帧 */

const TONE_CLS: Record<Tone, string> = { ink: 't-ink', white: 't-white', blue: 't-blue', amber: 't-amber', heal: 't-heal', green: 't-green', red: 't-red', orange: 't-orange' };

export function apply(U: StageUI, f: Frame, say: string, t: number, th: number) {
  /* ---- 镜头：只有辩手和辩题的几章，把画面放大、挪到中间 ---- */
  css(U.arena, 'transform', `translate(${f.cam.x.toFixed(1)}px, ${f.cam.y.toFixed(1)}px) scale(${f.cam.s.toFixed(4)})`);

  /* ---- 标题 ---- */
  op(U.head, f.head.o);
  text(U.headN, f.head.n);
  text(U.headT, f.head.text);

  op(U.title, f.title.o);
  vis(U.title, f.title.o);
  text(U.titleBig, f.title.big);
  text(U.titleSub, f.title.sub);
  css(U.title, 'transform', `scale(${f.title.s.toFixed(4)})`);

  /* ---- VS ---- */
  op(U.vs, f.vs.o);
  vis(U.vs, f.vs.o);
  op(U.vsTxt, 1 - 0.65 * clamp(f.vs.together));
  css(U.vsStrike, 'transform', `rotate(-12deg) scaleX(${clamp(f.vs.strike).toFixed(3)})`);
  op(U.vsTogether, clamp(f.vs.together));
  css(U.vsTogether, 'transform', `translateX(-50%) scale(${(0.6 + 0.4 * Math.max(0, f.vs.together)).toFixed(3)})`);

  /* ---- 双方 ---- */
  for (const sd of ['pro', 'con'] as const) sideApply(U.sides[sd], f[sd], sd, t);

  /* ---- 辩题屏 + 关卡灯 ---- */
  op(U.mid, f.mid.o);
  vis(U.mid, f.mid.o);
  const rolling = f.mid.roll >= 0 && f.mid.roll < 1;
  text(U.topicTxt, f.mid.topic);
  op(U.topicTxt, rolling ? 0 : 1);
  op(U.reel, rolling ? 1 : 0);
  if (rolling) {
    text(U.reelFirst, f.mid.prev);
    text(U.reelLast, f.mid.topic);
    const k = f.mid.roll;
    const e = 1 - Math.pow(1 - k, 3.4) + 0.035 * Math.sin(Math.PI * k) * k * k;
    css(U.reelStrip, 'transform', `translateY(${(-e * (REEL_N + 1) * REEL_H).toFixed(1)}px)`);
  }
  op(U.levelRow, f.mid.levelsO);
  U.levels.forEach((l, i) => {
    op(l, clamp(f.mid.reveal - i));
    const state = i < f.mid.lit ? 'lamp ex-level on on-orange' : i === f.mid.cur ? 'lamp ex-level on on-white' : 'lamp ex-level';
    klass(l, state);
  });

  /* ---- 票数条 ---- */
  barApply(U, f, th);

  /* ---- 评委 ---- */
  op(U.judges, f.judges.o);
  vis(U.judges, f.judges.o);
  U.jframes.forEach((fr, j) => {
    const r = clamp(f.judges.reveal - j);
    op(fr, r);
    css(fr, 'transform', `translateY(${((1 - ease.outCubic(r)) * 24).toFixed(1)}px)`);
    css(fr, '--hit', f.judges.hit[j].toFixed(3));
    U.jlamps[j].forEach((l, k) => {
      op(l, r);
      const v = f.judges.lamps[j]?.[k] ?? 0;
      klass(l, v >= 0.999 ? 'ex-jl on' : v > 0.001 ? 'ex-jl chg' : 'ex-jl');
      css(l.firstElementChild as HTMLElement, 'transform', `scaleY(${v >= 0.999 ? 1 : v.toFixed(3)})`);
    });
  });

  /* ---- 讲解：算式 ---- */
  const lines = f.board.lines;
  op(U.board, lines.length ? 1 : 0);
  U.boardLines.forEach((el, i) => {
    const L = lines[i];
    if (!L) {
      op(el, 0);
      css(el, 'display', 'none');
      return;
    }
    css(el, 'display', 'block');
    text(el, L.text);
    op(el, L.o);
    css(el, 'font-size', `${L.size}px`);
    css(el, 'transform', `translateY(${L.dy.toFixed(1)}px)`);
    klass(el, `ex-bl ${L.tone === 'ink' ? '' : 'plate ' + TONE_CLS[L.tone]}`);
  });

  /* ---- 读秒 ---- */
  op(U.count, f.count.o);
  vis(U.count, f.count.o);
  if (f.count.o > 0) {
    text(U.countN, f.count.n > 0 ? String(f.count.n) : '0');
    css(U.countN, 'transform', `scale(${(1 + 0.12 * f.count.k).toFixed(3)})`);
    const C = 2 * Math.PI * 108;
    attr(U.countArc, 'stroke-dashoffset', (C * (1 - clamp(f.count.n / 5))).toFixed(1));
  }

  /* ---- 光导：剩余时间回复 ---- */
  op(U.pipe.g, f.pipe.o);
  if (f.pipe.o > 0) {
    const dir = f.pipe.from === 'pro' ? 1 : -1;
    attr(U.pipe.flow, 'stroke-dashoffset', (-dir * ((f.pipe.t * 140) % 48)).toFixed(1));
    attr(U.pipe.head, 'd', dir > 0 ? 'M1408 503 L1446 521 L1408 539 Z' : 'M512 503 L474 521 L512 539 Z');
  }

  /* ---- 标注和箭头 ---- */
  U.callouts.forEach((el, i) => {
    const c = f.callouts[i];
    const a = U.arrows[i];
    if (!c) {
      op(el, 0);
      vis(el, 0);
      op(a.line.parentNode as SVGGElement, 0);
      return;
    }
    vis(el, c.o);
    op(el, c.o);
    text(el, c.text);
    klass(el, `ex-call ${TONE_CLS[c.tone]}`);
    css(el, 'transform', `translate(${c.x}px, ${(c.y + (1 - c.o) * 14).toFixed(1)}px) translate(-50%, -50%) scale(${(0.92 + 0.08 * c.o).toFixed(3)})`);
    const g = a.line.parentNode as SVGGElement;
    if (c.tx === null || c.ty === null) {
      op(g, 0);
      return;
    }
    op(g, c.o);
    // 箭头从字框中心画到目标，字框盖住开头一段；只画出 o 那么长（像是伸出去）
    const tx = c.x + (c.tx - c.x) * ease.outCubic(c.o);
    const ty = c.y + (c.ty - c.y) * ease.outCubic(c.o);
    for (const ln of [a.line, a.halo]) {
      attr(ln, 'x1', String(c.x));
      attr(ln, 'y1', String(c.y));
      attr(ln, 'x2', tx.toFixed(1));
      attr(ln, 'y2', ty.toFixed(1));
    }
    attr(a.dot, 'cx', tx.toFixed(1));
    attr(a.dot, 'cy', ty.toFixed(1));
  });

  U.rings.forEach((el, i) => {
    const r = f.rings[i];
    if (!r) {
      op(el, 0);
      vis(el, 0);
      return;
    }
    vis(el, r.o);
    op(el, r.o);
    klass(el, `ex-ring ${TONE_CLS[r.tone]}`);
    const pulse = 1 + 0.025 * Math.sin(t * 5.2);
    css(el, 'left', `${r.x}px`);
    css(el, 'top', `${r.y}px`);
    css(el, 'width', `${r.w}px`);
    css(el, 'height', `${r.h}px`);
    css(el, 'transform', `scale(${(pulse * (1.06 - 0.06 * r.o)).toFixed(4)})`);
  });

  U.dots.forEach((el, i) => {
    const d = f.dots[i];
    if (!d) {
      op(el, 0);
      return;
    }
    op(el, d.o);
    klass(el, `ex-dot ${d.tone === 'amber' ? 't-amber' : 't-blue'}`);
    css(el, 'transform', `translate(${d.x.toFixed(1)}px, ${d.y.toFixed(1)}px)`);
  });

  op(U.chip, f.chip.o);
  text(U.chip, f.chip.text);

  /* ---- 小结 ---- */
  op(U.summary, f.summary.length ? 1 : 0);
  U.sumRows.forEach((r, i) => {
    const s = f.summary[i];
    op(r.row, s ? s.o : 0);
    if (!s) return;
    text(r.n, s.n);
    text(r.t, s.text);
    css(r.row, 'transform', `translateX(${((1 - s.o) * -60).toFixed(1)}px)`);
  });

  /* ---- 突发事件：生效中的小牌、主持人后台的清单 ---- */
  op(U.evp, f.evPlate.o);
  vis(U.evp, f.evPlate.o);
  text(U.evpT, f.evPlate.text);
  op(U.cat, f.catalog.o);
  vis(U.cat, f.catalog.o);
  U.catChips.forEach((c, k) => {
    const v = f.catalog.on[k] ?? 0;
    klass(c, v > 0.5 ? 'ex-cat-c on' : 'ex-cat-c');
  });

  /* ---- 可选项、搜索框 ---- */
  op(U.opt, f.options.o);
  vis(U.opt, f.options.o);
  U.optRows.forEach((r, k) => {
    const R = f.options.rows[k];
    op(r.row, R ? R.o : 0);
    css(r.row, 'transform', `translateY(${((1 - (R?.o ?? 0)) * 14).toFixed(1)}px)`);
    if (r.sw) klass(r.sw, (R?.on ?? 0) > 0.5 ? 'ex-opt-sw on' : 'ex-opt-sw');
  });
  op(U.search, f.search.o);
  vis(U.search, f.search.o);
  if (f.search.o > 0) {
    const q = SEARCH.query;
    text(U.seQ, q.slice(0, Math.round(q.length * clamp(f.search.typed))));
    op(U.seCaret, f.search.typed < 1 || Math.floor(t * 1.8) % 2 === 0 ? 1 : 0);
    op(U.seRes, f.search.result);
    css(U.seRes, 'transform', `translateY(${((1 - f.search.result) * 20).toFixed(1)}px)`);
  }

  /* ---- 评委的手机 ---- */
  op(U.phone, f.phone.o);
  vis(U.phone, f.phone.o);
  css(U.phone, 'transform', `translateX(${(f.phone.slide * 440).toFixed(1)}px)`);
  const hl = f.phone.hl;
  op(U.phoneHl, hl ? hl.o : 0);
  if (hl) {
    css(U.phoneHl, 'top', `${(hl.y * PHONE.k).toFixed(1)}px`);
    css(U.phoneHl, 'height', `${(hl.h * PHONE.k).toFixed(1)}px`);
  }

  /* ---- 突发事件：警报、事件卡 ---- */
  evApply(U, f, t);

  /* ---- 横幅 ---- */
  fxApply(U, f);

  /* ---- 字幕：每一步开头淡入 ---- */
  fitSub(U, say);
  const so = ease.outCubic(t / 0.35);
  op(U.subTxt, so);
  css(U.subTxt, 'transform', `translateY(${((1 - so) * 16).toFixed(1)}px)`);
}

/** 换字幕时量一次：两行放不下就小一号，再放不下再小一号（字框高 140，三行一定放不下） */
const subFitted = new WeakMap<HTMLElement, string>();
function fitSub(U: StageUI, say: string) {
  if (subFitted.get(U.sub) === say) return;
  text(U.subTxt, say);
  for (const c of ['ex-sub', 'ex-sub long', 'ex-sub xlong']) {
    klass(U.sub, c);
    const h = U.subTxt.offsetHeight;
    if (!h) return; // 还没排版（页面藏着），下一帧再量
    if (h <= U.sub.clientHeight - 8) break;
  }
  subFitted.set(U.sub, say);
}

function sideApply(S: SideUI, F: SideF, sd: 'pro' | 'con', t: number) {
  op(S.root, F.o);
  vis(S.root, F.o);
  const dx = (sd === 'pro' ? -1 : 1) * 620 * F.slide;
  css(S.root, 'transform', `translateX(${dx.toFixed(1)}px)`);
  // 发言中：窗口和计时屏外面一圈白框
  css(S.root, '--spk', F.speak.toFixed(3));
  klass(S.lSpk, F.speak > 0.5 ? 'lamp on on-white' : 'lamp');
  klass(S.lDown, F.tone === 'down' || F.down > 0.5 ? 'lamp on on-red' : 'lamp');
  klass(S.lRev, F.revive > 0.05 ? 'lamp on on-green' : 'lamp');
  // 说话气泡：三个点一上一下
  const bo = Math.max(F.speak, F.noSpeak);
  op(S.bubble, bo);
  css(S.bubble, 'transform', `scale(${(0.7 + 0.3 * ease.outBack(bo)).toFixed(3)})`);
  S.dots.forEach((d, i) => css(d, 'transform', `translateY(${(F.speak * -8 * Math.max(0, Math.sin((t * 2.2 - i * 0.22) * Math.PI * 2))).toFixed(1)}px)`));
  op(S.no, F.noSpeak);
  css(S.no, 'transform', `scale(${(0.6 + 0.4 * ease.outBack(F.noSpeak)).toFixed(3)})`);
  // 倒地：人像往下一沉、歪一点，窗口压暗
  const dn = clamp(F.down);
  css(S.fig, 'transform', `translate(${sd === 'pro' ? -8 * dn : 8 * dn}px, ${(30 * dn).toFixed(1)}px) rotate(${((sd === 'pro' ? -9 : 9) * dn).toFixed(2)}deg)`);
  op(S.dim, 0.55 * dn);
  // 跳题牌
  op(S.skip, F.skip ? 1 : 0);
  klass(S.skip, `ex-skip ${F.skip === 'used' ? 'used' : ''}`);
  text(S.skipT, F.skip === 'used' ? '跳题 已用' : `跳题 ×1`);
  // 立场互换：名牌上的立场对调，窗口上盖一个戳
  const sw = clamp(F.swapped);
  const own = sd === 'pro' ? '正方' : '反方';
  const oth = sd === 'pro' ? '反方' : '正方';
  text(S.cn, sw > 0.5 ? oth : own);
  klass(S.name, sw > 0.5 ? 'stk ex-name sw' : 'stk ex-name');
  op(S.swapT, sw);
  css(S.swapT, 'transform', `rotate(-8deg) scale(${(1.5 - 0.5 * ease.outBack(sw)).toFixed(3)})`);
  // 发言锁定：窗口底下挂一块锁牌
  const lk = F.lock;
  op(S.lockP, lk ? lk.o : 0);
  vis(S.lockP, lk ? lk.o : 0);
  if (lk) {
    klass(S.lockP, lk.open ? 'ex-lockp open' : 'ex-lockp');
    text(S.lockT, lk.text);
    text(S.lockN, `${lk.got}/${lk.need} 票`);
  }
  // 计时屏（没有计时屏时面板短一截）
  const show = F.clock !== null;
  css(S.root, 'height', `${(316 + 140 * (show ? clamp(F.clockO) : 0)).toFixed(1)}px`);
  op(S.clockBox, show ? F.clockO : 0);
  if (show) {
    text(S.digits, clock(F.clock as number));
    klass(S.glass, `ex-glass tone-${F.tone}`);
    css(S.digits, 'transform', `scale(${(1 + 0.07 * F.pulse).toFixed(3)})`);
  }
}

/** 剩余时间显示：一律向上取整到秒（和大屏一样） */
function clock(sec: number): string {
  const s = Math.ceil(Math.round(Math.max(0, sec) * 1e6) / 1e6 - 1e-9);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function barApply(U: StageUI, f: Frame, th: number) {
  const B = f.bar;
  op(U.bar, B.o);
  vis(U.bar, B.o);
  text(U.barLabel, B.mode === 'fuse' ? '引信' : '票数');
  css(U.bar, '--flash', B.flash.toFixed(3));
  const whole = Math.floor(B.burned + 1e-9);
  const frac = B.burned - whole;
  const last = B.mode === 'fuse' && B.total - B.burned <= 1 + 1e-6 && B.total - B.burned > 1e-6;
  for (let i = 0; i < NCELL; i++) {
    const c = U.cells[i];
    let k = 'ex-cell';
    let o = 1;
    if (B.mode === 'vote') {
      if (i < B.lit) {
        k += ' v';
        if (B.fade > 0) o = 1 - B.fade;
      } else k += i < th ? '' : ' x';
    } else if (i < B.total) {
      const converted = i >= B.lit || B.wave * Math.max(1, B.lit) > i + 0.0001;
      if (!converted) k += ' v';
      else if (i < whole) k += ' o';
      else if (i === whole && frac > 0.002) k += ' b';
      else k += ' f';
      if (last && i >= whole && converted) k += ' r';
      if (converted && B.wave < 1 && Math.abs(B.wave * B.lit - (i + 0.5)) < 1) k += ' w';
    }
    if (i === B.fresh && B.freshO > 0) k += ' fresh';
    klass(c, k);
    op(c, o);
    if (k.includes(' b')) css(c, '--p', frac.toFixed(3));
    if (i === B.fresh) css(c, '--fresh', B.freshO.toFixed(3));
  }
  const x = BAR.x - 250 + th * BAR.pitch - 3;
  css(U.thLine, 'left', `${x - 2}px`);
  css(U.thLabel, 'left', `${x}px`);
  text(U.thLabel, `过线 ${th}`);
  css(U.thLine, '--th', B.th.toFixed(3));
  css(U.thLabel, '--th', B.th.toFixed(3));
  op(U.thLine, B.mode === 'vote' || B.wave < 1 ? 1 : 0.35);
}

/* ------------------------------------------------------------------ 横幅（照着大屏 fx.ts 的节奏：张开 → 停 → 收起） */

const FX: Record<BannerKind, { rings: number; sparks: number; flash: number }> = {
  cross: { rings: 1, sparks: 0, flash: 0.16 },
  clear: { rings: 1, sparks: 0, flash: 0.3 },
  perfect: { rings: 2, sparks: POOL.sparks, flash: 0.42 },
  won: { rings: 3, sparks: POOL.sparks, flash: 0.5 },
  lost: { rings: 1, sparks: 0, flash: 0 },
};

function fxApply(U: StageUI, f: Frame) {
  const X = U.fx;
  const b = f.banner;
  if (!b) {
    op(X.root, 0);
    vis(X.root, 0);
    return;
  }
  vis(X.root, 1);
  op(X.root, 1);
  klass(X.root, `exfx k-${b.kind}`);
  text(X.big, b.big);
  text(X.sub, b.sub);
  const spec = FX[b.kind];
  const t = b.t;
  const OPEN = 0.18;
  const CLOSE = 0.3;
  let sy = 0;
  let bo = 0;
  if (t >= 0 && t < OPEN) {
    sy = 0.03 + 0.97 * ease.outBack(t / OPEN, 1.6);
    bo = 1;
  } else if (t >= OPEN && t < OPEN + b.hold) {
    sy = 1;
    bo = 1;
  } else if (t >= OPEN + b.hold && t < OPEN + b.hold + CLOSE) {
    const k = (t - OPEN - b.hold) / CLOSE;
    sy = 1 - ease.outCubic(k) * 0.97;
    bo = 1 - k;
  }
  css(X.band, 'transform', `scaleY(${sy.toFixed(3)})`);
  op(X.band, bo);
  const tk = clamp((t - OPEN * 0.6) / 0.32);
  css(X.txt, 'transform', `scaleX(${(1.18 - 0.18 * ease.outCubic(tk)).toFixed(3)})`);
  op(X.txt, tk);
  const sk = (t - 0.12) / 0.7;
  if (sk >= 0 && sk < 1) {
    css(X.sweep, 'transform', `translateX(${(-500 + ease.outCubic(sk) * 2900).toFixed(0)}px) skewX(-18deg)`);
    op(X.sweep, sk < 0.85 ? 1 : (1 - sk) / 0.15);
  } else op(X.sweep, 0);
  const rail = ((t * 90) % 36).toFixed(1);
  css(X.rails[0], 'transform', `translateX(${rail}px)`);
  css(X.rails[1], 'transform', `translateX(${-rail}px) scaleX(-1)`);
  op(X.flash, spec.flash > 0 && t >= 0 && t < 0.4 ? spec.flash * (1 - ease.outCubic(t / 0.4)) : 0);
  X.rings.forEach((r, i) => {
    const k = (t - i * 0.16) / 0.95;
    if (i < spec.rings && k >= 0 && k < 1) {
      css(r, 'transform', `translate(-50%, -50%) scale(${(0.056 + 2.24 * ease.outCubic(k)).toFixed(3)})`);
      op(r, 0.85 * Math.pow(1 - k, 1.6));
    } else op(r, 0);
  });
  X.sparks.forEach((s, i) => {
    const t0 = 0.05 + (i % 6) * 0.025;
    const life = 0.9 + rnd(i * 13 + 5) * 0.7;
    const k = (t - t0) / life;
    if (i >= spec.sparks || k < 0 || k >= 1) {
      op(s, 0);
      return;
    }
    const x0 = (rnd(i * 7 + 1) - 0.5) * 1100;
    const ang = (rnd(i * 31 + 3) - 0.5) * Math.PI * 0.9 + (i % 2 ? -Math.PI / 2 : Math.PI / 2);
    const dist = 160 + rnd(i * 17 + 9) * 420;
    const e = ease.outCubic(k);
    const x = 960 + x0 + Math.cos(ang) * dist * e * 0.7;
    const y = 495 + Math.sin(ang) * dist * e;
    css(s, 'transform', `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${(rnd(i * 3 + 2) * 360 + k * 220).toFixed(0)}deg) scale(${(1.2 - 0.7 * k).toFixed(2)})`);
    op(s, k < 0.12 ? k / 0.12 : Math.pow(1 - k, 1.3));
  });
  let vg = 0;
  if (b.kind === 'lost' && t >= 0 && t < 2) {
    const p = (x: number, c: number, w: number) => Math.exp(-((x - c) * (x - c)) / (2 * w * w));
    vg = 0.85 * p(t, 0.15, 0.12) + 0.6 * p(t, 0.75, 0.16);
  }
  op(X.vig, vg);
}

/* ------------------------------------------------------------------ 突发事件（照着大屏 screen/events.ts：警报 2 秒，事件卡 6 秒，全场停表） */

function evApply(U: StageUI, f: Frame, t: number) {
  const X = U.ev;
  const e = f.ev;
  if (!e) {
    op(X.root, 0);
    vis(X.root, 0);
    return;
  }
  vis(X.root, 1);
  op(X.root, 1);
  const alarm = e.stage === 'alarm';
  klass(X.root, `exev ${alarm ? 'is-alarm' : 'is-card'}`);
  // 横条：警报时张开，揭晓时整条换成卡；收起时压扁
  const open = alarm ? ease.outBack(clamp(e.t / 0.22), 1.6) : 1;
  const sy = (0.04 + 0.96 * open) * (1 - 0.96 * ease.outCubic(e.close));
  css(X.band, 'transform', `scaleY(${sy.toFixed(3)})`);
  op(X.band, 1 - e.close);
  const run = ((t * 120) % 56).toFixed(1);
  css(X.stripes[0], 'transform', `translateX(${run}px)`);
  css(X.stripes[1], 'transform', `translateX(${-run}px)`);
  // 警报：字一闪一闪
  op(X.alarm, alarm ? (Math.floor(e.t * 3.2) % 2 === 0 ? 1 : 0.25) : 0);
  // 事件卡：从中间弹出来
  const ck = alarm ? 0 : ease.outBack(clamp(e.t / 0.32), 1.4);
  op(X.card, alarm ? 0 : clamp(e.t / 0.12));
  css(X.card, 'transform', `translate(-50%, -50%) scale(${(0.86 + 0.14 * ck).toFixed(3)})`);
  text(X.catBig, e.cat);
  text(X.catEn, e.catEn);
  text(X.name, e.name);
  text(X.en, e.en);
  text(X.line, e.line);
  text(X.tag, e.tag);
  text(X.hold, e.hold > 0.05 ? `全场停表 · ${Math.ceil(e.hold - 1e-6)} 秒后继续` : '继续');
}

export { SIDE_X, JUDGE };
