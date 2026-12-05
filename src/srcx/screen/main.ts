/**
 * 「双人成行」大屏入口（/srcx/）。只显示，不接受任何操作（spec §10.3）。
 * 1920 × 1080 的舞台等比缩放进窗口，多出来的地方露出舱外浅灰。
 *
 * 网址参数：?demo[=场景] 演示；?room=&key= 联网；都没有 = 单机。?lite 低配模式。?sound=a|b|c 音效（候选，不带就不出声，见 sound.ts）。
 * 键：F 或双击 全屏。
 */

import '../fonts.css';
// 运行时的字（辩题、人名……）用的 Noto Sans SC 分片，见 style 里的 --sys
import '@fontsource-variable/noto-sans-sc';
import './style.css';
import { currentThreshold } from '../engine/index.ts';
import { buildAudience, renderAudience, type AudUI } from './audience.ts';
import { build, type UI } from './build.ts';
import { buildFx, renderFx, type FxUI } from './fx.ts';
import { H, W, makeLayout } from './layout.ts';
import { resetMetrics } from './metrics.ts';
import { Model } from './model.ts';
import { Renderer } from './render.ts';
import { soundFromQuery } from './sound.ts';
import { openSource } from './source.ts';
import { buildTopicVote, renderTopicVote, type TvUI } from './topicvote.ts';
import { buildEvents, renderEvents, type EvUI } from './events.ts';
import { installErrorReport } from '../transport/report.ts';

// 公测：页面报错发给服务器的日志（不带个人信息，见 transport/report.ts）
installErrorReport();

const q = new URLSearchParams(location.search);
const lite = q.has('lite');
const app = document.getElementById('app') ?? document.body.appendChild(document.createElement('div'));
const stage = document.createElement('div');
stage.id = 'stage';
if (lite) stage.classList.add('lite');
app.appendChild(stage);

/* ---- 等比缩放，留边 ---- */
function fit() {
  const s = Math.min(innerWidth / W, innerHeight / H);
  stage.style.transform = `translate(${((innerWidth - W * s) / 2).toFixed(2)}px, ${((innerHeight - H * s) / 2).toFixed(2)}px) scale(${s})`;
}
addEventListener('resize', fit);
fit();

/* ---- 数据 ---- */
const model = new Model();
const src = openSource(model, q);
/* 音效（候选）：网址带 ?sound=a|b|c 才开，不带就不出声。见 sound.ts */
const sound = soundFromQuery(q);

let ui: UI | null = null;
let R: Renderer | null = null;
let fx: FxUI | null = null;
let aud: AudUI | null = null;
let tv: TvUI | null = null;
let evx: EvUI | null = null;
let key = '';

function frame() {
  const now = src.now();
  src.pump?.(now);
  const v = model.frame(now);
  // 过线票数用这道题的（开了观众票的题更高）：变了就整台重建，过线标记跟着挪
  const L = makeLayout(v.params, src.mode === 'remote', currentThreshold(v));
  if (L.key !== key || !ui || !R) {
    key = L.key;
    ui = build(stage, L);
    R = new Renderer(ui);
    aud = buildAudience(stage, L);
    tv = buildTopicVote(stage);
    fx = buildFx(stage);
    evx = buildEvents(stage, L); // 随机事件（方案第 12.2 节）
  }
  R.render({ now, v, idx: model.idx, m: model, lite, mode: src.mode });
  // 观众三选一（方案第 12.1 节）：备选卡片盖着票数板的时候，观众模块的二维码牌先收起来
  const picking = renderTopicVote(tv, { now, v, m: model, idx: model.idx });
  renderAudience(aud, v, model.aud, model.roomId, lite, picking);
  if (fx) renderFx(fx, { now, v, idx: model.idx, lite });
  if (evx) renderEvents(evx, { now, v, m: model, lite });
  sound?.frame(now, v, model.timeline);
}

function loop() {
  try {
    frame();
  } catch (e) {
    console.error(e);
  }
  requestAnimationFrame(loop);
}
frame();
document.documentElement.dataset.ready = '1';
requestAnimationFrame(loop);

/* ---- 正式字体到了以后：重新量数字的尺寸，整个画面重建一次（字体 swap，之前先用后备字体） ---- */
const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
// 辩题的字是按需加载的分片：每到一批，辩题屏按新字形重新排一次（字号是量出来的）
fonts?.addEventListener?.('loadingdone', () => {
  if (R) R.topic.shown = '';
});
if (fonts?.load) {
  Promise.all([fonts.load('500 100px "Martian Mono"'), fonts.load('700 12px "B612"'), fonts.load('500 12px "SRCX CN"', '入场')])
    .then(() => {
      resetMetrics();
      key = '';
    })
    .catch(() => {});
}

/* ---- 全屏：F 或双击 ---- */
function toggleFull() {
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  else void document.documentElement.requestFullscreen?.().catch(() => {});
}
addEventListener('keydown', (e) => {
  if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey && !e.altKey) toggleFull();
});
addEventListener('dblclick', toggleFull);

/* ---- 防休眠（spec §10.3）：切回前台时重新申请 ---- */
type WakeLock = { release(): Promise<void>; addEventListener(t: 'release', cb: () => void): void };
let lock: WakeLock | null = null;
async function keepAwake() {
  const nav = navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<WakeLock> } };
  if (!nav.wakeLock || document.visibilityState !== 'visible' || lock) return;
  try {
    lock = await nav.wakeLock.request('screen');
    lock.addEventListener('release', () => {
      lock = null;
    });
  } catch {
    lock = null;
  }
}
document.addEventListener('visibilitychange', () => void keepAwake());
document.addEventListener('fullscreenchange', () => void keepAwake());
addEventListener('pointerdown', () => void keepAwake());
void keepAwake();

/* ---- 鼠标不动 2.5 秒就藏起来 ---- */
let idleT: ReturnType<typeof setTimeout> | null = null;
function wake() {
  document.body.classList.remove('idle');
  if (idleT) clearTimeout(idleT);
  idleT = setTimeout(() => document.body.classList.add('idle'), 2500);
}
addEventListener('mousemove', wake);
wake();

/* ---- 声音还没打开时的提示：浏览器要先点一下才肯出声。只在鼠标动的时候露出来（观众平时看不到），点一下就没了 ---- */
if (sound) {
  const hint = document.createElement('div');
  hint.className = 'snd-hint';
  hint.innerHTML = '<b>SOUND</b><span>点一下画面或按 F 全屏，大屏才会出声</span>';
  document.body.appendChild(hint);
  const sync = () => hint.classList.toggle('snd-locked', !sound.ready());
  for (const type of ['pointerdown', 'keydown', 'touchend']) addEventListener(type, () => setTimeout(sync, 200), { passive: true });
  setInterval(sync, 1000);
  sync();
}

// 调试用：控制台里看当前数据
(window as unknown as { __srcx: unknown }).__srcx = { model, src, frame, sound };
