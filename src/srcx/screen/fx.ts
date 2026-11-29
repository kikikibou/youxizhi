/**
 * 大时刻的动效（站主 2026-11-29：「过关等等有情绪的地方，动效要更能吸引注意力」）。
 *
 * 过线、过关、完美过关、通关、失败，各有一套，强弱递进：
 * - 横幅：一条深色玻璃带从一根亮线「啪」地张开，横贯操作台中部（辩题那一排），大字 + 英文小字，一道光扫过，停一会儿再收起；
 * - 冲击环：从横幅中心扩散出去的光环（完美过关两道、通关三道）；
 * - 闪光：整块操作台白光一闪（像相机闪光灯）；
 * - 火花：完美过关、通关时，从横幅里迸出一把光点；
 * - 失败：四周一圈红光脉动两下（告警）。
 *
 * 和别的动效一样，由「事件时刻 + 现在」算出画面，不靠定时器；定格截图、重连都对。
 * 只动 transform 和 opacity，每个会动的元素单独一层（will-change），不触发整块操作台重画（集显实测过，见方案第 8 节）。
 * 整层一直在、平时透明：合成层在页面加载时就画好，大时刻来的那一下不用现画（不然集显会卡）。
 * 横幅只在辩题那一排（不挡双方时间和票数条）；过线时只停 0.9 秒。
 */

import type { State } from '../engine/index.ts';
import type { Idx } from './idx.ts';
import { ARR } from './layout.ts';
import { clamp, cls, ease, op, rnd, sty } from './util.ts';

type Kind = 'cross' | 'clear' | 'perfect' | 'won' | 'lost';

interface Spec {
  big: string;
  sub: string;
  /** 横幅张开后停多久（秒） */
  hold: number;
  rings: number;
  sparks: number;
  flash: number;
}

const SPARKS = 44;
const CX = 960;
const CY = 535;

export interface FxUI {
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
  kind: string;
  text: string;
}

function el(parent: HTMLElement, cls0: string): HTMLElement {
  const e = document.createElement('div');
  e.className = cls0;
  parent.appendChild(e);
  return e;
}

export function buildFx(stage: HTMLElement): FxUI {
  const root = el(stage, 'fxr');
  const flash = el(root, 'fx-flash');
  const vig = el(root, 'fx-vig');
  const rings = [el(root, 'fx-ring'), el(root, 'fx-ring'), el(root, 'fx-ring')];
  const band = el(root, 'fx-band');
  const rails = [el(band, 'fx-rail l'), el(band, 'fx-rail r')];
  const sweep = el(band, 'fx-sweep');
  const txt = el(band, 'fx-txt');
  const big = el(txt, 'fx-big');
  const sub = el(txt, 'fx-sub');
  const sp = el(root, 'fx-sparks');
  const sparks = Array.from({ length: SPARKS }, (_, i) => {
    const s = el(sp, 'fx-sp');
    s.dataset.c = String(i % 5);
    return s;
  });
  return { root, flash, vig, rings, band, sweep, rails, txt, big, sub, sparks, kind: '', text: '' };
}

/** 最近发生的那个大时刻：哪一种、从什么时候开始、文字 */
function current(now: number, v: State, idx: Idx): { kind: Kind; at: number; spec: Spec } | null {
  const P = v.params;
  const fin = (x: number) => Number.isFinite(x);
  const list: { kind: Kind; at: number; spec: Spec }[] = [];
  if (fin(idx.crossedAt)) list.push({ kind: 'cross', at: idx.crossedAt + ARR, spec: { big: '过线', sub: '奖励时间 · BONUS TIME', hold: 0.9, rings: 1, sparks: 0, flash: 0.16 } });
  if (fin(idx.clearedAt)) {
    const n = Math.max(1, v.clearedCount);
    if (idx.perfect) list.push({ kind: 'perfect', at: idx.clearedAt + 700, spec: { big: '完美过关', sub: `第 ${n} 关 · PERFECT CLEAR`, hold: 2.4, rings: 2, sparks: SPARKS, flash: 0.42 } });
    else list.push({ kind: 'clear', at: idx.clearedAt + 60, spec: { big: `第 ${n} 关 · 过关`, sub: idx.forced ? '主控强制过关 · STAGE CLEAR' : 'STAGE CLEAR', hold: 1.8, rings: 1, sparks: 0, flash: 0.3 } });
  }
  if (fin(idx.wonAt))
    list.push({ kind: 'won', at: idx.wonAt + 100, spec: { big: '挑战成功', sub: `全部 ${P.targetLevels} 关 · MISSION COMPLETE`, hold: 3.6, rings: 3, sparks: SPARKS, flash: 0.5 } });
  if (fin(idx.lostAt))
    list.push({ kind: 'lost', at: idx.lostAt, spec: { big: '挑战失败', sub: `已过关 ${v.clearedCount} / ${P.targetLevels} · MISSION FAILED`, hold: 3, rings: 1, sparks: 0, flash: 0 } });
  let best: (typeof list)[number] | null = null;
  for (const e of list) {
    const t = (now - e.at) / 1000;
    if (t < -0.05 || t > e.spec.hold + 1.6) continue;
    if (!best || e.at > best.at) best = e;
  }
  return best;
}

export function renderFx(U: FxUI, f: { now: number; v: State; idx: Idx; lite: boolean }) {
  const cur = current(f.now, f.v, f.idx);
  cls(U.root, 'fx-on', !!cur);
  if (!cur) return;
  const { kind, spec } = cur;
  const t = (f.now - cur.at) / 1000;
  if (U.kind !== kind) {
    U.root.className = `fxr fx-on k-${kind}${f.lite ? ' lite' : ''}`;
    U.kind = kind;
  }
  const text = spec.big + '\n' + spec.sub;
  if (U.text !== text) {
    U.big.textContent = spec.big;
    U.sub.textContent = spec.sub;
    U.text = text;
  }

  /* ---- 横幅：0–0.18 秒从一根亮线张开；停 hold 秒；0.28 秒收起 ---- */
  const OPEN = 0.18;
  const CLOSE = 0.28;
  let sy = 0;
  let bo = 0;
  if (t >= 0 && t < OPEN) {
    sy = 0.03 + 0.97 * ease.outBack(t / OPEN, 1.6);
    bo = 1;
  } else if (t >= OPEN && t < OPEN + spec.hold) {
    sy = 1;
    bo = 1;
  } else if (t >= OPEN + spec.hold && t < OPEN + spec.hold + CLOSE) {
    const k = (t - OPEN - spec.hold) / CLOSE;
    sy = 1 - ease.outCubic(k) * 0.97;
    bo = 1 - k;
  }
  sty(U.band, 'transform', `scaleY(${sy.toFixed(3)})`);
  op(U.band, bo);

  // 字：张开以后从略宽收拢到正好，淡入
  const tk = clamp((t - OPEN * 0.6) / 0.32);
  sty(U.txt, 'transform', `scaleX(${(1.18 - 0.18 * ease.outCubic(tk)).toFixed(3)})`);
  op(U.txt, tk);

  // 一道光扫过（张开以后一次；通关、失败停留时间长，中途再扫一次）
  const sweepAt = (t0: number) => {
    const k = (t - t0) / 0.7;
    return k >= 0 && k < 1 ? k : null;
  };
  const k1 = f.lite ? null : (sweepAt(0.12) ?? (spec.hold > 3 ? sweepAt(1.9) : null));
  if (k1 !== null) {
    sty(U.sweep, 'transform', `translateX(${(-500 + ease.outCubic(k1) * 2900).toFixed(0)}px) skewX(-18deg)`);
    op(U.sweep, k1 < 0.85 ? 1 : (1 - k1) / 0.15);
  } else op(U.sweep, 0);

  // 两头的箭头导轨往中间走（一直走，表示「这件事正在发生」）
  const rail = ((t * 90) % 36).toFixed(1);
  sty(U.rails[0], 'transform', `translateX(${rail}px)`);
  sty(U.rails[1], 'transform', `translateX(${-rail}px) scaleX(-1)`);

  /* ---- 闪光 ---- */
  op(U.flash, spec.flash > 0 && t >= 0 && t < 0.4 ? spec.flash * (1 - ease.outCubic(t / 0.4)) : 0);

  /* ---- 冲击环 ---- */
  U.rings.forEach((r, i) => {
    const t0 = i * 0.16;
    const k = (t - t0) / 0.95;
    if (i < (f.lite ? Math.min(1, spec.rings) : spec.rings) && k >= 0 && k < 1) {
      const s = 0.056 + 2.24 * ease.outCubic(k);
      sty(r, 'transform', `translate(-50%, -50%) scale(${s.toFixed(3)})`);
      op(r, 0.85 * Math.pow(1 - k, 1.6));
    } else op(r, 0);
  });

  /* ---- 火花：从横幅里迸出来，往外飞、慢下来、熄掉 ---- */
  const nSp = f.lite ? 0 : spec.sparks;
  U.sparks.forEach((s, i) => {
    const t0 = 0.05 + (i % 6) * 0.025;
    const life = 0.9 + rnd(i * 13 + 5) * 0.7;
    const k = (t - t0) / life;
    if (i >= nSp || k < 0 || k >= 1) {
      op(s, 0);
      return;
    }
    const x0 = (rnd(i * 7 + 1) - 0.5) * 1100;
    const ang = (rnd(i * 31 + 3) - 0.5) * Math.PI * 0.9 + (i % 2 ? -Math.PI / 2 : Math.PI / 2);
    const dist = 160 + rnd(i * 17 + 9) * 420;
    const e = ease.outCubic(k);
    const x = CX + x0 + Math.cos(ang) * dist * e * 0.7;
    const y = CY + Math.sin(ang) * dist * e;
    const rot = (rnd(i * 3 + 2) * 360 + k * 220).toFixed(0);
    sty(s, 'transform', `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${rot}deg) scale(${(1.2 - 0.7 * k).toFixed(2)})`);
    op(s, k < 0.12 ? k / 0.12 : Math.pow(1 - k, 1.3));
  });

  /* ---- 失败：四周红光脉动两下 ---- */
  let vg = 0;
  if (kind === 'lost' && !f.lite && t >= 0 && t < 2) {
    const p = (x: number, c: number, w: number) => Math.exp(-((x - c) * (x - c)) / (2 * w * w));
    vg = 0.85 * p(t, 0.15, 0.12) + 0.6 * p(t, 0.75, 0.16);
  }
  op(U.vig, vg);
}
