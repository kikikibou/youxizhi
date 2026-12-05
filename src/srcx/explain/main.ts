/**
 * 「双人成行」规则动画（/srcx/explain.html）：赛前放在投影上，给不了解规则的观众看，约 5 分钟（文案照站主 2026-12-05 改过的《介绍动画》）。
 *
 * - 1920 × 1080 的舞台等比缩放进窗口（和大屏一样），控制条不跟着缩放，手机上也点得着。
 * - 一步一句旁白、一段画面；画面由「第几步 + 这一步的第几秒」算出来（steps.ts），倒回、跳章节不留残影。
 * - 两种放法：自动播放（默认），逐步讲解（每一步停住，按 → / 空格 / 点画面继续）。
 * - 键：空格 播放 / 暂停（逐步讲解时停住了就是下一步），← → 上一步 / 下一步，F 全屏，M 静音。
 * - 声音用大屏的 A 套（src/srcx/screen/sound.ts）：只在正常往前放、走过那个时刻时响，跳过去不补响。
 * - 第 04–10 章右边有一台评委的手机：里面是真的评委端（judge.html?embed，iframe），这里每帧告诉它比赛时间、
 *   状态变了就发新状态（steps.ts 的 phoneFeed）；这位评委投票时按一下它的投票键（tapsOf，和音效一样只在往前放时按）。
 *
 * 网址参数：?mode=step 一开始就是逐步讲解；?sound=off 不出声；
 * ?at=<第几步>:<秒> 定格在某一帧（截图用，不显示开始卡和控制条，第几步从 1 数）。
 */

import '../fonts.css';
import '../control/parts.css';
import './style.css';
import { createSound, type Sound } from '../screen/sound.ts';
import { DEFAULT_PARAMS, threshold } from '../engine/index.ts';
import { apply, build } from './stage.ts';
import { CHAPTER_FIRST, CHAPTERS, cuesOf, frameAt, phoneFeed, PHONE_SEAT, STARTS, STEPS, tapsOf, TOTAL } from './steps.ts';
import { publicState } from '../shared/protocol.ts';
import type { EmbedMsg } from '../judge/embed.ts';
import { H, W } from './frame.ts';
import { installErrorReport } from '../transport/report.ts';

// 公测：页面报错发给服务器的日志（不带个人信息，见 transport/report.ts）
installErrorReport();

const q = new URLSearchParams(location.search);
const TH = threshold(DEFAULT_PARAMS);

/* ------------------------------------------------------------------ 舞台 */

// 舞台 1920 宽，外面套一层固定在窗口里、裁掉溢出的框：不然手机浏览器会按 1920 宽排版、整页缩小
const wrap = document.createElement('div');
wrap.id = 'ex-wrap';
document.body.appendChild(wrap);
const stageEl = document.createElement('div');
stageEl.id = 'ex-stage';
wrap.appendChild(stageEl);
const U = build(stageEl);

function fit() {
  const s = Math.min(innerWidth / W, innerHeight / H);
  stageEl.style.transform = `translate(${((innerWidth - W * s) / 2).toFixed(2)}px, ${((innerHeight - H * s) / 2).toFixed(2)}px) scale(${s})`;
}
addEventListener('resize', fit);
fit();

/* ------------------------------------------------------------------ 播放状态 */

let i = 0;
let t = 0;
let playing = false;
/** 逐步讲解：每一步放完停住，等人按 */
let stepMode = q.get('mode') === 'step';
/** 逐步讲解时，这一步已经放完、在等 */
let waiting = false;
let muted = q.get('sound') === 'off';
const sound: Sound | null = q.get('sound') === 'off' ? null : createSound('a', { volume: 0.8 });

function render() {
  const st = STEPS[i];
  apply(U, frameAt(i, t), st.say, t, TH);
  syncPhone();
  syncControls();
}

/** 正常往前放：从 t0 走到 t1，路过的音效响一下、评委手机的投票键按一下 */
function cues(step: number, t0: number, t1: number) {
  for (const at of tapsOf(step)) if (at > t0 && at <= t1) toPhone({ k: 'tap' });
  if (!sound || muted || !sound.ready()) return;
  for (const [at, cue, arg] of cuesOf(step)) if (at > t0 && at <= t1) sound.play(cue, 0, arg);
}

/* ------------------------------------------------------------------ 评委的手机（iframe 里的评委端） */

let phoneReady = false;
let phoneKey = '';
function toPhone(m: EmbedMsg) {
  const w = U.phoneFrame.contentWindow;
  if (phoneReady && w) w.postMessage(m, location.origin);
}
/** 状态换了（来票、换人……）发一份新的，不然只告诉它现在是比赛的第几毫秒 */
function syncPhone() {
  const feed = phoneFeed(i, t);
  if (!feed || !phoneReady) return;
  if (feed.key !== phoneKey) {
    phoneKey = feed.key;
    toPhone({ k: 'view', view: { seat: PHONE_SEAT, name: '', state: publicState(feed.state), stance: feed.stance }, events: [], now: feed.now });
  } else toPhone({ k: 'now', now: feed.now });
}
addEventListener('message', (e) => {
  if (e.origin !== location.origin || e.source !== U.phoneFrame.contentWindow) return;
  if ((e.data as { k?: string } | null)?.k !== 'judge-ready') return;
  phoneReady = true;
  phoneKey = '';
  syncPhone();
});

function tick(dt: number) {
  if (!playing || waiting) return;
  let left = dt;
  while (left > 0) {
    const st = STEPS[i];
    const room = st.dur - t;
    if (left < room) {
      cues(i, t, t + left);
      t += left;
      left = 0;
    } else {
      cues(i, t, st.dur);
      t = st.dur;
      left -= room;
      if (stepMode) {
        waiting = true;
        left = 0;
      } else if (i + 1 < STEPS.length) {
        i += 1;
        t = 0;
        cues(i, -1, 0);
      } else {
        playing = false;
        left = 0;
      }
    }
  }
}

/** 跳到某一步的某一秒：不补响音效 */
function seek(step: number, at = 0) {
  i = Math.max(0, Math.min(STEPS.length - 1, step));
  t = Math.max(0, Math.min(STEPS[i].dur, at));
  waiting = false;
  sound?.stop();
  render();
  if (playing) startLoop();
  wake();
}
function seekGlobal(sec: number) {
  const g = Math.max(0, Math.min(TOTAL - 0.001, sec));
  let k = 0;
  while (k + 1 < STEPS.length && STARTS[k + 1] <= g) k++;
  seek(k, g - STARTS[k]);
}
function next() {
  if (i + 1 < STEPS.length) {
    seek(i + 1, 0);
    setPlaying(true);
  } else seek(i, STEPS[i].dur);
}
function prev() {
  // 这一步刚开头：回上一步；已经放了一会儿：回到这一步开头
  if (t > 1.2 || i === 0) seek(i, 0);
  else seek(i - 1, 0);
}
function setPlaying(on: boolean) {
  if (on && !playing && i === STEPS.length - 1 && t >= STEPS[i].dur) seek(0, 0);
  playing = on;
  if (!on) sound?.stop();
  if (on) startLoop();
  syncControls();
}
function toggle() {
  if (waiting) return next();
  setPlaying(!playing);
}

/* ------------------------------------------------------------------ 动画循环：只在播放、页面在前台时跑 */

let raf = 0;
let last = 0;
function loop(now: number) {
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now;
  tick(dt);
  render();
  if (playing && !waiting && document.visibilityState === 'visible') raf = requestAnimationFrame(loop);
  else raf = 0;
}
function startLoop() {
  if (raf || document.visibilityState !== 'visible') return;
  last = performance.now();
  raf = requestAnimationFrame(loop);
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && playing) startLoop();
});

/* ------------------------------------------------------------------ 控制条 */

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', txt?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (txt !== undefined) e.textContent = txt;
  return e;
}
function key(label: string, hk: string[], cls = ''): HTMLButtonElement {
  const b = el('button', `key key-s ${cls}`.trim());
  b.type = 'button';
  const cap = el('span', 'cap');
  if (hk.length) {
    const k = el('span', 'hk');
    for (const h of hk) k.append(el('kbd', '', h));
    cap.append(k);
  }
  cap.append(el('span', 'lg', label));
  b.append(cap);
  b.addEventListener('mousedown', (e) => e.preventDefault());
  return b;
}
const lbl = (b: HTMLButtonElement, s: string) => {
  const lg = b.querySelector('.lg');
  if (lg && lg.textContent !== s) lg.textContent = s;
};

const ctl = el('div', 'ex-ctl');
const bPlay = key('播放', ['空格'], 'ex-play');
const bPrev = key('上一步', ['←']);
const bNext = key('下一步', ['→']);
const chip = el('span', 'stk ex-chap');
const chipN = el('b');
const chipT = el('span', 'cn');
chip.append(chipN, chipT);
const prog = el('div', 'ex-prog');
const track = el('div', 'ex-prog-track');
const fill = el('div', 'ex-prog-fill');
prog.append(track, fill);
CHAPTER_FIRST.forEach((s, c) => {
  const tk = el('button', 'ex-tick');
  tk.type = 'button';
  tk.title = `${CHAPTERS[c].n} ${CHAPTERS[c].title}`;
  tk.setAttribute('aria-label', `跳到第 ${CHAPTERS[c].n} 章：${CHAPTERS[c].title}`);
  tk.style.left = `${((STARTS[s] / TOTAL) * 100).toFixed(3)}%`;
  tk.addEventListener('click', (e) => {
    e.stopPropagation();
    seek(s, 0);
  });
  prog.append(tk);
});
const time = el('span', 'ex-time');
const bMode = key('自动播放', []);
const bMute = key('声音', ['M']);
const bFull = key('全屏', ['F']);
ctl.append(bPlay, bPrev, bNext, chip, prog, time, bMode, bMute, bFull);
document.body.append(ctl);

const waitHint = el('span', 'stk stk-y ex-wait');
waitHint.append(el('b', '', '→'), el('span', 'cn', '按 → 或空格继续'));
document.body.append(waitHint);

bPlay.addEventListener('click', toggle);
bPrev.addEventListener('click', prev);
bNext.addEventListener('click', next);
bMode.addEventListener('click', () => {
  stepMode = !stepMode;
  if (!stepMode && waiting) {
    waiting = false;
    next();
  }
  syncControls();
});
bMute.addEventListener('click', toggleMute);
bFull.addEventListener('click', toggleFull);
// 进度条：点哪儿跳到哪儿（按住拖也行）
let dragging = false;
const seekAt = (x: number) => {
  const r = prog.getBoundingClientRect();
  seekGlobal(((x - r.left) / r.width) * TOTAL);
};
prog.addEventListener('pointerdown', (e) => {
  dragging = true;
  prog.setPointerCapture(e.pointerId);
  seekAt(e.clientX);
});
prog.addEventListener('pointermove', (e) => dragging && seekAt(e.clientX));
prog.addEventListener('pointerup', () => (dragging = false));
prog.addEventListener('pointercancel', () => (dragging = false));

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
function syncControls() {
  const st = STEPS[i];
  const c = CHAPTERS[st.ch];
  if (chipN.textContent !== c.n) chipN.textContent = c.n;
  if (chipT.textContent !== c.title) chipT.textContent = c.title;
  const pos = STARTS[i] + t;
  fill.style.transform = `scaleX(${(pos / TOTAL).toFixed(4)})`;
  const tm = `${mmss(pos)} / ${mmss(TOTAL)}`;
  if (time.textContent !== tm) time.textContent = tm;
  lbl(bPlay, waiting ? '继续' : playing ? '暂停' : '播放');
  lbl(bMode, stepMode ? '逐步讲解' : '自动播放');
  bMode.classList.toggle('lit', stepMode);
  bMode.classList.toggle('lit-white', stepMode);
  lbl(bMute, muted ? '静音中' : '声音');
  bMute.classList.toggle('lit', muted);
  bMute.classList.toggle('lit-amber', muted);
  waitHint.classList.toggle('on', waiting);
}

function toggleMute() {
  muted = !muted;
  if (muted) sound?.stop();
  syncControls();
}
function toggleFull() {
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  else void document.documentElement.requestFullscreen?.().catch(() => {});
}

/* ---- 键盘、点画面 ---- */
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (!startCard.hidden) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      begin();
    }
    return;
  }
  switch (e.key) {
    case ' ':
    case 'k':
      e.preventDefault();
      toggle();
      break;
    case 'ArrowRight':
    case 'PageDown':
      e.preventDefault();
      next();
      break;
    case 'ArrowLeft':
    case 'PageUp':
      e.preventDefault();
      prev();
      break;
    case 'f':
    case 'F':
      toggleFull();
      break;
    case 'm':
    case 'M':
      toggleMute();
      break;
    default:
      return;
  }
  wake();
});
stageEl.addEventListener('click', () => {
  if (!startCard.hidden) return;
  toggle();
  wake();
});

/* ---- 鼠标不动 2.5 秒就把控制条藏起来（和大屏一样） ---- */
let idleT: ReturnType<typeof setTimeout> | null = null;
function wake() {
  document.body.classList.remove('idle');
  if (idleT) clearTimeout(idleT);
  idleT = setTimeout(() => {
    // 开始卡还在、或者停着的时候不藏
    if (startCard.hidden && playing && !waiting) document.body.classList.add('idle');
  }, 2500);
}
for (const type of ['mousemove', 'pointerdown', 'touchstart']) addEventListener(type, wake, { passive: true });

/* ------------------------------------------------------------------ 开始卡：点「开始」顺便打开声音 */

const startCard = el('div', 'ex-start');
const card = el('div', 'pn ex-card');
for (const c of ['tl', 'tr', 'bl', 'br']) card.append(el('span', `dz ${c}`));
const tag = el('span', 'stk');
tag.append(el('b', '', 'SRCX'), el('span', 'cn', '规则动画'));
card.append(tag, el('h1', '', '双人成行 · 规则动画'));
card.append(el('p', '', `放给第一次看比赛的观众：一步一步讲完赛制，大约 ${Math.round(TOTAL / 60)} 分钟。数字都是默认值（每人 ${DEFAULT_PARAMS.initialTime / 60} 分钟、${DEFAULT_PARAMS.judgeCount} 位评委、${DEFAULT_PARAMS.targetLevels} 关）。`));
const modes = el('div', 'ex-modes');
const modeKey = (title: string, sub: string) => {
  const b = key(title, []);
  b.querySelector('.lg')!.append(el('small', '', sub));
  return b;
};
const mAuto = modeKey('自动播放', '一口气放完');
const mStep = modeKey('逐步讲解', '每一步停住，按 → 继续');
modes.append(mAuto, mStep);
const go = key('开始', [], 'key-l key-wide ex-go lit lit-white');
card.append(modes, go);
card.append(el('p', 'note', '空格 播放 / 暂停　← → 上一步 / 下一步　F 全屏　M 静音。鼠标不动时控制条会自己藏起来。'));
startCard.append(card);
document.body.append(startCard);
const showMode = () => {
  mAuto.classList.toggle('lit', !stepMode);
  mAuto.classList.toggle('lit-white', !stepMode);
  mStep.classList.toggle('lit', stepMode);
  mStep.classList.toggle('lit-white', stepMode);
};
mAuto.addEventListener('click', () => {
  stepMode = false;
  showMode();
});
mStep.addEventListener('click', () => {
  stepMode = true;
  showMode();
});
showMode();
go.addEventListener('click', begin);

function begin() {
  sound?.unlock();
  startCard.hidden = true;
  seek(0, 0);
  setPlaying(true);
  wake();
}

/* ------------------------------------------------------------------ 防休眠：放映时屏幕别黑 */

type WakeLock = { release(): Promise<void>; addEventListener(t: 'release', cb: () => void): void };
let lock: WakeLock | null = null;
async function keepAwake() {
  const nav = navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<WakeLock> } };
  if (!nav.wakeLock || document.visibilityState !== 'visible' || lock) return;
  try {
    lock = await nav.wakeLock.request('screen');
    lock.addEventListener('release', () => (lock = null));
  } catch {
    lock = null;
  }
}
document.addEventListener('visibilitychange', () => void keepAwake());
addEventListener('pointerdown', () => void keepAwake());

/* ------------------------------------------------------------------ 定格（截图用）或者等人按「开始」 */

const at = q.get('at');
if (at) {
  const [s, sec] = at.split(':').map(Number);
  startCard.hidden = true;
  ctl.hidden = true;
  i = Math.max(0, Math.min(STEPS.length - 1, (s || 1) - 1));
  t = Math.max(0, Math.min(STEPS[i].dur, sec || 0));
  render();
} else {
  render();
}
document.documentElement.dataset.ready = '1';

// 调试和截图用：在控制台里跳到某一步（第几步从 0 数）
(window as unknown as { __explain: unknown }).__explain = { seek, setPlaying, state: () => ({ step: i, t, playing, waiting }) };

// 正式字体到了以后再画一次（Martian Mono 的数字宽度不一样）
document.fonts?.ready.then(() => render()).catch(() => {});
