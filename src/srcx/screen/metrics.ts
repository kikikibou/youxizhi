/**
 * 数字字体的实测尺寸。正式字体（Martian Mono 子集）到之前先用本机的等宽字体（font-display: swap）；
 * 不同字体的数字高度和基线不一样，所以按实测算字号和位置，保证数字笔画高度 ≥ 180px、位置居中。
 * 字体到了以后 main.ts 调 resetMetrics() 重新量、重建画面。
 */

import { MONO } from './util.ts';

export interface DigitMetrics {
  /** 数字笔画高度 / 字号 */
  k: number;
  /** 行高 = 字号（line-height:1）时，盒子上沿到数字笔画上沿 / 字号 */
  top: number;
  /** 一位数字的步进宽度 / 字号 */
  adv: number;
}

let cached: DigitMetrics | null = null;

export function digitMetrics(): DigitMetrics {
  if (cached) return cached;
  const fallback: DigitMetrics = { k: 0.8, top: 0.1, adv: 0.66 };
  try {
    const c = document.createElement('canvas').getContext('2d');
    if (!c) return (cached = fallback);
    c.font = `500 200px ${MONO}`;
    const m = c.measureText('0');
    const m8 = c.measureText('8');
    const asc = Math.max(m.actualBoundingBoxAscent, m8.actualBoundingBoxAscent);
    const desc = Math.max(m.actualBoundingBoxDescent, m8.actualBoundingBoxDescent);
    const fa = m.fontBoundingBoxAscent;
    const fd = m.fontBoundingBoxDescent;
    if (!(asc > 0) || !(fa > 0)) return (cached = fallback);
    // line-height:1：内容区（fa + fd）在 200px 的行盒里居中，基线在 半行距 + fa
    const base = (200 - (fa + fd)) / 2 + fa;
    cached = { k: (asc + desc) / 200, top: (base - asc) / 200, adv: m.width / 200 };
  } catch {
    cached = fallback;
  }
  return cached;
}

/** 让数字笔画高 h、笔画中心在 cy（相对容器上沿），宽度不超过 maxAdv（一位的步进）。返回字号和盒子的 top */
export function fitDigits(h: number, cy: number, maxAdv = Infinity): { fs: number; top: number } {
  const m = digitMetrics();
  let fs = h / m.k;
  if (fs * m.adv > maxAdv) fs = maxAdv / m.adv;
  fs = Math.round(fs);
  const glyphH = fs * m.k;
  const top = cy - glyphH / 2 - m.top * fs;
  return { fs, top: Math.round(top) };
}

/** 重新测（字体加载完以后） */
export function resetMetrics() {
  cached = null;
}
