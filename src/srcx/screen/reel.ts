/**
 * 抽题的滚动小动画（站主 2026-11-29）：辩题屏像老虎机的滚轮一样，从当前这块往上滚过一串「封着的题卡」，
 * 越滚越慢，停在新抽到的题上（带一点点回弹），再接回平常的辩题屏。
 *
 * 封着的题卡只画几条长短不一的横杠，不写字：大屏拿不到题库（服务器发给大屏的状态里去掉了题库），
 * 也不该让全场在滚动时瞥见还没抽到的题。
 * 由抽题的时刻 + 现在算出画面，定格、重连都对；滚轮单独一层，只动 transform。
 */

import { clamp, op, rnd, sty } from './util.ts';

/** 滚多久（毫秒） */
export const ROLL_MS = 1300;
/** 中间有几张封着的题卡 */
const N = 13;

export interface ReelUI {
  el: HTMLElement;
  strip: HTMLElement;
  first: { l1: HTMLElement; l2: HTMLElement };
  last: { l1: HTMLElement; l2: HTMLElement };
  h: number;
  at: number;
}

function el(parent: HTMLElement, cls: string, tag = 'div'): HTMLElement {
  const e = document.createElement(tag);
  e.className = cls;
  parent.appendChild(e);
  return e;
}

/** 在辩题屏的玻璃里（和辩题字同一个窗口）搭一条滚轮 */
export function buildReel(box: HTMLElement): ReelUI {
  const win = box.parentElement as HTMLElement;
  const h = box.clientHeight || 76;
  const reel = el(win, 'treel');
  const strip = el(reel, 'treel-s');
  const card = (i: number) => {
    const c = el(strip, 'treel-c');
    c.style.height = `${h}px`;
    c.style.top = `${i * h}px`;
    return c;
  };
  const textCard = (i: number) => {
    const c = card(i);
    const t = el(c, 'ttx');
    return { l1: el(t, 'l1', 'span'), l2: el(t, 'l2', 'span') };
  };
  const first = textCard(0);
  for (let i = 1; i <= N; i++) {
    const c = card(i);
    const bars = el(c, 'treel-bars');
    // 几条长短不一的横杠，像一行被封住的字
    const n = 3 + Math.floor(rnd(i * 11 + 3) * 4);
    for (let k = 0; k < n; k++) {
      const b = el(bars, 'treel-b');
      b.style.width = `${Math.round(46 + rnd(i * 37 + k * 7) * 120)}px`;
    }
  }
  const last = textCard(N + 1);
  return { el: reel, strip, first, last, h, at: NaN };
}

/**
 * 画一帧。rollAt = 新题出现的时刻（NaN = 不在滚）。滚的时候把平常的辩题字藏起来（返回 true），滚完交回去。
 * prev = 滚之前屏上的字，next = 新题（和平常的辩题屏同样的排法，字号从 l1 抄过来）
 */
export function renderReel(
  R: ReelUI,
  now: number,
  rollAt: number,
  prev: [string, string],
  next: [string, string],
  fit: HTMLElement,
): { hideBox: boolean; boxOp: number } {
  const a = now - rollAt;
  if (!Number.isFinite(rollAt) || a < 0 || a >= ROLL_MS + 160) {
    op(R.el, 0);
    return { hideBox: false, boxOp: 1 };
  }
  if (R.at !== rollAt) {
    R.at = rollAt;
    R.first.l1.textContent = prev[0];
    R.first.l2.textContent = prev[1];
    R.last.l1.textContent = next[0];
    R.last.l2.textContent = next[1];
  }
  // 字号和排法跟平常的辩题屏一致，停下来以后无缝接回去
  for (const t of [R.last.l1, R.first.l1]) {
    t.style.fontSize = fit.style.fontSize;
    t.style.whiteSpace = fit.style.whiteSpace;
  }
  const k = clamp(a / ROLL_MS);
  // 先快后慢，最后一点点越过再落回（像滚轮卡进格子）
  const e = k < 1 ? 1 - Math.pow(1 - k, 3.4) + 0.035 * Math.sin(Math.PI * k) * k * k : 1;
  sty(R.strip, 'transform', `translateY(${(-e * (N + 1) * R.h).toFixed(1)}px)`);
  if (a < ROLL_MS) {
    op(R.el, 1);
    return { hideBox: true, boxOp: 0 };
  }
  // 停住以后 0.16 秒交回平常的辩题屏
  const x = (a - ROLL_MS) / 160;
  op(R.el, 1 - x);
  return { hideBox: true, boxOp: x };
}
