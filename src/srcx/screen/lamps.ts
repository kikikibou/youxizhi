/**
 * 灯的语言（照样张 13）：LED 先微亮，冲到过亮，停一下，再落回；熄灭有很短的余辉。
 * 键帽（白键帽本身被染色 / 中间一块烟色透镜窗 / 两段式）、橙色翻盖保护罩、按下与弹起。
 *
 * 所有「年龄」都是秒。灯的亮度是 [亮度, 暖光] 两个数：亮度 > 1 时键帽泛白（过亮）。
 */

import { clamp, ease, el, lerp, op, sty, cls } from './util.ts';

export type Lv = [number, number];
export const OFF: Lv = [0, 0];

/** 点亮：a = 点亮后过了多少秒 */
export function ignite(a: number, peak = 1.12, hold = 0, fast = false): number {
  const w = fast ? 0.012 : 0.03;
  const r = fast ? 0.035 : 0.08;
  if (a < 0) return 0;
  if (a < w) return 0.06 + (a / w) * 0.2;
  if (a < r) {
    const k = (a - w) / (r - w);
    return 0.26 + (peak - 0.26) * k * k * (3 - 2 * k);
  }
  if (a < r + hold) return peak;
  return peak + (1 - peak) * ease.outCubic(clamp((a - r - hold) / 0.14));
}

export function igWarm(a: number, fast = false): number {
  const w = fast ? 0.012 : 0.03;
  const e = fast ? 0.045 : 0.1;
  if (a < 0) return 0;
  if (a < w) return (0.85 * a) / w;
  if (a < e) return 0.85 * (1 - (a - w) / (e - w));
  return 0;
}

/** 余辉：[亮度衰减, 起始, 余辉起始, 余辉时长] */
export type Aft = [number, number, number, number];
export const AFT: Aft = [0.028, 0.8, 0.8, 0.16];
/** 烧完那格：琥珀慢慢褪掉 */
export const AFT_BURN: Aft = [0.07, 0.9, 0.72, 0.62];
/** 灯测试结束：全台一起褪 */
export const AFT_TEST: Aft = [0.05, 0.85, 0.75, 0.45];
/** 慢慢褪（过场、结束） */
export const AFT_SLOW: Aft = [0.12, 0.9, 0.8, 0.5];

export function aftArr(a: number, A: Aft = AFT): Lv {
  if (!(a >= 0)) return [0, 0];
  if (a > A[3] + 0.5) return [0, 0];
  return [A[1] * Math.exp(-a / A[0]), a < A[3] ? A[2] * Math.pow(1 - a / A[3], 1.6) : 0];
}

export const mx2 = (a: Lv, b: Lv): Lv => [Math.max(a[0], b[0]), Math.max(a[1], b[1])];

/** 开或关、从什么时候开始 → 亮度。since 是毫秒时刻（-Infinity = 很久以前） */
export function lamp(on: boolean, since: number, now: number, peak = 1.12, hold = 0, fast = false, aft: Aft = AFT): Lv {
  const a = (now - since) / 1000;
  if (on) return [ignite(a, peak, hold, fast), igWarm(a, fast)];
  return aftArr(a, aft);
}

/** 闪：从 start 开始，每 P 秒亮 D 秒；end 之后熄（null = 一直闪） */
export function flash(start: number, end: number | null, now: number, P = 0.5, D = 0.3): Lv {
  if (!(now >= start)) return OFF;
  const a = (now - start) / 1000;
  if (end !== null && now >= end) {
    const dur = (end - start) / 1000;
    return dur % P < D ? aftArr((now - end) / 1000) : OFF;
  }
  const ph = a % P;
  const first = a < P;
  return ph < D ? [ignite(ph, first ? 1.4 : 1.15, first ? 0.05 : 0), igWarm(ph)] : aftArr(ph - D);
}

/**
 * 记住一个开关上一次变化的时刻。hint 是引起变化的事件的时刻（知道就给，画面可以从事件发生那一刻算起，定格截图也对）。
 * 第一次 set 时不知道它什么时候变的，就当很久以前（直接是稳定的样子）。
 */
export class Switch {
  on = false;
  at = -Infinity;
  private init = false;
  set(on: boolean, now: number, hint?: number): this {
    if (!this.init) {
      this.init = true;
      this.on = on;
      this.at = hint !== undefined && hint <= now ? hint : -Infinity;
      return this;
    }
    if (on !== this.on) {
      this.on = on;
      this.at = hint !== undefined && hint > this.at && hint <= now ? hint : now;
    }
    return this;
  }
  lv(now: number, peak = 1.12, hold = 0, fast = false, aft: Aft = AFT): Lv {
    return lamp(this.on, this.at, now, peak, hold, fast, aft);
  }
}

/* ------------------------------------------------------------------ 键帽 */

export interface SegDef {
  txt?: string;
  bar?: [number, number];
  font?: string;
  fonts?: string[];
  col: 'white' | 'amber' | 'green' | 'red' | 'orange' | 'blue';
  /** 烟色透镜窗（否则白键帽本身被染色） */
  lens?: boolean;
  ins?: [number, number];
  alt?: 'red';
  ls?: string;
  /** 两行字之间的空（像素，默认 .tx + .tx 的 5） */
  gap?: number;
}

export interface Seg {
  d: HTMLElement;
  on: HTMLElement;
  wm: HTMLElement;
  hot: HTMLElement;
  alt: HTMLElement | null;
  hal: HTMLElement;
  spl: HTMLElement | null;
  /** 不参加灯测试 */
  noTest?: boolean;
  legends: HTMLElement[];
}

export interface Lamp {
  lp: HTMLElement;
  cap: HTMLElement;
  s: Seg[];
}

function legend(box: HTMLElement, sg: SegDef, out: HTMLElement[]) {
  if (sg.bar) {
    el(box, 'bar', `width:${sg.bar[0]}px;height:${sg.bar[1]}px`, 'i');
    return;
  }
  (sg.txt ?? '').split('\n').forEach((line, k) => {
    const b = el(box, 'tx', '', 'b');
    b.textContent = line;
    b.style.font = sg.fonts ? sg.fonts[k] : (sg.font ?? '');
    // （font 简写会把行高一起重设成 normal，约 1.5 倍：两行字的灯会撑出窗口被切掉。行高回到 1，一行就是一个字高）
    b.style.lineHeight = '1';
    const ls = sg.ls ?? '.08em';
    b.style.letterSpacing = ls;
    // （字距也加在最后一个字后面，整行看起来偏左半个字距：左边补上同样一份，字才在正中）
    b.style.paddingLeft = ls;
    if (k && sg.gap !== undefined) b.style.marginTop = `${sg.gap}px`;
    out.push(b);
  });
}

export function mkLamp(p: Element, x: number, y: number, w: number, h: number, segs: SegDef[], extra?: string): Lamp {
  const lp = el(p, 'lp' + (extra ? ' ' + extra : ''), `left:${x}px;top:${y}px;width:${w}px;height:${h}px`);
  const n = segs.length;
  const ch = h - 6;
  const hals = segs.map((sg, k) =>
    el(lp, 'hal ' + sg.col, `left:1px;right:1px;top:${(1 + (k * ch) / n).toFixed(1)}px;height:${(ch / n + 4).toFixed(1)}px`),
  );
  const cap = el(lp, 'cap');
  const out: Lamp = { lp, cap, s: [] };
  segs.forEach((sg, k) => {
    const d = el(cap, 'sg' + (k ? ' dv' : ''), `top:${(k * 100) / n}%;height:${100 / n}%`);
    let host: HTMLElement = d;
    let spl: HTMLElement | null = null;
    if (sg.lens) {
      const [ix, iy] = sg.ins ?? [4, 4];
      const pos = `left:${ix}px;right:${ix}px;top:${iy}px;bottom:${iy}px`;
      spl = el(d, 'spl ' + sg.col, pos);
      host = el(d, 'win', pos);
    }
    const legends: HTMLElement[] = [];
    const lg = el(host, 'lg');
    legend(lg, sg, legends);
    const wm = el(host, 'wm ' + sg.col);
    const on = el(host, 'on ' + sg.col);
    legend(on, sg, legends);
    let alt: HTMLElement | null = null;
    if (sg.alt) {
      alt = el(host, 'alt ' + sg.alt);
      legend(alt, sg, legends);
    }
    const hot = el(host, 'hot');
    out.s.push({ d, on, wm, hot, alt, hal: hals[k], spl, legends });
  });
  return out;
}

/** 灯测试：render 每帧设一次，所有灯都和它取大。
 *  亮度分成 8 级：灯测试一变就是整块面板一百多盏灯一起重画，逐帧渐变在集显上会掉到十几帧；分级以后只重画几次，看起来仍是一亮一熄 */
let TEST: Lv = OFF;
const q8 = (x: number) => Math.round(x * 8) / 8;
export function setTest(lv: Lv) {
  TEST = lv[0] > 0 || lv[1] > 0 ? [q8(lv[0]), q8(lv[1])] : lv;
}
export function testLevel(): Lv {
  return TEST;
}

export function setSeg(sg: Seg, bw: Lv, mul = 1) {
  let b = bw[0] * mul;
  let w = bw[1];
  if (!sg.noTest && TEST[0] > 0) {
    b = Math.max(b, TEST[0]);
    w = Math.max(w, TEST[1]);
  }
  const c = clamp(b, 0, 1);
  op(sg.on, c);
  op(sg.hot, clamp((b - 1) * 2.4, 0, 0.82));
  op(sg.wm, clamp(w, 0, 1));
  op(sg.hal, c * 0.9);
  if (sg.spl) op(sg.spl, c);
}

/** 正在烧的那一格：从左往右被吃掉 */
export function clipSeg(sg: Seg, f: number) {
  const v = f > 0.001 ? `inset(0 0 0 ${(f * 100).toFixed(1)}%)` : 'none';
  sty(sg.on, 'clip-path', v);
  sty(sg.hot, 'clip-path', v);
  if (sg.alt) sty(sg.alt, 'clip-path', v);
}

/** 键帽下沉（px） */
export function press(lmp: Lamp, y: number) {
  sty(lmp.cap, 'transform', Math.abs(y) > 0.01 ? `translateY(${y.toFixed(2)}px)` : 'none');
}

/** 锁住式按下：pressed 从 since 起。按下 2.7 → 停在 2；松开时弹过头再回 0 */
export function pressLatch(pressed: boolean, since: number, now: number): number {
  const k = (now - since) / 1000;
  if (pressed) {
    if (!(k >= 0)) return 2;
    return k < 0.035 ? 2.7 * (k / 0.035) : 2.7 - 0.7 * ease.outCubic(clamp((k - 0.035) / 0.08));
  }
  if (!(k >= 0) || k >= 0.2) return 0;
  return k < 0.04 ? lerp(2, -0.6, k / 0.04) : lerp(-0.6, 0, ease.outCubic(clamp((k - 0.04) / 0.12)));
}

/** 续格：先被按下（光还在路上），光到了点亮后弹回。a = 从投票那一刻起多少秒 */
export function pressMom(a: number, arr: number): number {
  const h = arr + 0.07;
  if (a < 0 || a > h + 0.25) return 0;
  if (a < 0.035) return 2.8 * (a / 0.035);
  if (a < h) return 2.8;
  const k = (a - h) / 0.2;
  return k < 0.35 ? lerp(2.8, -0.5, k / 0.35) : lerp(-0.5, 0, ease.outCubic((k - 0.35) / 0.65));
}

/** 烧完那格：键帽弹起，再回落一下 */
export function popUp(a: number): number {
  if (a < 0 || a > 0.45) return 0;
  if (a < 0.03) return -2.6 * (a / 0.03);
  const b = a - 0.03;
  return -2.6 * Math.exp(-b / 0.08) * Math.cos(b * 30);
}

/* ------------------------------------------------------------------ 橙色翻盖保护罩 */

export interface Guard {
  g: HTMLElement;
  c: HTMLElement;
}

export function mkGuard(p: Element, x: number, y: number, w: number, h: number): Guard {
  const g = el(p, 'gd', `left:${x}px;top:${y}px;width:${w}px;height:${h}px`);
  el(g, 'gdf');
  const c = el(g, 'gdc');
  el(c, 'gdt');
  el(g, 'gdh');
  return { g, c };
}

/** k = 1 合上；k < 0 翻起（看到的是罩子内侧） */
export function setGuard(G: Guard, k: number) {
  sty(G.c, 'transform', `scaleY(${k.toFixed(3)})`);
  cls(G.c, 'back', k < 0);
}

/** 合上时先猛扣再弹一下（0.1 秒），掀开时过冲回弹。OPEN = 翻起后的位置 */
export function guardK(closed: boolean, since: number, now: number, OPEN = -0.34): number {
  const q = (now - since) / 1000;
  if (closed) {
    if (!(q >= 0)) return 1;
    if (q < 0.1) return lerp(OPEN, 1, ease.inCubic(q / 0.1));
    const j = q - 0.1;
    return j < 0.16 ? 1 - 0.06 * Math.sin((Math.PI * j) / 0.16) : 1;
  }
  if (!(q >= 0) || q >= 0.4) return OPEN;
  return lerp(1, OPEN, ease.outBack(clamp(q / 0.14), 2.2));
}
