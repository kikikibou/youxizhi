/**
 * 大屏的小工具：建 DOM / SVG、只在值变了时才写属性（op / sty / att，照样张的写法）、缓动和随机数。
 * 每帧只写变了的属性，所以静止的灯不产生任何 DOM 写入。
 */

export const NS = 'http://www.w3.org/2000/svg';
/** 运行时文字（辩题、人名、立场字）：系统字体栈 */
export const SYS = '"SRCX CN","Noto Sans SC Variable","PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans CJK SC",sans-serif';
/** 面板中文刻字 */
export const CN = '"SRCX CN",' + SYS;
/** 英文刻字 */
export const LAT = '"B612","Segoe UI",Arial,sans-serif';
/** 数字 */
export const MONO = '"Martian Mono",ui-monospace,"Cascadia Mono",Consolas,Menlo,monospace';

type Cached = { __c?: Record<string, string | number> };
const cache = (e: Element) => ((e as unknown as Cached).__c ??= {});

export function el<K extends keyof HTMLElementTagNameMap = 'div'>(
  p: Element | null,
  cls?: string,
  css?: string,
  tag?: K,
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag ?? 'div') as HTMLElementTagNameMap[K];
  if (cls) e.className = cls;
  if (css) e.style.cssText = css;
  if (p) p.appendChild(e);
  return e;
}

export function sv<K extends keyof SVGElementTagNameMap>(p: Element | null, tag: K, at?: Record<string, string | number>): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, tag);
  if (at) for (const k in at) e.setAttribute(k, String(at[k]));
  if (p) p.appendChild(e);
  return e;
}

/** 不透明度（分成 256 级，变了才写）。屏幕本身就是 8 位，再细肉眼看不出，只会让慢慢变化的灯逐帧重画 */
export function op(e: Element, v: number) {
  v = Math.round(v * 256) / 256;
  const c = cache(e);
  if (c.o !== v) {
    c.o = v;
    (e as HTMLElement).style.opacity = String(v);
  }
}

/** 样式属性（用 CSS 属性名，比如 'clip-path'） */
export function sty(e: Element, k: string, v: string) {
  const c = cache(e);
  const key = 's' + k;
  if (c[key] !== v) {
    c[key] = v;
    (e as HTMLElement).style.setProperty(k, v);
  }
}

export function att(e: Element, k: string, v: string) {
  const c = cache(e);
  const key = 'a' + k;
  if (c[key] !== v) {
    c[key] = v;
    e.setAttribute(k, v);
  }
}

export function txt(e: Element, v: string) {
  const c = cache(e);
  if (c.t !== v) {
    c.t = v;
    e.textContent = v;
  }
}

export function cls(e: Element, name: string, on: boolean) {
  const c = cache(e);
  const key = 'c' + name;
  const v = on ? 1 : 0;
  if (c[key] !== v) {
    c[key] = v;
    e.classList.toggle(name, on);
  }
}

export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

export const ease = {
  outCubic: (x: number) => 1 - Math.pow(1 - x, 3),
  outQuint: (x: number) => 1 - Math.pow(1 - x, 5),
  outExpo: (x: number) => (x >= 1 ? 1 : 1 - Math.pow(2, -10 * x)),
  inCubic: (x: number) => x * x * x,
  inOutSine: (x: number) => -(Math.cos(Math.PI * x) - 1) / 2,
  outBack: (x: number, s = 1.70158) => 1 + (s + 1) * Math.pow(x - 1, 3) + s * Math.pow(x - 1, 2),
};

/** mulberry32：给定种子出一个 [0,1) 的数（紧固件的随机角度、火头闪烁用） */
export function rnd(seed: number): number {
  let s = (seed + 0x6d2b79f5) | 0;
  let x = Math.imul(s ^ (s >>> 15), 1 | s);
  x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
  s = x;
  return ((s ^ (s >>> 14)) >>> 0) / 4294967296;
}

export function rng(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let x = Math.imul(s ^ (s >>> 15), 1 | s);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

export function rrect(x0: number, y0: number, x1: number, y1: number, r: number) {
  return `M${x0 + r},${y0} H${x1 - r} A${r},${r} 0 0 1 ${x1},${y0 + r} V${y1 - r} A${r},${r} 0 0 1 ${x1 - r},${y1} H${x0 + r} A${r},${r} 0 0 1 ${x0},${y1 - r} V${y0 + r} A${r},${r} 0 0 1 ${x0 + r},${y0} Z`;
}

/** 数字位数变了换字号：data-f1 / data-f2 里是建台时按实测算好的「字号|top」 */
export function digitSize(e: HTMLElement, twoOrMore: boolean) {
  const v = (twoOrMore ? e.dataset.f2 : e.dataset.f1) ?? '';
  const [fs, top] = v.split('|');
  if (fs) sty(e, 'font-size', fs);
  if (top) sty(e, 'top', top);
}
