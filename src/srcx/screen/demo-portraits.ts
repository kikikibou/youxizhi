/**
 * 演示用的占位照片：程序画的逆光剪影人像（照样张 13 的写法），只在 ?demo 里用，正式比赛用主控台上传的照片。
 */

import { rng } from './util.ts';

const PEOPLE: Record<string, [number, number, number, number]> = {
  // [种子, 发型, 背景, 衣服]
  pro: [3, 0, 0, 1],
  con: [7, 3, 1, 2],
  j0: [1, 1, 2, 3],
  j1: [5, 4, 3, 0],
  j2: [9, 2, 4, 5],
  j3: [2, 5, 5, 4],
  j4: [6, 3, 0, 6],
  j5: [4, 0, 1, 7],
  j6: [8, 2, 2, 2],
  j7: [0, 4, 3, 1],
  j8: [10, 1, 4, 3],
};

function portraitSVG(key: string): string {
  const [seed, style, bgI, clI] = PEOPLE[key] ?? [key.length * 7, 0, 0, 0];
  const r = rng(seed * 977 + 13);
  const f = (x: number) => x.toFixed(1);
  const bgs = [
    ['#e4e7e3', '#9fb0b4', '#f6efe2'],
    ['#efe2cf', '#b8987a', '#fff4e0'],
    ['#d3e0d6', '#7f9c8f', '#eef5ec'],
    ['#e6dbd3', '#a38f82', '#fbefe6'],
    ['#d8dde8', '#8590a8', '#f0f2f8'],
    ['#ebe5d6', '#ab9f86', '#fffaf0'],
  ];
  const sil = ['#1d2026', '#26211f', '#1f2421', '#2a2228', '#202027', '#24221d', '#2b2520', '#1c1f24'][clI % 8];
  const [b1, b2, glow] = bgs[bgI % 6];
  const hx = 150 + (r() - 0.5) * 16;
  const hy = 182 + (r() - 0.5) * 10;
  const rx = 58 + r() * 6;
  const ry = 72 + r() * 6;
  const L = hx - rx;
  const R = hx + rx;
  const Tp = hy - ry;
  const sh = hy + ry + 26 + r() * 10;
  const extra = [
    ``,
    `<ellipse cx="${f(hx + (r() - 0.5) * 14)}" cy="${f(Tp - 14)}" rx="26" ry="22"/>`,
    `<path d="M${f(L - 10)},${f(hy - 10)} C${f(L - 16)},${f(hy + 70)} ${f(L - 30)},${f(sh + 10)} ${f(L - 26)},${f(sh + 40)} L${f(R + 26)},${f(sh + 40)} C${f(R + 30)},${f(sh + 10)} ${f(R + 16)},${f(hy + 70)} ${f(R + 10)},${f(hy - 10)}Z"/>`,
    `<path d="M${f(L - 12)},${f(hy - 4)} C${f(L - 16)},${f(Tp - 20)} ${f(R + 16)},${f(Tp - 20)} ${f(R + 12)},${f(hy - 4)} L${f(R + 12)},${f(hy + 48)} L${f(L - 12)},${f(hy + 48)}Z"/>`,
    `<ellipse cx="${f(R + 10)}" cy="${f(hy - 22)}" rx="18" ry="30" transform="rotate(24 ${f(R + 10)} ${f(hy - 22)})"/>`,
    [0, 1, 2, 3, 4, 5, 6]
      .map((k) => {
        const a = Math.PI * (1.05 + k * 0.15);
        return `<circle cx="${f(hx + Math.cos(a) * (rx + 2))}" cy="${f(hy - 8 + Math.sin(a) * (ry + 2))}" r="${f(15 + r() * 5)}"/>`;
      })
      .join(''),
  ][style % 6];
  const body = `<path d="M-20,400 C-14,${f(sh + 46)} 30,${f(sh + 10)} 100,${f(sh)} L200,${f(sh)} C270,${f(sh + 10)} 314,${f(sh + 46)} 320,400Z"/>
<path d="M${f(hx - 23)},${f(hy + ry - 20)} L${f(hx - 32)},${f(sh + 8)} L${f(hx + 32)},${f(sh + 8)} L${f(hx + 23)},${f(hy + ry - 20)}Z"/>
<ellipse cx="${f(L + 3)}" cy="${f(hy + 6)}" rx="9" ry="14"/><ellipse cx="${f(R - 3)}" cy="${f(hy + 6)}" rx="9" ry="14"/>
<ellipse cx="${f(hx)}" cy="${f(hy)}" rx="${f(rx)}" ry="${f(ry)}"/>
<ellipse cx="${f(hx)}" cy="${f(hy - 10)}" rx="${f(rx + 5)}" ry="${f(ry - 2)}"/>${extra}`;
  const bok = [0, 1, 2, 3].map(() => `<circle cx="${f(r() * 300)}" cy="${f(r() * 260)}" r="${f(18 + r() * 40)}" fill="#fff" opacity="${f(0.18 + r() * 0.3)}"/>`).join('');
  const id = 'p' + key;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 400" width="300" height="400">
<defs>
<linearGradient id="${id}b" x1="0.1" y1="0" x2="0.5" y2="1"><stop offset="0" stop-color="${glow}"/><stop offset="0.45" stop-color="${b1}"/><stop offset="1" stop-color="${b2}"/></linearGradient>
<radialGradient id="${id}v" cx="0.5" cy="0.45" r="0.75"><stop offset="0.6" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.28"/></radialGradient>
<filter id="${id}k" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="9"/></filter>
<filter id="${id}r" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="2.6"/></filter>
<filter id="${id}f" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="0.9"/></filter>
<filter id="${id}n"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="${seed}"/><feColorMatrix values="0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0.6 0"/></filter>
</defs>
<rect width="300" height="400" fill="url(#${id}b)"/>
<g filter="url(#${id}k)">${bok}</g>
<g fill="${glow}" opacity="0.9" filter="url(#${id}r)" transform="translate(-4 -3)">${body}</g>
<g fill="${sil}" filter="url(#${id}f)">${body}</g>
<rect width="300" height="400" fill="url(#${id}v)"/>
<rect width="300" height="400" filter="url(#${id}n)" opacity="0.12"/>
</svg>`;
}

const cache: Record<string, string> = {};
export function portrait(key: string): string {
  return (cache[key] ??= 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(portraitSVG(key)));
}
