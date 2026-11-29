/**
 * 「双人成行」赛制介绍（/srcx/rules.html）和使用教程（/srcx/guide.html）共用的脚本。
 * 正文直接写在 HTML 里；这里只带上样式，再加一个「点图片看大图」。
 * 截图在 ./img/，用 node src/srcx/home/shots.mjs 重新截。
 */

import '../fonts.css';
import '../control/parts.css';
import './style.css';

/* ---- 点截图看大图：铺满窗口的一层，图片按原尺寸摆，手机上可以滑动看。点哪里都关，Esc 也关 ---- */

let box: HTMLElement | null = null;
let back: HTMLElement | null = null;

function close() {
  if (!box) return;
  box.remove();
  box = null;
  document.documentElement.style.overflow = '';
  back?.focus();
}

function open(img: HTMLImageElement) {
  close();
  back = img;
  const big = document.createElement('img');
  big.src = img.currentSrc || img.src;
  big.alt = img.alt;
  // 电脑上按原尺寸、最宽铺满窗口；手机上放大到最多屏幕宽的两倍，左右滑着看（再大就得来回滑太远）
  const w = img.naturalWidth || 0;
  if (w) big.style.width = `${Math.min(w, innerWidth >= 900 ? innerWidth - 32 : innerWidth * 2)}px`;
  const inner = document.createElement('div');
  inner.className = 'lb-in';
  inner.append(big);
  const x = document.createElement('button');
  x.type = 'button';
  x.className = 'dlg-x lb-x';
  x.textContent = '关闭';
  box = document.createElement('div');
  box.className = 'lb';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', img.alt || '大图');
  box.append(inner, x);
  box.addEventListener('click', close);
  document.body.append(box);
  document.documentElement.style.overflow = 'hidden';
  x.focus();
}

for (const img of document.querySelectorAll<HTMLImageElement>('.shot-img img')) {
  img.tabIndex = 0;
  img.addEventListener('click', () => open(img));
  img.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      open(img);
    }
  });
}
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') close();
});
