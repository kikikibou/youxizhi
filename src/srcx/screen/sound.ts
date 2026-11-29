/**
 * 大屏音效（试听页是 /srcx/sounds.html）。全部用 WebAudio 现场合成，不带音频文件。
 *
 * - 三套：a 舱内提示（柔和的钟声，带一点短混响）、b 仪表蜂鸣（干净、短促的滤波方波）、c 和弦（暖一些的叠音，大事件是一个短和弦）。
 *   站主 2026-11-29 选了 a，并要求来票「更多一点、有情绪」：a 的来票是一级一级往上走的钟声，越接近过线越亮（见 voteA）。
 * - 大屏默认用 a、来票声开着（soundFromQuery）。?sound=off 不出声；?sound=b / c 换一套对比；
 *   &votes=0 关掉来票声；&vol=0 到 100 是音量（默认 80）。
 * - 浏览器不许网页自己出声：第一次点按 / 按键（主控按 F 全屏、双击）时才建 AudioContext。解锁之前的事件直接丢掉，不攒着补播。
 * - 基音都在 300 到 3000 Hz 一带，总线上再高通 280 Hz、低通 4.5 kHz、轻压缩：笔记本喇叭和礼堂音箱都放得出来，没有低频轰鸣，也不刺耳。
 *
 * 事件怎么变成声音（frame，每帧调一次）：
 * - 引擎发出的事件（收到的 + 本机预知的到点事件，就是 Model.timeline，和动效用的是同一份）里只播「离现在 1.5 秒以内」的，
 *   按「类型 + 哪一方 / 哪个座位 + 票数」去重：本机预知的和后来收到的是同一件事，时刻一样（最多差一点浮点误差）。
 *   重连时补发的两分钟旧事件因此一个都不会播。
 * - 三样没有对应事件的，按每一帧的状态推出来：读秒的每一秒（跟着 graceElapsed 走：暂停就停，复活 / 失败 / 换阶段就没了）、
 *   时间告急（发言方的时间跌破 lowTimeSeconds 那一下）、复活（奖励时间里倒地方被回血：引擎 revive 事件的时刻不准，和画面一样看「倒地 → 有时间」这一下）。
 * - 主控手动兜底（改时间引起的倒地 / 复活、减票、撤销）不出声，跟画面不播动效一致。回票、换人发言不出声。
 */

import { currentThreshold, graceRemaining, isDown, isLowTime, type Emitted, type Side, type State } from '../engine/index.ts';
import type { Feed } from '../transport/host.ts';

export type SetId = 'a' | 'b' | 'c';
export const SET_IDS: readonly SetId[] = ['a', 'b', 'c'];
export const isSetId = (x: string): x is SetId => (SET_IDS as readonly string[]).includes(x);

/** 音效。不等于引擎事件：过关分普通 / 完美，来票分闯关 / 奖励时间，读秒每一秒、告急、复活是推出来的 */
export type Cue =
  | 'matchStart'
  | 'draw'
  | 'topicStart'
  | 'skip'
  | 'pause'
  | 'resume'
  | 'vote'
  | 'fuse'
  | 'crossed'
  | 'lastCell'
  | 'cleared'
  | 'perfect'
  | 'won'
  | 'lost'
  | 'down'
  | 'revive'
  | 'grace'
  | 'graceTick'
  | 'graceLast'
  | 'lowTime';

/** 音效的参数。来票：k = 这是第几票，n = 过线票数；续引信：k = 现在几格，n = 格数上限。别的音效不用 */
export interface CueArg {
  k?: number;
  n?: number;
}

/** 事件离「现在」多久以内才播（毫秒） */
const FRESH = 1500;
/** 时钟偏差：事件时刻比「现在」晚这么多以内也算（排到那个时刻再响） */
const AHEAD = 1000;
/** 同一件事的两份（本机预知的、收到的）时刻差这么多以内算同一个（毫秒） */
const SAME = 400;
const SIDES: readonly Side[] = ['pro', 'con'];
const DEFAULT_VOLUME = 0.8;

/* ================================================================== 合成 */

interface Out {
  ac: BaseAudioContext;
  /** 干声 */
  dry: AudioNode;
  /** 送混响 */
  wet: AudioNode;
  /** b 组用的软方波 */
  wave: PeriodicWave;
}

const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);

// 音名（MIDI 号），D 大调一带。最低 G4 ≈ 392 Hz
const G4 = 67;
const A4 = 69;
const B4 = 71;
const D5 = 74;
const E5 = 76;
const Fs5 = 78;
const G5 = 79;
const A5 = 81;
const B5 = 83;
const Cs6 = 85;
const D6 = 86;
const E6 = 88;
const Fs6 = 90;
const A6 = 93;

/** 包络：t 起音，atk 秒升到 g，然后按时间常数 tau 指数衰减。返回差不多静下来的时刻 */
function env(p: AudioParam, t: number, g: number, atk: number, tau: number): number {
  p.setValueAtTime(0, t);
  p.linearRampToValueAtTime(g, t + atk);
  p.setTargetAtTime(0, t + atk, tau);
  return t + atk + tau * 8;
}

function send(o: Out, n: AudioNode) {
  n.connect(o.dry);
  n.connect(o.wet);
}

/** a 组：钟声。几个正弦泛音（倍数、响度、衰减比例），越高的散得越快；超过 4.2 kHz 的泛音不要 */
const BELL: readonly [number, number, number][] = [
  [1, 1, 1],
  [2, 0.3, 0.45],
  [3.01, 0.1, 0.3],
  [4.18, 0.04, 0.2],
];
function bell(o: Out, t: number, m: number, g: number, len: number, partials = 4) {
  const f = hz(m);
  for (const [r, a, d] of BELL.slice(0, partials)) {
    if (f * r > 4200) break;
    const osc = o.ac.createOscillator();
    osc.frequency.value = f * r;
    const v = o.ac.createGain();
    const end = env(v.gain, t, g * a, 0.01, (len * d) / 5);
    osc.connect(v);
    send(o, v);
    osc.start(t);
    osc.stop(end);
  }
}

/** b 组：仪表蜂鸣。软方波（奇次泛音减弱）过低通；起音 3 毫秒、平台、收音 15 毫秒。to = 滑到这个频率 */
function beep(o: Out, t: number, f: number, dur: number, g: number, to?: number) {
  const ac = o.ac;
  const osc = ac.createOscillator();
  osc.setPeriodicWave(o.wave);
  osc.frequency.setValueAtTime(f, t);
  if (to) osc.frequency.linearRampToValueAtTime(to, t + dur);
  const lp = ac.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = Math.min(3600, f * 3.5);
  lp.Q.value = 0.5;
  const v = ac.createGain();
  v.gain.setValueAtTime(0, t);
  v.gain.linearRampToValueAtTime(g, t + 0.003);
  v.gain.setValueAtTime(g, t + dur);
  v.gain.linearRampToValueAtTime(0, t + dur + 0.015);
  osc.connect(lp).connect(v);
  send(o, v);
  osc.start(t);
  osc.stop(t + dur + 0.03);
}

/** c 组：暖音。两只略微走开的三角波 + 高八度的一点正弦，过低通；atk 是起音 */
function pad(o: Out, t: number, m: number, g: number, len: number, atk = 0.03) {
  const ac = o.ac;
  const f = hz(m);
  const v = ac.createGain();
  const end = env(v.gain, t, g, atk, len / 5);
  const lp = ac.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = Math.min(3000, f * 3);
  lp.Q.value = 0.4;
  const layers: readonly [number, OscillatorType, number, number][] = [
    [-6, 'triangle', 0.5, 1],
    [6, 'triangle', 0.5, 1],
    [0, 'sine', 0.16, 2],
  ];
  for (const [det, type, a, r] of layers) {
    const osc = ac.createOscillator();
    osc.type = type;
    osc.frequency.value = f * r;
    osc.detune.value = det;
    const k = ac.createGain();
    k.gain.value = a;
    osc.connect(k).connect(v);
    osc.start(t);
    osc.stop(end);
  }
  v.connect(lp);
  send(o, lp);
}
const pluck = (o: Out, t: number, m: number, g: number, len: number) => pad(o, t, m, g, len, 0.005);
function chord(o: Out, t: number, ms: readonly number[], g: number, len: number, strum = 0.02, atk = 0.03) {
  ms.forEach((m, i) => pad(o, t + i * strum, m, g, len, atk));
}

/** 一小段带通噪声，中心频率从 f0 扫到 f1：光从评委的票位沿光导跑向票数条的那一下「嗖」 */
function swish(o: Out, t: number, f0: number, f1: number, dur: number, g: number) {
  const ac = o.ac;
  const n = Math.ceil(ac.sampleRate * (dur + 0.06));
  const buf = ac.createBuffer(1, n, ac.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  const src = ac.createBufferSource();
  src.buffer = buf;
  const bp = ac.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = 5;
  bp.frequency.setValueAtTime(f0, t);
  bp.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const v = ac.createGain();
  v.gain.setValueAtTime(0, t);
  v.gain.linearRampToValueAtTime(g, t + dur * 0.85);
  v.gain.linearRampToValueAtTime(0, t + dur + 0.05);
  src.connect(bp).connect(v);
  send(o, v);
  src.start(t);
  src.stop(t + dur + 0.06);
}

const clampN = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
/** 光从票位跑到票数条要 110 毫秒（layout.ts 的 ARR）：钟声在光落地、格子亮起的那一刻响 */
const LAND = 0.11;

/** 来票的音阶：D 大调一级一级往上。第一票 D5，只差一票时到 E6；过线的琶音从 D5 起，正好把这一路接住 */
const LADDER = [D5, E5, Fs5, G5, A5, B5, Cs6, D6, E6];

/**
 * a 的来票（闯关阶段）。这是比赛里有情绪的时刻：评委一票一票把双方往过线推。
 * - 光跑过去时一声轻轻的「嗖」，落地时一记钟声，下面垫一个四度的和声；
 * - 第几票决定音高：一票比一票高；越接近过线，钟声越响、尾巴越长，过半以后再加一个高八度的亮点；
 * - 只差一票时：落地后再挂两个音（B5、A5），和 E6 一起悬在那里，等过线的琶音把它落回 D 大调。
 */
function voteA(o: Out, t: number, x: CueArg) {
  const n = Math.max(3, x.n ?? 11);
  const k = clampN(x.k ?? 1, 1, n - 1);
  const p = (k - 1) / (n - 2);
  const m = LADDER[Math.round(p * (LADDER.length - 1))];
  const land = t + LAND;
  swish(o, t, 900, 2400 + 1000 * p, LAND, 0.05 + 0.04 * p);
  bell(o, land, m, 0.11 + 0.08 * p, 0.9 + 0.8 * p, 3);
  bell(o, land + 0.012, m - 5, 0.045 + 0.035 * p, 0.8 + 0.6 * p, 2);
  if (p >= 0.5) bell(o, land + 0.035, m + 12, 0.025 + 0.05 * (p - 0.5), 0.5 + 0.4 * p, 1);
  if (k === n - 1) {
    bell(o, land + 0.2, B5, 0.07, 1.6, 2);
    bell(o, land + 0.26, A5, 0.06, 1.8, 2);
  }
}

/**
 * a 的续引信（奖励时间里来票，引信加一格）：两个音往上一抬（四度 → 主音），像又添了一把火。
 * 引信越满音越高；正好续到满格时，再跟一串往上的亮音。
 */
const FUSE_LADDER = [A5, B5, Cs6, D6, E6, Fs6];
function fuseA(o: Out, t: number, x: CueArg) {
  const n = Math.max(2, x.n ?? 30);
  const k = clampN(x.k ?? 12, 1, n);
  const p = (k - 1) / (n - 1);
  const m = FUSE_LADDER[Math.round(p * (FUSE_LADDER.length - 1))];
  const land = t + LAND;
  swish(o, t, 700, 2200, LAND, 0.05);
  bell(o, land, m - 5, 0.09, 0.6, 2);
  bell(o, land + 0.075, m, 0.14, 1.2, 3);
  if (k >= n) [m + 4, m + 7, m + 12].forEach((q, i) => bell(o, land + 0.2 + i * 0.06, q, 0.07, 1.2, 2));
}

type Bank = Record<Cue, (o: Out, t: number, x: CueArg) => void>;

/** a 舱内提示 */
const BANK_A: Bank = {
  vote: voteA,
  fuse: fuseA,
  crossed: (o, t) => [D5, A5, D6, Fs6].forEach((m, i) => bell(o, t + i * 0.085, m, 0.26 - i * 0.02, 1.5)),
  lastCell: (o, t) => {
    bell(o, t, Cs6, 0.22, 0.55);
    bell(o, t + 0.24, Cs6, 0.22, 0.7);
  },
  cleared: (o, t) => {
    [D5, Fs5, A5].forEach((m, i) => bell(o, t + i * 0.06, m, 0.18, 1.4));
    bell(o, t + 0.24, D6, 0.24, 1.8);
  },
  perfect: (o, t) => {
    [D5, Fs5, A5, D6, Fs6].forEach((m, i) => bell(o, t + i * 0.07, m, 0.18, 1.8));
    bell(o, t + 0.42, D6, 0.18, 2.2);
    bell(o, t + 0.42, A6, 0.12, 2.2, 2);
  },
  won: (o, t) => {
    [G5, B5, D6].forEach((m, i) => bell(o, t + i * 0.07, m, 0.16, 1.0));
    [A5, Cs6, E6].forEach((m, i) => bell(o, t + 0.45 + i * 0.07, m, 0.16, 1.0));
    [D5, Fs5, A5, D6, Fs6].forEach((m, i) => bell(o, t + 0.9 + i * 0.05, m, 0.17, 2.4));
  },
  lost: (o, t) => [B5, G5, E5].forEach((m, i) => bell(o, t + i * 0.34, m, 0.21, 1.6)),
  down: (o, t) => {
    bell(o, t, A5, 0.24, 0.9);
    bell(o, t + 0.17, D5, 0.27, 1.2);
  },
  revive: (o, t) => {
    bell(o, t, D5, 0.21, 0.9);
    bell(o, t + 0.15, A5, 0.23, 1.1);
  },
  grace: (o, t) => {
    bell(o, t, B5, 0.19, 0.6);
    bell(o, t, E6, 0.14, 0.6);
  },
  graceTick: (o, t) => bell(o, t, B5, 0.26, 0.22, 1),
  graceLast: (o, t) => bell(o, t, E6, 0.27, 0.35, 2),
  lowTime: (o, t) => {
    bell(o, t, Fs6, 0.11, 0.25, 1);
    bell(o, t + 0.13, Fs6, 0.11, 0.3, 1);
  },
  topicStart: (o, t) => bell(o, t, D6, 0.15, 1.0),
  draw: (o, t) => {
    bell(o, t, A5, 0.08, 0.5, 2);
    bell(o, t + 0.08, D6, 0.08, 0.6, 2);
  },
  matchStart: (o, t) => [D5, A5, E6].forEach((m, i) => bell(o, t + i * 0.12, m, 0.14, 1.5)),
  skip: (o, t) => {
    bell(o, t, D6, 0.1, 0.4, 2);
    bell(o, t + 0.1, A5, 0.1, 0.5, 2);
  },
  pause: (o, t) => {
    bell(o, t, B5, 0.08, 0.4, 2);
    bell(o, t + 0.09, Fs5, 0.08, 0.5, 2);
  },
  resume: (o, t) => {
    bell(o, t, Fs5, 0.08, 0.4, 2);
    bell(o, t + 0.09, B5, 0.08, 0.5, 2);
  },
};

/** b 仪表蜂鸣：音高都在 1 kHz 的整比上（750 / 1000 / 1250 / 1500 / 2000） */
const BANK_B: Bank = {
  vote: (o, t) => beep(o, t, 2000, 0.022, 0.06),
  fuse: (o, t) => beep(o, t, 1500, 0.028, 0.065),
  crossed: (o, t) => {
    [1000, 1250, 1500].forEach((f, i) => beep(o, t + i * 0.11, f, 0.07, 0.19));
    beep(o, t + 0.36, 2000, 0.2, 0.17);
  },
  lastCell: (o, t) => {
    beep(o, t, 1250, 0.12, 0.19);
    beep(o, t + 0.24, 1250, 0.12, 0.19);
  },
  cleared: (o, t) => {
    beep(o, t, 1000, 0.09, 0.2);
    beep(o, t + 0.15, 1500, 0.26, 0.2);
  },
  perfect: (o, t) => {
    [1000, 1250, 1500, 2000].forEach((f, i) => beep(o, t + i * 0.085, f, 0.06, 0.19));
    beep(o, t + 0.4, 1500, 0.38, 0.12);
    beep(o, t + 0.4, 2000, 0.38, 0.12);
  },
  won: (o, t) => {
    beep(o, t, 1000, 0.1, 0.19);
    beep(o, t + 0.16, 1500, 0.1, 0.19);
    beep(o, t + 0.32, 1500, 0.5, 0.1);
    beep(o, t + 0.32, 2000, 0.5, 0.15);
  },
  lost: (o, t) => {
    beep(o, t, 750, 0.32, 0.18);
    beep(o, t + 0.44, 500, 0.6, 0.18);
  },
  down: (o, t) => beep(o, t, 620, 0.34, 0.24, 520),
  revive: (o, t) => {
    beep(o, t, 750, 0.08, 0.19);
    beep(o, t + 0.12, 1000, 0.14, 0.19);
  },
  grace: (o, t) => {
    beep(o, t, 1000, 0.2, 0.14);
    beep(o, t, 1250, 0.2, 0.11);
  },
  graceTick: (o, t) => beep(o, t, 1000, 0.06, 0.17),
  graceLast: (o, t) => beep(o, t, 1500, 0.1, 0.19),
  lowTime: (o, t) => {
    beep(o, t, 1500, 0.045, 0.085);
    beep(o, t + 0.1, 1500, 0.045, 0.085);
  },
  topicStart: (o, t) => beep(o, t, 1000, 0.14, 0.11),
  draw: (o, t) => beep(o, t, 1500, 0.04, 0.085),
  matchStart: (o, t) => [750, 1000, 1500].forEach((f, i) => beep(o, t + i * 0.13, f, i === 2 ? 0.18 : 0.08, 0.15)),
  skip: (o, t) => {
    beep(o, t, 1250, 0.05, 0.08);
    beep(o, t + 0.09, 1000, 0.05, 0.08);
  },
  pause: (o, t) => {
    beep(o, t, 1000, 0.06, 0.06);
    beep(o, t + 0.1, 750, 0.1, 0.06);
  },
  resume: (o, t) => {
    beep(o, t, 750, 0.06, 0.06);
    beep(o, t + 0.1, 1000, 0.1, 0.06);
  },
};

/** c 和弦 */
const BANK_C: Bank = {
  vote: (o, t) => pluck(o, t, A5, 0.045, 0.4),
  fuse: (o, t) => pluck(o, t, Fs5, 0.05, 0.45),
  crossed: (o, t) => {
    pluck(o, t, A4, 0.09, 0.5);
    chord(o, t + 0.06, [D5, Fs5, A5, E6], 0.12, 1.9, 0.025);
  },
  lastCell: (o, t) => {
    chord(o, t, [E5, A5], 0.12, 0.5, 0, 0.012);
    chord(o, t + 0.3, [E5, A5], 0.12, 0.65, 0, 0.012);
  },
  cleared: (o, t) => chord(o, t, [A4, D5, Fs5, A5], 0.12, 2.1, 0.03),
  perfect: (o, t) => {
    chord(o, t, [D5, Fs5, A5, Cs6, E6], 0.1, 2.6, 0.04);
    pluck(o, t + 0.36, A6, 0.06, 1.6);
  },
  won: (o, t) => {
    chord(o, t, [G4, B4, D5, G5], 0.1, 1.0, 0.025);
    chord(o, t + 0.55, [A4, D5, Fs5, A5, E6], 0.11, 2.8, 0.03);
  },
  lost: (o, t) => chord(o, t, [B4, D5, Fs5], 0.12, 2.2, 0.06, 0.06),
  down: (o, t) => {
    chord(o, t, [E5, A5], 0.13, 0.6, 0.01);
    chord(o, t + 0.2, [B4, Fs5], 0.14, 1.1, 0.01);
  },
  revive: (o, t) => {
    chord(o, t, [D5, A5], 0.12, 0.6, 0.01);
    chord(o, t + 0.17, [Fs5, D6], 0.12, 1.1, 0.01);
  },
  grace: (o, t) => chord(o, t, [A5, D6], 0.11, 0.7, 0, 0.015),
  graceTick: (o, t) => pluck(o, t, B5, 0.17, 0.28),
  graceLast: (o, t) => pluck(o, t, E6, 0.17, 0.4),
  lowTime: (o, t) => {
    chord(o, t, [Fs5, B5], 0.055, 0.3, 0, 0.005);
    chord(o, t + 0.15, [Fs5, B5], 0.055, 0.35, 0, 0.005);
  },
  topicStart: (o, t) => chord(o, t, [D5, A5], 0.09, 1.1, 0.02),
  draw: (o, t) => pluck(o, t, A5, 0.09, 0.55),
  matchStart: (o, t) => chord(o, t, [D5, A5, E6], 0.09, 1.7, 0.06),
  skip: (o, t) => {
    pluck(o, t, A5, 0.075, 0.4);
    pluck(o, t + 0.1, E5, 0.075, 0.5);
  },
  pause: (o, t) => {
    pluck(o, t, Fs5, 0.065, 0.4);
    pluck(o, t + 0.1, D5, 0.065, 0.5);
  },
  resume: (o, t) => {
    pluck(o, t, D5, 0.065, 0.4);
    pluck(o, t + 0.1, Fs5, 0.065, 0.5);
  },
};

const BANKS: Record<SetId, Bank> = { a: BANK_A, b: BANK_B, c: BANK_C };

/** 每套的「舱」：混响长度（秒）、送多少、整套的响度补偿（离线量过：三套的大事件响度差不多齐） */
const ROOM: Record<SetId, { sec: number; send: number; trim: number }> = {
  a: { sec: 1.2, send: 0.22, trim: 1 },
  b: { sec: 0.5, send: 0.06, trim: 1 },
  c: { sec: 1.7, send: 0.28, trim: 1.8 },
};

/** 混响的冲激响应：一小段渐弱的噪声（先过一阶低通，尾巴暗一点），前面留 12 毫秒空白 */
function impulse(ac: BaseAudioContext, sec: number): AudioBuffer {
  const rate = ac.sampleRate;
  const n = Math.max(2, Math.floor(rate * sec));
  const pre = Math.floor(rate * 0.012);
  const buf = ac.createBuffer(2, n, rate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let y = 0;
    for (let i = pre; i < n; i++) {
      y += 0.4 * (Math.random() * 2 - 1 - y);
      d[i] = y * (1 - i / n) ** 3;
    }
  }
  return buf;
}

function softWave(ac: BaseAudioContext): PeriodicWave {
  const imag = new Float32Array([0, 1, 0, 0.22, 0, 0.08, 0, 0.03]);
  return ac.createPeriodicWave(new Float32Array(imag.length), imag);
}

/** 总线：高通 280 Hz → 低通 4.5 kHz → 轻压缩 → 音量 → 限幅 → 出口。返回入口和音量 */
function master(ac: BaseAudioContext, dest: AudioNode): { input: AudioNode; vol: GainNode } {
  const hp = ac.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 280;
  hp.Q.value = 0.7;
  const lp = ac.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 4500;
  lp.Q.value = 0.5;
  const comp = ac.createDynamicsCompressor();
  comp.threshold.value = -16;
  comp.knee.value = 8;
  comp.ratio.value = 3;
  comp.attack.value = 0.004;
  comp.release.value = 0.2;
  const vol = ac.createGain();
  // 音量开到最大时也不削波：最后一道限幅
  const lim = ac.createDynamicsCompressor();
  lim.threshold.value = -2;
  lim.knee.value = 0;
  lim.ratio.value = 20;
  lim.attack.value = 0.001;
  lim.release.value = 0.1;
  hp.connect(lp).connect(comp).connect(vol).connect(lim).connect(dest);
  return { input: hp, vol };
}

/** 一套音效的「舱」：干声入口 + 混响。stop() 换一份新的，旧的连同还在响的尾巴一起断开 */
interface Chain {
  input: GainNode;
  send: GainNode;
  conv: ConvolverNode;
}
function makeChain(ac: BaseAudioContext, into: AudioNode, set: SetId): Chain {
  const input = ac.createGain();
  input.gain.value = ROOM[set].trim;
  const send = ac.createGain();
  send.gain.value = ROOM[set].send;
  const conv = ac.createConvolver();
  conv.buffer = impulse(ac, ROOM[set].sec);
  send.connect(conv);
  conv.connect(input);
  input.connect(into);
  return { input, send, conv };
}

/** 音量滑块（0 到 1）→ 增益：平方，听感上更均匀 */
const gainOf = (v: number) => 1.4 * v * v;
const clamp01 = (v: number, dflt: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : dflt);

/** 把一个音效离线渲染出来（量响度、看频谱用，不出声）。默认音量 */
export async function renderCue(set: SetId, cue: Cue, seconds = 4, rate = 44100, arg: CueArg = {}): Promise<AudioBuffer> {
  const ac = new OfflineAudioContext(2, Math.ceil(seconds * rate), rate);
  const m = master(ac, ac.destination);
  m.vol.gain.value = gainOf(DEFAULT_VOLUME);
  const c = makeChain(ac, m.input, set);
  BANKS[set][cue]({ ac, dry: c.input, wet: c.send, wave: softWave(ac) }, 0.01, arg);
  return ac.startRendering();
}

/* ================================================================== 事件 → 音效 */

/** 同一件事的身份（去重用） */
const identity = (e: Emitted) => `${e.type}|${e.side ?? ''}|${e.seat ?? ''}|${e.voteCount ?? ''}|${e.totalCells ?? ''}`;

/** 一个事件该响哪个音效、要不要往后挪一点（同一时刻有更大的事）。null = 不出声 */
function cueOf(e: Emitted, near: readonly Emitted[], votes: boolean, lim: { thr: number; max: number }): [Cue, number, CueArg?] | null {
  const along = (type: string, auto = false) => near.some((x) => x.type === type && Math.abs(x.at - e.at) < 1 && !(auto && x.manual));
  switch (e.type) {
    case 'vote':
      // 过线的那一票只响过线
      if (!votes || along('crossed')) return null;
      return e.phase === 'BONUS'
        ? ['fuse', 0, { k: Number(e.totalCells) || undefined, n: lim.max }]
        : ['vote', 0, { k: Number(e.voteCount) || undefined, n: lim.thr }];
    case 'crossed':
      return ['crossed', 0];
    case 'lastCell':
      // 过线时只够一格：先响过线，再提醒最后一格
      return ['lastCell', along('crossed') ? 0.75 : 0];
    case 'cleared':
      return [e.perfect ? 'perfect' : 'cleared', 0];
    case 'won':
      return ['won', 0];
    case 'lost':
      return ['lost', along('down', true) ? 0.4 : 0];
    case 'down':
      return e.manual ? null : ['down', 0];
    case 'grace':
      return ['grace', along('down', true) ? 0.45 : 0];
    case 'matchStart':
      return ['matchStart', 0];
    case 'draw':
      // 开赛、跳题都会顺带抽题：只响开赛 / 跳题
      return along('matchStart') || along('skip') ? null : ['draw', 0];
    case 'topicStart':
      return ['topicStart', 0];
    case 'skip':
      return ['skip', 0];
    case 'pause':
      return ['pause', 0];
    case 'resume':
      return ['resume', 0];
    default:
      return null;
  }
}

/** 最近 3 秒里主控改过这一方的时间（改时间引起的复活不出声） */
function manualTime(events: readonly Emitted[], side: Side, now: number): boolean {
  for (let i = events.length - 1, n = 0; i >= 0 && n < 64; i--, n++) {
    const e = events[i];
    if (e.side === side && (e.type === 'setRemaining' || (e.type === 'revive' && e.manual)) && Math.abs(now - e.at) < 3000) return true;
  }
  return false;
}

/* ================================================================== 对外 */

export interface Sound {
  readonly set: SetId;
  /** 在点按 / 按键的回调里调：建 AudioContext 并恢复。之前什么都不响 */
  unlock(): void;
  /** AudioContext 已经在跑 */
  ready(): boolean;
  /** 直接放一个音效（试听页用）。delay 秒后响；arg 见 CueArg */
  play(cue: Cue, delay?: number, arg?: CueArg): void;
  /** 看一串事件，只播新鲜、没播过的 */
  take(events: readonly Emitted[], now: number): void;
  /** 收到一份 Feed（full 也行：旧事件不播）。读秒每一秒、告急、复活要靠 frame */
  handleFeed(feed: Feed, now: number): void;
  /** 每帧调一次：state 是这一帧推进到 now 的状态，events 是这一帧的事件表（Model.timeline） */
  frame(now: number, state: State, events?: readonly Emitted[]): void;
  setSet(set: SetId): void;
  /** 0 到 1 */
  setVolume(v: number): void;
  /** 来票声（默认开） */
  setVotes(on: boolean): void;
  /** 马上静音：还在响的、排好还没响的都断掉 */
  stop(): void;
  /** 每排一个音效就回调一次（调试用：看大屏到底响了什么） */
  onCue?: (cue: Cue, delay: number, arg?: CueArg) => void;
}

export interface SoundOptions {
  /** 0 到 1，默认 0.8 */
  volume?: number;
  /** 来票声，默认开 */
  votes?: boolean;
}

export function createSound(set0: SetId, opts: SoundOptions = {}): Sound {
  let set = set0;
  let volume = clamp01(opts.volume ?? DEFAULT_VOLUME, DEFAULT_VOLUME);
  let votes = opts.votes ?? true;
  /** 过线票数、格数上限（来票的音高按它们排）：每帧从状态里取 */
  const lim = { thr: 11, max: 30 };
  let ac: AudioContext | null = null;
  let bus: { input: AudioNode; vol: GainNode } | null = null;
  let chain: Chain | null = null;
  let wave: PeriodicWave | null = null;
  let failed = false;

  /** 播过（或解锁前丢掉）的事件 */
  let played: { id: string; at: number }[] = [];
  /** 推出来的三样：上一帧读秒还剩几秒、各方是否告急、是否倒地（undefined = 还没看过，第一帧不响） */
  let graceSec: number | null = null;
  const low: Partial<Record<Side, boolean>> = {};
  const down: Partial<Record<Side, boolean>> = {};

  function ensure(): AudioContext | null {
    if (ac || failed) return ac;
    const W = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
    const C = W.AudioContext ?? W.webkitAudioContext;
    if (!C) {
      failed = true;
      return null;
    }
    try {
      ac = new C();
    } catch {
      failed = true;
      return null;
    }
    bus = master(ac, ac.destination);
    bus.vol.gain.value = gainOf(volume);
    chain = makeChain(ac, bus.input, set);
    wave = softWave(ac);
    return ac;
  }

  function renew() {
    if (!ac || !bus) return;
    if (chain) {
      chain.input.disconnect();
      chain.conv.disconnect();
    }
    chain = makeChain(ac, bus.input, set);
  }

  function unlock() {
    // iOS 17 起：当成「播放」，不受静音开关影响（试听页在手机上听）
    const nav = navigator as Navigator & { audioSession?: { type: string } };
    try {
      if (nav.audioSession && nav.audioSession.type !== 'playback') nav.audioSession.type = 'playback';
    } catch {
      /* 不支持就算了 */
    }
    const c = ensure();
    if (c && c.state !== 'running') void c.resume().catch(() => {});
  }

  const ready = () => !!ac && ac.state === 'running';

  function play(cue: Cue, delay = 0, arg: CueArg = {}) {
    const c = ensure();
    if (!c || !chain || !wave) return;
    BANKS[set][cue]({ ac: c, dry: chain.input, wet: chain.send, wave }, c.currentTime + 0.015 + Math.max(0, delay), arg);
    api.onCue?.(cue, delay, arg);
  }

  function take(events: readonly Emitted[], now: number) {
    if (played.length > 48) played = played.filter((p) => p.at > now - 5000);
    const fresh: Emitted[] = [];
    // 事件大体按时刻排（收到的在前，本机预知的接在后面）：从后往前看，旧到一定程度就停
    for (let i = events.length - 1, n = 0; i >= 0 && n < 400; i--, n++) {
      const e = events[i];
      const age = now - e.at;
      if (age > FRESH + 10_000) break;
      if (age <= FRESH && age >= -AHEAD) fresh.push(e);
    }
    if (!fresh.length) return;
    fresh.reverse();
    const live = ready();
    for (const e of fresh) {
      const id = identity(e);
      if (played.some((p) => p.id === id && Math.abs(p.at - e.at) < SAME)) continue;
      played.push({ id, at: e.at });
      if (!live) continue;
      const r = cueOf(e, fresh, votes, lim);
      if (r) play(r[0], Math.max(0, (e.at - now) / 1000) + r[1], r[2]);
    }
  }

  function setLimits(s: State) {
    lim.thr = currentThreshold(s);
    lim.max = s.params.maxCells;
  }

  function frame(now: number, s: State, events?: readonly Emitted[]) {
    setLimits(s);
    if (events) take(events, now);
    const live = ready();

    // 读秒：剩 4、3、2 秒各一下，最后 1 秒换一个音；归零时是「失败」
    const gr = s.phase === 'PLAY' ? graceRemaining(s) : null;
    if (gr === null) graceSec = null;
    else {
      const sec = Math.ceil(gr / 1000 - 1e-6);
      if (graceSec !== null && sec < graceSec && sec >= 1 && !s.paused && live) play(sec === 1 ? 'graceLast' : 'graceTick');
      graceSec = sec;
    }

    for (const side of SIDES) {
      // 时间告急：发言方的时间正在走、跌破阈值的那一下（改时间改到阈值以下不响）
      const l = isLowTime(s, side);
      if (low[side] === false && l && s.phase === 'PLAY' && s.speaker === side && !s.paused && live) play('lowTime');
      low[side] = l;
      // 复活：奖励时间里倒地方被回血（主控改时间的复活不响）
      const d = isDown(s, side) && s.phase !== 'LOBBY';
      if (down[side] === true && !d && s.phase === 'BONUS' && live && !(events && manualTime(events, side, now))) play('revive');
      down[side] = d;
    }
  }

  const api: Sound = {
    get set() {
      return set;
    },
    unlock,
    ready,
    play,
    take,
    handleFeed: (feed, now) => {
      setLimits(feed.state);
      take(feed.events, now);
    },
    frame,
    setSet(next) {
      if (next === set) return;
      set = next;
      renew();
    },
    setVolume(v) {
      volume = clamp01(v, volume);
      if (ac && bus) bus.vol.gain.setTargetAtTime(gainOf(volume), ac.currentTime, 0.015);
    },
    setVotes(on) {
      votes = on;
    },
    stop: renew,
  };
  return api;
}

/**
 * 大屏用。默认 a、来票声开着（站主 2026-11-29 选的）；?sound=off 不出声（返回 null）；?sound=b / c 换一套。
 * &votes=0 关来票声，&vol=0 到 100。
 * 顺手挂上解锁：第一次点按 / 按键时建 AudioContext（之后每次点按都顺便恢复一下，被系统挂起时用得上）。
 */
export function soundFromQuery(q: URLSearchParams): Sound | null {
  const raw = (q.get('sound') ?? '').trim().toLowerCase();
  if (raw === 'off' || raw === '0' || raw === 'none') return null;
  const id: SetId = isSetId(raw) ? raw : 'a';
  const vol = q.get('vol');
  const sound = createSound(id, {
    volume: vol === null || vol.trim() === '' ? undefined : Number(vol) / 100,
    votes: q.get('votes') !== '0',
  });
  const go = () => {
    if (!sound.ready()) sound.unlock();
  };
  for (const type of ['pointerdown', 'keydown', 'touchend']) addEventListener(type, go, { capture: true, passive: true });
  return sound;
}
