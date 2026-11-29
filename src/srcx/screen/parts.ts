/** 面板上的零件：面板、紧固件、刻字、编号标签、光导、没有照片时的名牌。 */

import { CN, LAT, el, rng, sv } from './util.ts';

export function panel(p: Element, x: number, y: number, w: number, h: number, seed: number) {
  const e = el(p, 'pn', `left:${x}px;top:${y}px;width:${w}px;height:${h}px`);
  const r = rng(seed * 131 + 7);
  for (const [cx, cy] of [
    [13, 13],
    [w - 13, 13],
    [13, h - 13],
    [w - 13, h - 13],
  ]) {
    const d = el(e, 'dz', `left:${cx - 8}px;top:${cy - 8}px`);
    el(d, '', `transform:rotate(${Math.round(r() * 60)}deg)`, 'i');
  }
  return e;
}

export function screws(p: Element, w: number, h: number, ins: number, seed: number) {
  const r = rng(seed * 53 + 1);
  for (const [x, y] of [
    [ins, ins],
    [w - ins, ins],
    [ins, h - ins],
    [w - ins, h - ins],
  ]) {
    el(p, 'scr', `left:${x - 3.5}px;top:${y - 3.5}px;transform:rotate(${Math.round(r() * 180)}deg)`);
  }
}

export interface InkOpt {
  lat?: boolean;
  dim?: boolean;
  fs?: number;
  css?: string;
  align?: 'c' | 'r';
}

export function ink(p: Element, x: number, y: number, text: string, o: InkOpt = {}) {
  const e = el(p, 'ink' + (o.lat ? ' lat' : '') + (o.dim ? ' dim' : ''), `left:${x}px;top:${y}px;font-size:${o.fs ?? 16}px;` + (o.css ?? ''));
  e.textContent = text;
  if (o.align === 'c') e.style.transform = 'translateX(-50%)';
  if (o.align === 'r') e.style.transform = 'translateX(-100%)';
  return e;
}

/** 贴着的编号标签：黑底编号 + 白底（或黄底）字 */
export function sticker(p: Element, x: number, y: number, num: string, text: string, o: { y?: boolean; cn?: boolean; align?: 'r' | 'c' } = {}) {
  const e = el(p, 'stk' + (o.y ? ' y' : ''), `left:${x}px;top:${y}px`);
  el(e, '', '', 'b').textContent = num;
  const s = el(e, o.cn ? 'cn' : '', '', 'span');
  s.textContent = text;
  if (o.align === 'r') e.style.transform = 'translateX(-100%)';
  if (o.align === 'c') e.style.transform = 'translateX(-50%)';
  return e;
}

/* ------------------------------------------------------------------ 光导：嵌在白面板里的浅灰槽 + 烟色芯 */

export function rail(g: Element, d: string, w = 7) {
  sv(g, 'path', { d, stroke: '#D2D7DB', 'stroke-width': w });
  sv(g, 'path', { d, stroke: '#BCC3C8', 'stroke-width': w - 2.6 });
  sv(g, 'path', { d, stroke: '#737D84', 'stroke-width': 1.8 });
}

/** 光导穿过面板缝的接头 */
export function sleeve(g: Element, x: number, y: number, vert: boolean) {
  const w = vert ? 14 : 10;
  const h = vert ? 10 : 14;
  sv(g, 'rect', { x: x - w / 2, y: y - h / 2, width: w, height: h, rx: 2, fill: '#E7EAEC', stroke: '#A3ACB2', 'stroke-width': 1 });
  sv(g, 'path', { d: vert ? `M${x - 4},${y} H${x + 4}` : `M${x},${y - 4} V${y + 4}`, stroke: '#7F898F', 'stroke-width': 1 });
}

export function node(g: Element, x: number, y: number) {
  sv(g, 'circle', { cx: x, cy: y, r: 4.6, fill: '#EDF0F1', stroke: '#8C959B', 'stroke-width': 1.2 });
}

/** 印在光导旁边的流向箭头 */
export function chev(g: Element, x: number, y: number, dir: 'r' | 'l' | 'u' | 'd') {
  const P = {
    r: `M${x - 2.5},${y - 4} L${x + 1.5},${y} L${x - 2.5},${y + 4}`,
    l: `M${x + 2.5},${y - 4} L${x - 1.5},${y} L${x + 2.5},${y + 4}`,
    u: `M${x - 4},${y + 2.5} L${x},${y - 1.5} L${x + 4},${y + 2.5}`,
    d: `M${x - 4},${y - 2.5} L${x},${y + 1.5} L${x + 4},${y - 2.5}`,
  };
  sv(g, 'path', { d: P[dir], stroke: '#8E979D', 'stroke-width': 1.4, fill: 'none' });
}

/**
 * 没有照片时照片窗里放的名牌：烟色玻璃上一枚乘员徽记（一圈光导 + 大写编号），下面刻 CREW A / 座位号。
 * 看起来是「这个位置的标牌」，不是加载失败的图。
 */
export function nameplate(mark: string, sub: string, w: number, h: number, cls = ''): SVGSVGElement {
  const s = sv(null, 'svg', { viewBox: `0 0 ${w} ${h}`, width: w, height: h, class: cls, preserveAspectRatio: 'xMidYMid meet' });
  const id = 'np' + Math.random().toString(36).slice(2, 8);
  const r = Math.min(w, h) * 0.34;
  const cx = w / 2;
  const cy = h * 0.44;
  const fs = mark.length > 1 ? r * 0.82 : r * 1.12;
  s.innerHTML = `<defs><radialGradient id="${id}" cx="0.5" cy="0.4" r="0.75"><stop offset="0" stop-color="#2A3136"/><stop offset="0.6" stop-color="#1C2226"/><stop offset="1" stop-color="#14181B"/></radialGradient></defs>
<rect width="${w}" height="${h}" fill="url(#${id})"/>
<circle cx="${cx}" cy="${cy}" r="${r + 5}" fill="none" stroke="#2F363B" stroke-width="${Math.max(3, r * 0.09)}"/>
<circle cx="${cx}" cy="${cy}" r="${r + 5}" fill="none" stroke="#5C666D" stroke-width="1.2"/>
<circle cx="${cx}" cy="${cy}" r="${r - 4}" fill="none" stroke="#3A4247" stroke-width="1"/>
<text x="${cx}" y="${cy}" dy="0.36em" text-anchor="middle" font-family='${LAT.replace(/"/g, '')}' font-weight="700" font-size="${fs.toFixed(1)}" fill="#3A4247" stroke="#8C959B" stroke-width="1.1" letter-spacing="1">${mark}</text>
<text x="${cx}" y="${h - Math.max(10, h * 0.07)}" text-anchor="middle" font-family='${(sub.match(/[一-鿿]/) ? CN : LAT).replace(/"/g, '')}' font-weight="700" font-size="${Math.max(8, Math.round(h * 0.048))}" fill="#737D84" letter-spacing="${Math.max(1, h * 0.006).toFixed(1)}">${sub}</text>`;
  return s;
}
