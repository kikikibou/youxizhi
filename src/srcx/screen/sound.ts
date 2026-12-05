/**
 * 大屏音效（试听页是 /srcx/sounds.html）。全部用 WebAudio 现场合成，不带音频文件。
 *
 * - 三套：a 舱内提示（软槌敲木琴，暖一点、长一点的混响 + 左右来回的回声）、b 仪表蜂鸣（干净、短促的滤波方波）、c 和弦（暖一些的叠音，大事件是一个短和弦）。
 *   站主 2026-11-29 选了 a，并要求来票「更多一点、有情绪」：a 的来票是三个音往上走的小琶音，一票比一票高，越接近过线越亮、越厚（见 voteA）；
 *   大事件也跟着往上做了一步：一小句旋律 + 铺底的持续音 + 尾巴上的亮音，不再是单个和弦。
 *   同一天站主又说「后面有点尖、有点干、像 MIDI」：a 改成软槌的木琴声（mallet），整体压低（来票最高 B5，2.5 kHz 以上几乎没有），
 *   空间换成暖一点的长混响 + 乒乓回声，铺底换成三只略微走开的声部（swell）。抽题时跟着辩题屏的滚轮「嗒嗒」（reelTicks）。
 *   b、c 只留着对比，没跟着改。
 * - 大屏默认用 a、来票声开着（soundFromQuery）。?sound=off 不出声；?sound=b / c 换一套对比；
 *   &votes=0 关掉来票声；&vol=0 到 100 是音量（默认 80）。
 * - 浏览器不许网页自己出声：第一次点按 / 按键（主控按 F 全屏、双击）时才建 AudioContext。解锁之前的事件直接丢掉，不攒着补播。
 * - 基音都在 250 到 2000 Hz 一带（a 的来票、续引信不过 1 kHz），总线上再高通 280 Hz、低通 4.5 kHz、轻压缩：笔记本喇叭和礼堂音箱都放得出来，没有低频轰鸣，也不刺耳。
 *
 * 事件怎么变成声音（frame，每帧调一次）：
 * - 引擎发出的事件（收到的 + 本机预知的到点事件，就是 Model.timeline，和动效用的是同一份）里只播「离现在 1.5 秒以内」的，
 *   按「类型 + 哪一方 / 哪个座位 + 票数」去重：本机预知的和后来收到的是同一件事，时刻一样（最多差一点浮点误差）。
 *   重连时补发的两分钟旧事件因此一个都不会播。
 * - 四样没有对应事件的，按每一帧的状态推出来：读秒的每一秒（跟着 graceElapsed 走：暂停就停，复活 / 失败 / 换阶段就没了）、
 *   时间告急（发言方的时间跌破 lowTimeSeconds 那一下）、复活（奖励时间里倒地方的剩余时间回复：引擎 revive 事件的时刻不准，和画面一样看「倒地 → 有时间」这一下）、
 *   最后 5 秒倒数（发言方的时间真的在走、往下跨过 5、4、3、2、1 秒时各一下，见 frame）。
 * - 主控手动兜底（改时间引起的倒地 / 复活 / 跨过的倒数秒、减票、撤销）不出声，跟画面不播动效一致。回票、换人发言不出声。
 */

import { currentThreshold, graceRemaining, isDown, isLowTime, type Emitted, type Side, type State } from '../engine/index.ts';
import type { Feed } from '../transport/host.ts';
import { ROLL_MS } from './reel.ts';

export type SetId = 'a' | 'b' | 'c';
export const SET_IDS: readonly SetId[] = ['a', 'b', 'c'];
export const isSetId = (x: string): x is SetId => (SET_IDS as readonly string[]).includes(x);

/** 音效。不等于引擎事件：过关分普通 / 完美，来票分闯关 / 奖励时间，读秒每一秒、告急、复活、倒数是推出来的 */
export type Cue =
  | 'matchStart'
  | 'draw'
  | 'topicStart'
  | 'skip'
  | 'pause'
  | 'resume'
  | 'vote'
  | 'fuse'
  /** 观众票（方案第 11 节）：闯关阶段 / 奖励时间。和评委的来票、续引信同一个和声，前面多一阵台下的「噼噼啪啪」 */
  | 'audVote'
  | 'audFuse'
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
  | 'lowTime'
  | 'countdown'
  | 'countdownLast'
  /** 随机事件（方案第 12.2 节）：警报、揭晓（按类别：危机 / 机遇 / 挑战）、限时挑战成功 / 失败、解除（锁解开、时间到） */
  | 'evAlarm'
  | 'evCrisis'
  | 'evChance'
  | 'evChallenge'
  | 'evSuccess'
  | 'evFail'
  | 'evUnlock';

/** 音效的参数。来票：k = 这是第几票，n = 过线票数；续引信：k = 现在几格，n = 格数上限；倒数：k = 还剩几秒，n = 从几秒开始倒数。别的音效不用 */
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
/** 跳题以后大屏先亮多久「正方跳题」再滚出新题（秒，render-console.ts 的 topicTarget） */
const SKIP_HOLD = 1.5;
const SIDES: readonly Side[] = ['pro', 'con'];
const DEFAULT_VOLUME = 0.8;

/** 倒数：发言方的时间走到最后这么多秒，每跨过一秒响一下 */
const COUNT_FROM = 5;
/**
 * 这一帧的时间比上一帧少的量，超过「两帧之间过去的时间 + 这么多」就当成是跳过去的（主控改时间），不倒数（毫秒）。
 * 留的余量给网络延迟（换人发言的消息晚到一点，时间会一下子少一截）和校钟
 */
const JUMP_SLACK = 500;
/** 跨过那一秒已经这么久了就不补响（标签页在后台、卡了一下）（毫秒） */
const LATE = 400;
/** 响过某一秒以后，时间回升到那一秒之上这么多，才能重新倒数（毫秒）：免得校钟的小抖动把同一秒响两遍 */
const REARM = 300;

/* ================================================================== 合成 */

interface Out {
  ac: BaseAudioContext;
  /** 干声 */
  dry: AudioNode;
  /** 送混响 */
  wet: AudioNode;
  /** 送乒乓回声（只有 a 有；没有就是 null） */
  echo: AudioNode | null;
  /** b 组用的软方波 */
  wave: PeriodicWave;
}

const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);
const clampN = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
/** -1 到 1 之间的随机数（人手敲的那点不齐） */
const jitter = () => Math.random() * 2 - 1;

// 音名（MIDI 号），D 大调一带。总线高通 280 Hz：B3、D4 的基音会弱一点，靠槌音的 4 倍音听出来
const B3 = 59;
const D4 = 62;
const E4 = 64;
const Fs4 = 66;
const G4 = 67;
const A4 = 69;
const B4 = 71;
const Cs5 = 73;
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

/** 接到干声和混响；echo = 也送乒乓回声（这一套有的话） */
function send(o: Out, n: AudioNode, echo = false) {
  n.connect(o.dry);
  n.connect(o.wet);
  if (echo && o.echo) n.connect(o.echo);
}

/** 摆到左右哪边（-1 到 1）；浏览器不支持就不摆。返回接下去的那个节点 */
function panned(ctx: BaseAudioContext, n: AudioNode, pan: number): AudioNode {
  const ac = ctx as BaseAudioContext & { createStereoPanner?: () => StereoPannerNode };
  if (!ac.createStereoPanner) return n;
  const sp = ac.createStereoPanner();
  sp.pan.value = clampN(pan, -1, 1);
  n.connect(sp);
  return sp;
}

/** 一小段白噪声（每个 AudioContext 共用一份）：槌头、嗖 */
const NOISE = new WeakMap<BaseAudioContext, AudioBuffer>();
function noise(ac: BaseAudioContext): AudioBuffer {
  let b = NOISE.get(ac);
  if (!b) {
    b = ac.createBuffer(1, Math.ceil(ac.sampleRate * 0.5), ac.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    NOISE.set(ac, b);
  }
  return b;
}

/**
 * a 组的声音：软槌敲木琴 / 马林巴。泛音（倍数、响度、衰减比例）：基音，一点二倍音（共鸣管的暖），
 * 调准的 4 倍音（木琴的「木」味），很快散掉的 10 倍音。高泛音按频率往下压（softTop），2.5 kHz 以上几乎没有，
 * 所以高音区也不尖；越往高越接近一个圆的正弦，靠槌头那一下和后面的空间听出是「敲」的。
 */
const MALLET: readonly [number, number, number][] = [
  [1, 1, 1],
  [2, 0.06, 0.5],
  [4, 0.3, 0.3],
  [9.9, 0.07, 0.1],
];
/** 泛音过 2 kHz 往下压：2 kHz 剩一半，2.5 kHz 剩 0.3，4 kHz 剩 6% */
const softTop = (f: number) => 1 / (1 + (f / 2000) ** 4);

/**
 * 敲一个音。g 响度，len 长度（秒，和以前的钟声差不多的意思：越大尾巴越长；高音自然短一点），
 * hard = 槌有多硬（0 到 1：越硬，4 倍音和槌头声越多；倒数用硬的，铺底的亮点用 0），echo = 送不送回声。
 * 每个音有一点不齐：音高 ±4 音分、轻重 ±6%、晚 0 到 4 毫秒；左右按音高摆开一点（低的偏左、高的偏右，像站在琴前面听）。
 */
function mallet(o: Out, t: number, m: number, g: number, len: number, hard = 0.5, echo = true) {
  const ac = o.ac;
  const t0 = t + Math.random() * 0.004;
  const f = hz(m) * 2 ** ((jitter() * 4) / 1200);
  const gg = g * (1 + jitter() * 0.06);
  const life = len * clampN(1.2 - (m - 74) / 40, 0.75, 1.45);
  const sum = ac.createGain();
  let end = t0;
  for (const [r, a, d] of MALLET) {
    const fr = f * r;
    const amp = r === 1 ? 1 : a * softTop(fr) * (r === 4 ? 0.55 + 0.9 * hard : r > 4 ? hard : 1);
    if (amp < 0.003 || fr > 6000) continue;
    const osc = ac.createOscillator();
    // 敲下去的一瞬间略高一点，二十几毫秒落到准音（木头被敲的那点「活」）
    osc.frequency.setValueAtTime(fr * 1.005, t0);
    osc.frequency.exponentialRampToValueAtTime(fr, t0 + 0.025);
    const v = ac.createGain();
    end = Math.max(end, env(v.gain, t0, gg * amp, 0.004, (life * d) / 5));
    osc.connect(v).connect(sum);
    osc.start(t0);
    osc.stop(end);
  }
  // 槌头碰到木头：十来毫秒的噪声，带通在基音两倍附近（不过 1.8 kHz），再低通一道，不出 2.5 kHz
  if (hard > 0) {
    const src = ac.createBufferSource();
    src.buffer = noise(ac);
    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = Math.min(1800, f * 2);
    bp.Q.value = 1.2;
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2400;
    const v = ac.createGain();
    env(v.gain, t0, gg * 0.5 * hard, 0.0008, 0.006);
    src.connect(bp).connect(lp).connect(v).connect(sum);
    src.start(t0, Math.random() * 0.4, 0.06);
  }
  send(o, panned(ac, sum, clampN((m - 76) / 28, -0.4, 0.4) + jitter() * 0.05), echo);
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

/** 一小段带通噪声，中心频率从 f0 扫到 f1：光从评委的票位沿光导跑向票数条的那一下「嗖」（a 组都压在 2.2 kHz 以下，不嘶） */
function swish(o: Out, t: number, f0: number, f1: number, dur: number, g: number) {
  const ac = o.ac;
  const src = ac.createBufferSource();
  src.buffer = noise(ac);
  const bp = ac.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = 4;
  bp.frequency.setValueAtTime(f0, t);
  bp.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const v = ac.createGain();
  v.gain.setValueAtTime(0, t);
  v.gain.linearRampToValueAtTime(g, t + dur * 0.85);
  v.gain.linearRampToValueAtTime(0, t + dur + 0.05);
  src.connect(bp).connect(v);
  send(o, v);
  src.start(t, Math.random() * 0.3, dur + 0.06);
}

/** 光从票位跑到票数条要 110 毫秒（layout.ts 的 ARR）：槌音在光落地、格子亮起的那一刻响 */
const LAND = 0.11;

/* ---- a 组的几样小零件 ---- */

/** 一串槌音：ms 依次相隔 gap 秒敲；g 是每个音的响度（一个数 = 都一样） */
function arp(o: Out, t: number, ms: readonly number[], g: number | readonly number[], len: number, gap: number, hard = 0.5) {
  ms.forEach((m, i) => mallet(o, t + i * gap, m, typeof g === 'number' ? g : g[i], len, hard));
}

/**
 * a 组的铺底：三只差几个音分的声部（两只正弦分在左右，中间一只柔一点的三角波过低通），慢慢拍动、慢起音、长衰减。
 * 给大事件加厚度和「流动」感，自己听不出音头；只送混响，不送回声。总线高通 280 Hz，所以厚度靠 D4 到 A5 这一段的中音。
 * trem（0 到 1）= 像颤音琴的马达那样轻轻一抖一抖（差一票悬着的那一下用）
 */
function swell(o: Out, t: number, m: number, g: number, len: number, atk = 0.08, trem = 0) {
  const ac = o.ac;
  const f = hz(m);
  const v = ac.createGain();
  const end = env(v.gain, t, g, atk, len / 5);
  let out: AudioNode = v;
  if (trem > 0) {
    const tg = ac.createGain();
    tg.gain.value = 1 - trem / 2;
    const lfo = ac.createOscillator();
    lfo.frequency.value = 5.2;
    const depth = ac.createGain();
    depth.gain.value = trem / 2;
    lfo.connect(depth).connect(tg.gain);
    lfo.start(t);
    lfo.stop(end);
    v.connect(tg);
    out = tg;
  }
  const lp = ac.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = Math.min(1800, f * 2.5);
  lp.Q.value = 0.3;
  lp.connect(v);
  const voices: readonly [number, OscillatorType, number, number][] = [
    [-7, 'sine', 0.45, -0.35],
    [7, 'sine', 0.45, 0.35],
    [0, 'triangle', 0.3, 0],
  ];
  for (const [det, type, a, pan] of voices) {
    const osc = ac.createOscillator();
    osc.type = type;
    osc.frequency.value = f;
    osc.detune.value = det + jitter() * 2;
    const k = ac.createGain();
    k.gain.value = a;
    osc.connect(k);
    if (type === 'triangle') k.connect(lp);
    else panned(ac, k, pan).connect(v);
    osc.start(t);
    osc.stop(end);
  }
  send(o, out);
}

/** 尾巴上的一点亮光：几个很轻、很软的高音（槌是软的，几乎只剩基音），一个接一个，一个比一个轻 */
function glint(o: Out, t: number, ms: readonly number[], g: number, gap = 0.09) {
  ms.forEach((m, i) => mallet(o, t + i * gap, m, g * (1 - 0.15 * i), 0.9, 0));
}

/* ---- a 的来票 ---- */

/**
 * 来票的小琶音（第 1 票到差两票）：三个音往上走，最上面那个音一票比一票高：G4 → A5（默认 11 票过线时一票一级、不重复）。
 * 底下的和声跟着走：G – D – G – A – D – A – Bm – G – D（D 大调的 IV I IV V I V vi IV I），像一句一直往上爬的旋律。
 * 音高按「第几票 / 过线票数」排：评委多了、过线票数大了，只是每一级之间的票多一些，最高还是这一格（差一票是 B5），不会被推得更高。
 */
const VOTE_FIG: readonly (readonly [number, number, number])[] = [
  [B3, D4, G4],
  [D4, Fs4, A4],
  [D4, G4, B4],
  [E4, A4, Cs5],
  [Fs4, A4, D5],
  [A4, Cs5, E5],
  [B4, D5, Fs5],
  [B4, D5, G5],
  [D5, Fs5, A5],
];
/** 各级和声的根音（铺底用），和 VOTE_FIG 一一对应 */
const VOTE_ROOT = [G4, D4, G4, A4, D4, A4, B4, G4, D5];
/** 差一票：C#5、G5、B5 往上，底下垫 A4 —— A 的属九（3、7、9 音），悬着不落地。过线从 D 起：C#→D、G→F#、B→A，正好接回 D 大调 */
const VOTE_HANG = [Cs5, G5, B5] as const;

/**
 * a 的来票（闯关阶段）。这是比赛里有情绪的时刻：评委一票一票把双方往过线推，声音跟着一级一级往上走，但比过线轻（辩手正在说话）。
 * - 光跑过去时一声轻轻的「嗖」，落地时三个音的小琶音（前两个轻、最上面的最响），整个手势 0.2 到 0.3 秒；
 * - 越接近过线：音越高、琶音越快一点、槌越硬（木头味更足，2.5 kHz 以上照样压着）、尾巴越长，铺底越厚（过半以后多一个五度）；
 * - 只差一票时：停在 A 的属九上，再轻轻挂两个音（E5、A4），底下的 A4 像颤音琴那样一抖一抖，悬在那里，等过线把它落回 D 大调。
 */
function voteA(o: Out, t: number, x: CueArg) {
  const n = Math.max(3, x.n ?? 11);
  const k = clampN(x.k ?? 1, 1, n - 1);
  /** 0 = 第一票，1 = 差一票 */
  const p = (k - 1) / (n - 2);
  const hang = k === n - 1;
  const i = n > 3 ? Math.min(VOTE_FIG.length - 1, Math.round(((k - 1) / (n - 3)) * (VOTE_FIG.length - 1))) : 0;
  const fig = hang ? VOTE_HANG : VOTE_FIG[i];
  const root = hang ? A4 : VOTE_ROOT[i];
  const land = t + LAND;
  const gap = 0.09 - 0.02 * p;
  const g = 0.115 + 0.097 * p;
  const hard = 0.3 + 0.5 * p;
  swish(o, t, 600, 1500 + 700 * p, LAND, 0.04 + 0.03 * p);
  mallet(o, land, fig[0], g * 0.55, 0.55 + 0.4 * p, hard * 0.7);
  mallet(o, land + gap, fig[1], g * 0.72, 0.65 + 0.5 * p, hard * 0.85);
  mallet(o, land + 2 * gap, fig[2], g, 0.9 + 0.9 * p, hard);
  swell(o, land, root, 0.01 + 0.026 * p, 0.7 + 1.0 * p, 0.04, hang ? 0.45 : 0);
  if (p >= 0.5) swell(o, land + 0.03, root + 7, 0.018 * p, 0.6 + 0.9 * p, 0.06);
  if (hang) {
    const end = land + 2 * gap;
    mallet(o, end + 0.18, E5, 0.06, 1.8, 0.2);
    mallet(o, end + 0.24, A4, 0.055, 2.0, 0.2);
  }
}

/**
 * a 的续引信（奖励时间里来票，引信加一格）：也是三个音往上的小琶音，和声一直在 D 大调的主和弦附近（过线以后就是「到家了」），
 * 最上面那个音随引信变满往上走（D5 → A5），越满越亮越厚。正好续到满格时，再轻轻扬到 B5（和来票一样，最高不过 B5），D 大调铺开，尾巴上闪一串软的亮音。
 */
const FUSE_FIG: readonly (readonly [number, number, number])[] = [
  [Fs4, A4, D5],
  [A4, Cs5, E5],
  [A4, D5, Fs5],
  [B4, D5, G5],
  [D5, Fs5, A5],
];
function fuseA(o: Out, t: number, x: CueArg) {
  const n = Math.max(2, x.n ?? 30);
  const k = clampN(x.k ?? 12, 1, n);
  const p = (k - 1) / (n - 1);
  const fig = FUSE_FIG[Math.round(p * (FUSE_FIG.length - 1))];
  const land = t + LAND;
  const gap = 0.07;
  const g = 0.14 + 0.055 * p;
  const hard = 0.35 + 0.4 * p;
  swish(o, t, 500, 1400 + 600 * p, LAND, 0.04);
  mallet(o, land, fig[0], g * 0.55, 0.5, hard * 0.7);
  mallet(o, land + gap, fig[1], g * 0.72, 0.65, hard * 0.85);
  mallet(o, land + 2 * gap, fig[2], g, 0.95 + 0.5 * p, hard);
  swell(o, land, D5, 0.014 + 0.024 * p, 0.8 + 0.6 * p, 0.04);
  if (k >= n) {
    const end = land + 2 * gap;
    mallet(o, end + gap, B5, 0.1, 1.5, 0.3);
    swell(o, end, Fs5, 0.03, 1.9, 0.1);
    swell(o, end + 0.05, A4, 0.03, 1.9, 0.14);
    glint(o, end + 0.3, [A5, B5, A5, Fs5], 0.045, 0.08);
  }
}

/* ---- a 的观众票 ---- */

/**
 * 台下的一阵：五六个很轻、很软、几乎同时的音（像很多只手一起拍了一下），不送回声，最高 E5。
 * 观众票 = 这一阵 + 和评委同一个和声的来票 / 续引信（落在同一级上，听得出是同一件事，又听得出是台下来的）。
 */
function patter(o: Out, t: number, g: number) {
  const ms = [Fs4, A4, B4, D5, A4, E5];
  ms.forEach((m, i) => mallet(o, t + i * 0.026 + Math.random() * 0.012, m, g * (0.55 + 0.45 * Math.random()), 0.45, 0.12, false));
}
const audVoteA = (o: Out, t: number, x: CueArg) => {
  patter(o, t, 0.05);
  voteA(o, t + 0.05, x);
};
const audFuseA = (o: Out, t: number, x: CueArg) => {
  patter(o, t, 0.05);
  fuseA(o, t + 0.05, x);
};

/* ---- a 的抽题滚轮 ---- */

/**
 * 抽题时辩题屏像老虎机滚一下（reel.ts）：ROLL_MS（1.3 秒）里滚过 14 张题卡，位置 e(k) = 1 - (1-k)^3.4（再加一点回弹），先快后慢。
 * 每过一张卡一下很轻的木头「嗒」，时刻和画面一样算（floor(e × 14) 每加 1 就是过了一张）；停住时一声小小的落定。
 * reel.ts 的缓动、卡数改了，这里要跟着改
 */
const REEL_CARDS = 14;
/** 每过一张卡的时刻（秒，从开始滚算起）：先是 30 毫秒一下，越来越稀，最后一张在 0.93 秒左右 */
const REEL_TICKS: readonly number[] = (() => {
  const e = (k: number) => (k < 1 ? 1 - (1 - k) ** 3.4 + 0.035 * Math.sin(Math.PI * k) * k * k : 1);
  const out: number[] = [];
  let c = 0;
  for (let ms = 0; ms <= ROLL_MS; ms += 0.5) {
    const now = Math.floor(e(ms / ROLL_MS) * REEL_CARDS + 1e-9);
    for (; c < now; c++) out.push(ms / 1000);
  }
  return out;
})();
/** 滚轮的「嗒嗒嗒」：硬槌、极短、不带回声；后面越来越稀的几下稍微清楚一点 */
function reelTicks(o: Out, t: number, g = 1) {
  REEL_TICKS.forEach((at, i) => {
    const u = i / Math.max(1, REEL_TICKS.length - 1);
    mallet(o, t + at, E5, (0.022 + 0.026 * u) * g, 0.05 + 0.05 * u, 1, false);
  });
}
/** 滚轮停住的时刻（秒） */
const REEL_STOP = ROLL_MS / 1000;

type Bank = Record<Cue, (o: Out, t: number, x: CueArg) => void>;

/** 整个音效一起调响 / 调轻：在干声、混响、回声的入口前各加一道增益 */
function scaled(o: Out, x: number): Out {
  const via = (n: AudioNode) => {
    const g = o.ac.createGain();
    g.gain.value = x;
    g.connect(n);
    return g;
  };
  return { ...o, dry: via(o.dry), wet: via(o.wet), echo: o.echo ? via(o.echo) : null };
}
/** 给一套音效里的几个乘上响度系数 */
function trimmed(bank: Bank, trim: Partial<Record<Cue, number>>): Bank {
  const out: Bank = { ...bank };
  for (const cue of Object.keys(trim) as Cue[]) {
    const fn = bank[cue];
    const x = trim[cue] ?? 1;
    out[cue] = (o, t, a) => fn(scaled(o, x), t, a);
  }
  return out;
}

/**
 * 随机事件（方案第 12.2 节）的音效，a 套：同样是软槌 + 铺底，最高 B5（不比来票尖）。
 * - 警报：B5 / F#5 两个音来回敲 2 秒（正好是警报的长度），每下都干、不带回声，底下 E5 / B4 垫着，铺底一抖一抖——像舱里的告警，但不刺耳；
 * - 揭晓：危机往下走（e 小调 B5 → G5 → E5，底下 E4、B3），机遇往上走（D 大调 D5 → F#5 → A5 → B5），挑战停在一个悬着的挂留和弦上（A4 → D5 → E5 → A5）；
 * - 挑战成功是一小句 D 大调落定，失败是 d 小调往下一沉；解除（锁开了、时间到）是两下很轻的 A5 → D5，像松开一个卡扣。
 */
const F5 = 77;
const EV_A: Pick<Bank, 'evAlarm' | 'evCrisis' | 'evChance' | 'evChallenge' | 'evSuccess' | 'evFail' | 'evUnlock'> = {
  evAlarm: (o, t) => {
    for (let i = 0; i < 8; i++) {
      const at = t + i * 0.25;
      const hi = i % 2 === 0;
      mallet(o, at, hi ? B5 : Fs5, hi ? 0.2 : 0.16, 0.32, 0.8, false);
      mallet(o, at, hi ? E5 : B4, 0.08, 0.3, 0.6, false);
    }
    swell(o, t, B4, 0.03, 2.1, 0.04, 0.7);
    swell(o, t + 0.02, E4, 0.026, 2.1, 0.06, 0.7);
  },
  evCrisis: (o, t) => {
    swish(o, t, 1800, 480, 0.24, 0.045);
    arp(o, t + 0.05, [B5, G5, E5], [0.2, 0.2, 0.24], 1.4, 0.13, 0.6);
    mallet(o, t + 0.31, E4, 0.2, 1.8, 0.5);
    mallet(o, t + 0.31, B3, 0.15, 1.8, 0.5);
    swell(o, t + 0.31, E5, 0.04, 2.0, 0.06);
    swell(o, t + 0.35, B4, 0.035, 2.0, 0.1);
  },
  evChance: (o, t) => {
    swish(o, t, 500, 1900, 0.2, 0.04);
    arp(o, t + 0.05, [D5, Fs5, A5, B5], [0.17, 0.18, 0.19, 0.2], 1.5, 0.09, 0.55);
    mallet(o, t + 0.05, D4, 0.14, 1.6, 0.45);
    swell(o, t + 0.1, D5, 0.04, 2.0, 0.1);
    swell(o, t + 0.16, A4, 0.032, 2.0, 0.16);
    glint(o, t + 0.5, [B5, A5], 0.035, 0.1);
  },
  evChallenge: (o, t) => {
    swish(o, t, 700, 1600, 0.18, 0.04);
    arp(o, t + 0.05, [A4, D5, E5, A5], [0.15, 0.16, 0.18, 0.2], 1.6, 0.1, 0.6);
    mallet(o, t + 0.05, D4, 0.13, 1.8, 0.45);
    swell(o, t + 0.1, E5, 0.04, 2.2, 0.08, 0.45);
    swell(o, t + 0.15, A4, 0.03, 2.2, 0.12);
  },
  evSuccess: (o, t) => {
    arp(o, t, [D5, Fs5, A5], [0.18, 0.19, 0.2], 1.4, 0.08, 0.6);
    mallet(o, t + 0.26, B5, 0.19, 1.4, 0.5);
    mallet(o, t + 0.26, D4, 0.15, 1.8, 0.5);
    swell(o, t + 0.26, D5, 0.045, 2.2, 0.08);
    swell(o, t + 0.3, A4, 0.035, 2.2, 0.12);
    glint(o, t + 0.6, [B5, A5], 0.035, 0.1);
  },
  evFail: (o, t) => {
    swish(o, t, 1600, 450, 0.26, 0.04);
    mallet(o, t, A5, 0.2, 0.9, 0.5);
    mallet(o, t + 0.2, F5, 0.2, 1.0, 0.5);
    mallet(o, t + 0.4, D5, 0.22, 1.6, 0.5);
    mallet(o, t + 0.42, A4, 0.12, 1.5, 0.4);
    mallet(o, t + 0.42, D4, 0.15, 1.7, 0.5);
    swell(o, t + 0.4, D5, 0.04, 1.9, 0.05);
    swell(o, t + 0.45, A4, 0.025, 1.8, 0.1);
  },
  evUnlock: (o, t) => {
    mallet(o, t, A5, 0.12, 0.45, 0.6);
    mallet(o, t + 0.11, D5, 0.13, 0.8, 0.5);
    swell(o, t + 0.11, D5, 0.02, 0.9, 0.04);
  },
};

/**
 * a 舱内提示。声音是软槌敲的木琴（mallet）+ 铺底的持续音（swell）+ 尾巴上的软亮音（glint），放在一个暖一点、长一点的空间里，
 * 再加一点左右来回的回声（makeChain）：克制、流动，不像游戏机，也不像干巴巴的电子音。
 * 来票、续引信最高到 B5（约 990 Hz）；大事件可以短短地、轻轻地到 D6、F#6，A6 只在完美过关、通关的尾巴上闪一下。
 * 响度从高到低：过线、过关、完美过关、通关 ＞ 倒地、失败、复活 ＞ 最后一格 ＞ 来票、倒数 ＞ 告急、读秒、轻提示。
 */
const BANK_A_RAW: Bank = {
  vote: voteA,
  fuse: fuseA,
  audVote: audVoteA,
  audFuse: audFuseA,
  // 过线：嗖地一下点着引信，D 大调的琶音 D5 → F#5 → A5 → D6（接住来票悬着的属九），底下 D4、A4 垫着，铺开 D 大调，尾巴上软软地闪两下
  crossed: (o, t) => {
    swish(o, t, 500, 2000, 0.16, 0.045);
    arp(o, t, [D5, Fs5, A5, D6], [0.25, 0.2, 0.2, 0.16], 1.8, 0.07, 0.6);
    mallet(o, t, D4, 0.2, 1.8, 0.5);
    mallet(o, t + 0.01, A4, 0.13, 1.6, 0.4);
    swell(o, t + 0.04, D5, 0.05, 2.6, 0.1);
    swell(o, t + 0.1, A4, 0.045, 2.6, 0.15);
    swell(o, t + 0.16, Fs5, 0.03, 2.4, 0.2);
    glint(o, t + 0.5, [Fs6, D6], 0.04, 0.1);
  },
  // 最后一格：两下提醒，C#6 和 E5 一起敲（导音，不安定），第二下重一点、长一点；底下 A4 轻轻垫着
  lastCell: (o, t) => {
    mallet(o, t, Cs6, 0.2, 0.6, 0.6);
    mallet(o, t, E5, 0.12, 0.55, 0.5);
    mallet(o, t + 0.24, Cs6, 0.23, 0.85, 0.6);
    mallet(o, t + 0.24, E5, 0.13, 0.8, 0.5);
    swell(o, t, A4, 0.035, 1.1, 0.05);
  },
  // 过关：一个安稳的收束，G 大调 → D 大调（四级到主和弦），D 大调那一下铺开，留一点余音
  cleared: (o, t) => {
    arp(o, t, [G4, B4, D5, G5], [0.12, 0.13, 0.13, 0.17], 1.0, 0.04);
    swell(o, t, G4, 0.04, 0.9, 0.04);
    const t2 = t + 0.32;
    arp(o, t2, [A4, D5, Fs5, A5], [0.17, 0.16, 0.16, 0.22], 2.0, 0.045);
    mallet(o, t2, D4, 0.18, 2.0, 0.5);
    swell(o, t2 + 0.03, D5, 0.05, 2.5, 0.08);
    swell(o, t2 + 0.06, A4, 0.04, 2.3, 0.12);
    glint(o, t2 + 0.45, [D6, A5], 0.04, 0.11);
  },
  // 完美过关：比过关多一步，G → A → D（四级、五级、主和弦），上面的旋律 B5 → C#6 → D6 往上走，最后轻轻扬到 F#6，余音更长、亮音更多
  perfect: (o, t) => {
    arp(o, t, [G4, D5, G5], [0.1, 0.11, 0.12], 0.9, 0.035);
    mallet(o, t + 0.05, B5, 0.16, 1.0);
    swell(o, t, G4, 0.036, 0.8, 0.04);
    arp(o, t + 0.27, [A4, E5, A5], [0.1, 0.11, 0.12], 0.9, 0.035);
    mallet(o, t + 0.32, Cs6, 0.17, 1.0);
    swell(o, t + 0.27, A4, 0.036, 0.8, 0.04);
    const t3 = t + 0.56;
    arp(o, t3, [A4, D5, Fs5, A5], [0.16, 0.15, 0.15, 0.17], 2.4, 0.04);
    mallet(o, t3, D4, 0.18, 2.2, 0.5);
    mallet(o, t3 + 0.06, D6, 0.21, 2.6);
    swell(o, t3, D5, 0.05, 2.9, 0.08);
    swell(o, t3 + 0.05, A4, 0.04, 2.7, 0.12);
    swell(o, t3 + 0.1, Fs5, 0.028, 2.5, 0.2);
    mallet(o, t3 + 0.3, Fs6, 0.07, 1.6, 0.1);
    glint(o, t3 + 0.75, [A6, Fs6, D6, A5], 0.03, 0.1);
  },
  // 通关：一整句，D → G → A → D（主、四、五、主），旋律 A5 → B5 → C#6 → D6 一步一步走回家；
  // 最后 D 大调铺满，轻轻扬到 F#6，再一串软的亮光慢慢落下，余音两三秒
  won: (o, t) => {
    const step = 0.4;
    const chords: readonly (readonly number[])[] = [
      [D4, A4, D5, Fs5],
      [G4, B4, D5, G5],
      [A4, Cs5, E5, A5],
    ];
    const tune = [A5, B5, Cs6];
    const roots = [D5, G4, A4];
    chords.forEach((c, i) => {
      const at = t + i * step;
      arp(o, at, c, [0.13, 0.08, 0.08, 0.08], 1.0, 0.025, 0.4);
      mallet(o, at + 0.04, tune[i], 0.18, 1.1);
      swell(o, at, roots[i], 0.035, 0.9, 0.05);
    });
    const t4 = t + 3 * step + 0.05;
    arp(o, t4, [D4, A4, D5, Fs5, A5], [0.18, 0.12, 0.12, 0.11, 0.11], 2.6, 0.03);
    mallet(o, t4 + 0.04, D6, 0.24, 2.8);
    swell(o, t4, D5, 0.055, 3.1, 0.08);
    swell(o, t4 + 0.05, A4, 0.045, 3.1, 0.14);
    swell(o, t4 + 0.1, Fs5, 0.03, 2.9, 0.22);
    mallet(o, t4 + 0.3, Fs6, 0.07, 1.8, 0.1);
    glint(o, t4 + 0.85, [A6, Fs6, D6, A5], 0.032, 0.13);
  },
  // 失败：往下走的小调，G5 → F#5 → D5 → B4（e 小调落到 b 小调，G 到 F# 是一声叹气），最后 b 小调铺开，慢慢暗下去
  lost: (o, t) => {
    mallet(o, t, G5, 0.2, 1.2, 0.4);
    mallet(o, t + 0.02, E5, 0.1, 1.1, 0.3);
    swell(o, t, E5, 0.032, 0.9, 0.06);
    mallet(o, t + 0.4, Fs5, 0.2, 1.2, 0.4);
    mallet(o, t + 0.42, D5, 0.1, 1.1, 0.3);
    swell(o, t + 0.4, D5, 0.028, 1.0, 0.08);
    mallet(o, t + 0.8, D5, 0.2, 1.3, 0.4);
    const t4 = t + 1.2;
    mallet(o, t4, B4, 0.22, 2.4, 0.4);
    mallet(o, t4, B3, 0.15, 2.4, 0.5);
    mallet(o, t4 + 0.03, D5, 0.09, 2.2, 0.3);
    mallet(o, t4 + 0.06, Fs5, 0.08, 2.2, 0.3);
    swell(o, t4, B4, 0.055, 2.9, 0.1);
    swell(o, t4 + 0.06, Fs5, 0.03, 2.7, 0.18);
    swell(o, t4 + 0.12, D5, 0.028, 2.7, 0.24);
  },
  // 倒地：往下一沉，A5（带 E5）落到 D5（带 A4、D4），顺着一声往下的「嗖」，底下一个空五度铺着，像一处舱段断了电
  down: (o, t) => {
    swish(o, t, 2000, 500, 0.3, 0.045);
    mallet(o, t, A5, 0.22, 0.9, 0.5);
    mallet(o, t, E5, 0.1, 0.8, 0.4);
    mallet(o, t + 0.17, D5, 0.26, 1.4, 0.5);
    mallet(o, t + 0.19, A4, 0.13, 1.3, 0.4);
    mallet(o, t + 0.19, D4, 0.16, 1.5, 0.5);
    swell(o, t + 0.17, D5, 0.045, 1.7, 0.03);
    swell(o, t + 0.2, A4, 0.04, 1.7, 0.06);
  },
  // 复活：和倒地正好反过来，往上的「嗖」，D5 → F#5 → A5 → D6 一路亮起来，底下 D 大调慢慢铺开
  revive: (o, t) => {
    swish(o, t, 500, 2000, 0.25, 0.04);
    arp(o, t, [D5, Fs5, A5], [0.15, 0.16, 0.18], 1.0, 0.09);
    mallet(o, t + 0.27, D6, 0.2, 1.5);
    mallet(o, t, D4, 0.1, 1.4, 0.4);
    swell(o, t + 0.05, D5, 0.035, 1.7, 0.15);
    swell(o, t + 0.1, A4, 0.03, 1.7, 0.2);
    glint(o, t + 0.55, [Fs6, D6], 0.035);
  },
  grace: (o, t) => {
    mallet(o, t, B5, 0.21, 0.6, 0.5);
    mallet(o, t, E6, 0.15, 0.6, 0.4);
  },
  graceTick: (o, t) => mallet(o, t, B5, 0.28, 0.25, 0.3),
  graceLast: (o, t) => mallet(o, t, E6, 0.29, 0.38, 0.4),
  lowTime: (o, t) => {
    mallet(o, t, Fs6, 0.12, 0.28, 0.2);
    mallet(o, t + 0.13, Fs6, 0.12, 0.32, 0.2);
  },
  // 倒数（剩 5、4、3、2 秒）：硬一点的槌，D5 和 A5 一起敲，短、脆、不带回声（读秒是 B5 单音，分得开），剩得越少越响一点
  countdown: (o, t, x) => {
    const u = (5 - clampN(x.k ?? 3, 2, 5)) / 3;
    mallet(o, t, A5, 0.24 + 0.05 * u, 0.42, 1, false);
    mallet(o, t, D5, 0.17 + 0.035 * u, 0.42, 1, false);
  },
  // 倒数最后 1 秒：往上一格（A5 + D6，底下 D5），长一点；下一下就是倒地
  countdownLast: (o, t) => {
    mallet(o, t, D6, 0.27, 0.65, 1, false);
    mallet(o, t, A5, 0.2, 0.6, 1, false);
    mallet(o, t, D5, 0.17, 0.6, 1, false);
  },
  topicStart: (o, t) => mallet(o, t, D6, 0.17, 1.0),
  // 抽题：辩题屏滚一下，每过一张题卡轻轻「嗒」一下、越来越慢；停住时 D5、A5 轻轻落定
  draw: (o, t) => {
    reelTicks(o, t);
    const s = t + REEL_STOP;
    mallet(o, s, D5, 0.09, 0.9, 0.4);
    mallet(o, s + 0.05, A5, 0.08, 1.0, 0.4);
    swell(o, s, D5, 0.016, 1.2, 0.05);
  },
  // 开赛（同时抽出第一题，辩题屏也滚）：按下去先起一层铺底，跟着滚轮「嗒嗒」，停住的那一下才是开赛的三个音 D5 → A5 → E6
  matchStart: (o, t) => {
    swell(o, t, D5, 0.03, 1.6, 0.25);
    swell(o, t + 0.05, A4, 0.026, 1.6, 0.3);
    reelTicks(o, t, 0.9);
    [D5, A5, E6].forEach((m, i) => mallet(o, t + REEL_STOP + i * 0.12, m, 0.16, 1.5));
  },
  skip: (o, t) => {
    mallet(o, t, D6, 0.11, 0.4, 0.4);
    mallet(o, t + 0.1, A5, 0.11, 0.5, 0.4);
  },
  pause: (o, t) => {
    mallet(o, t, B5, 0.09, 0.4, 0.4);
    mallet(o, t + 0.09, Fs5, 0.09, 0.5, 0.4);
  },
  resume: (o, t) => {
    mallet(o, t, Fs5, 0.09, 0.4, 0.4);
    mallet(o, t + 0.09, B5, 0.09, 0.5, 0.4);
  },
  ...EV_A,
};

/** a 的响度微调（renderCue 离线量过）：大事件比最后一票高 3 dB 左右，倒数、告急、轻提示听得清但不抢 */
const BANK_A = trimmed(BANK_A_RAW, {
  crossed: 1.27,
  cleared: 1.2,
  perfect: 1.16,
  won: 1.2,
  lost: 1.12,
  down: 1.05,
  revive: 1.18,
  lastCell: 1.25,
  countdown: 1.4,
  countdownLast: 1.4,
  lowTime: 1.35,
  grace: 1.2,
  graceTick: 1.08,
  graceLast: 1.2,
  topicStart: 1.2,
  skip: 1.2,
  pause: 1.2,
  resume: 1.2,
  evAlarm: 1.2,
  evCrisis: 1.2,
  evChance: 1.2,
  evChallenge: 1.2,
  evSuccess: 1.2,
  evFail: 1.15,
  evUnlock: 1.25,
});

/** b 仪表蜂鸣：音高都在 1 kHz 的整比上（750 / 1000 / 1250 / 1500 / 2000） */
const BANK_B: Bank = {
  vote: (o, t) => beep(o, t, 2000, 0.022, 0.06),
  fuse: (o, t) => beep(o, t, 1500, 0.028, 0.065),
  audVote: (o, t) => {
    beep(o, t, 1500, 0.018, 0.05);
    beep(o, t + 0.07, 2000, 0.022, 0.06);
  },
  audFuse: (o, t) => {
    beep(o, t, 1250, 0.022, 0.055);
    beep(o, t + 0.07, 1500, 0.028, 0.065);
  },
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
  countdown: (o, t) => beep(o, t, 1250, 0.05, 0.13),
  countdownLast: (o, t) => beep(o, t, 2000, 0.09, 0.15),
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
  evAlarm: (o, t) => {
    for (let i = 0; i < 8; i++) beep(o, t + i * 0.25, i % 2 ? 1000 : 1250, 0.18, 0.15);
  },
  evCrisis: (o, t) => [1500, 1250, 1000].forEach((f, i) => beep(o, t + i * 0.12, f, 0.1, 0.17)),
  evChance: (o, t) => [1000, 1250, 1500].forEach((f, i) => beep(o, t + i * 0.1, f, 0.08, 0.17)),
  evChallenge: (o, t) => {
    beep(o, t, 1000, 0.1, 0.16);
    beep(o, t + 0.14, 1500, 0.24, 0.16);
  },
  evSuccess: (o, t) => {
    beep(o, t, 1250, 0.08, 0.18);
    beep(o, t + 0.12, 2000, 0.22, 0.17);
  },
  evFail: (o, t) => {
    beep(o, t, 1000, 0.18, 0.18);
    beep(o, t + 0.24, 750, 0.4, 0.18);
  },
  evUnlock: (o, t) => {
    beep(o, t, 1500, 0.04, 0.08);
    beep(o, t + 0.08, 1000, 0.06, 0.08);
  },
};

/** c 和弦 */
const BANK_C: Bank = {
  vote: (o, t) => pluck(o, t, A5, 0.045, 0.4),
  fuse: (o, t) => pluck(o, t, Fs5, 0.05, 0.45),
  audVote: (o, t) => {
    pluck(o, t, Fs5, 0.03, 0.3);
    pluck(o, t + 0.06, A5, 0.045, 0.4);
  },
  audFuse: (o, t) => {
    pluck(o, t, D5, 0.035, 0.35);
    pluck(o, t + 0.06, Fs5, 0.05, 0.45);
  },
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
  countdown: (o, t) => chord(o, t, [A5, D6], 0.1, 0.3, 0, 0.005),
  countdownLast: (o, t) => chord(o, t, [D6, A6], 0.11, 0.5, 0, 0.005),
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
  evAlarm: (o, t) => {
    for (let i = 0; i < 4; i++) chord(o, t + i * 0.5, [Fs5, B5], 0.09, 0.4, 0, 0.005);
  },
  evCrisis: (o, t) => chord(o, t, [E5, G5, B5], 0.11, 1.6, 0.05),
  evChance: (o, t) => chord(o, t, [D5, Fs5, A5], 0.11, 1.6, 0.04),
  evChallenge: (o, t) => chord(o, t, [D5, E5, A5], 0.11, 1.6, 0.04),
  evSuccess: (o, t) => chord(o, t, [A4, D5, Fs5, A5], 0.12, 2.0, 0.03),
  evFail: (o, t) => chord(o, t, [D5, F5, A5], 0.11, 1.8, 0.06, 0.04),
  evUnlock: (o, t) => {
    pluck(o, t, A5, 0.06, 0.35);
    pluck(o, t + 0.1, D5, 0.06, 0.5);
  },
};

const BANKS: Record<SetId, Bank> = { a: BANK_A, b: BANK_B, c: BANK_C };

/**
 * 每套的「舱」：混响长度（秒）、送多少、整套的响度补偿（离线量过：三套的大事件响度差不多齐）。
 * a 另有：warm = 用暖一点、长一点的混响（warmImpulse）；echo = 乒乓回声（左右来回，time 秒一下，fb 每下剩多少，level 多响，lp 每下过一道低通）
 */
interface RoomDef {
  sec: number;
  send: number;
  trim: number;
  warm?: boolean;
  echo?: { time: number; fb: number; level: number; lp: number };
}
const ROOM: Record<SetId, RoomDef> = {
  a: { sec: 2.3, send: 0.26, trim: 1, warm: true, echo: { time: 0.23, fb: 0.3, level: 0.2, lp: 2000 } },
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

/**
 * a 的混响：更长、更暖。噪声按指数衰减（sec 秒差不多掉 60 dB），一阶低通越到后面越暗（高频散得比低频快，像真的房间），
 * 前面留 18 毫秒空白，左右两路各自随机（宽一点）
 */
function warmImpulse(ac: BaseAudioContext, sec: number): AudioBuffer {
  const rate = ac.sampleRate;
  const n = Math.max(2, Math.floor(rate * sec));
  const pre = Math.floor(rate * 0.018);
  const buf = ac.createBuffer(2, n, rate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let y = 0;
    for (let i = pre; i < n; i++) {
      const x = (i - pre) / (n - pre);
      y += 0.55 * Math.exp(-2.4 * x) * (Math.random() * 2 - 1 - y);
      d[i] = y * Math.exp(-6.9 * x);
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

/** 一套音效的「舱」：干声入口 + 混响（+ a 的回声）。stop() 换一份新的，旧的连同还在响的尾巴一起断开 */
interface Chain {
  input: GainNode;
  send: GainNode;
  conv: ConvolverNode;
  /** 回声的入口（没有就是 null） */
  echo: AudioNode | null;
  /** 回声里的节点（断开用） */
  parts: AudioNode[];
}
function makeChain(ac: BaseAudioContext, into: AudioNode, set: SetId): Chain {
  const R = ROOM[set];
  const input = ac.createGain();
  input.gain.value = R.trim;
  const send = ac.createGain();
  send.gain.value = R.send;
  const conv = ac.createConvolver();
  conv.buffer = R.warm ? warmImpulse(ac, R.sec) : impulse(ac, R.sec);
  send.connect(conv);
  conv.connect(input);
  input.connect(into);
  if (!R.echo) return { input, send, conv, echo: null, parts: [] };
  // 乒乓回声：入口 → 低通 → 左延时（出在左边）→ 右延时（出在右边）→ 打折 → 回到低通。每转一圈更暗、更轻；回声也送一点进混响
  const e = R.echo;
  const echo = ac.createGain();
  const lp = ac.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = e.lp;
  lp.Q.value = 0.5;
  const dl = ac.createDelay(1);
  dl.delayTime.value = e.time;
  const dr = ac.createDelay(1);
  dr.delayTime.value = e.time;
  const fb = ac.createGain();
  fb.gain.value = e.fb;
  echo.connect(lp).connect(dl).connect(dr).connect(fb).connect(lp);
  const parts: AudioNode[] = [echo, lp, dl, dr, fb];
  const tap = (from: AudioNode, pan: number) => {
    const g = ac.createGain();
    g.gain.value = e.level;
    from.connect(g);
    const out = panned(ac, g, pan);
    out.connect(input);
    out.connect(send);
    parts.push(g, out);
  };
  tap(dl, -0.6);
  tap(dr, 0.6);
  return { input, send, conv, echo, parts };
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
  BANKS[set][cue]({ ac, dry: c.input, wet: c.send, echo: c.echo, wave: softWave(ac) }, 0.01, arg);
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
      if (e.audience) {
        return e.phase === 'BONUS'
          ? ['audFuse', 0, { k: Number(e.totalCells) || undefined, n: lim.max }]
          : ['audVote', 0, { k: Number(e.voteCount) || undefined, n: lim.thr }];
      }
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
      // 开赛会顺带抽题：开赛的音效里已经带了滚轮。跳题也顺带抽题：大屏先亮 1.5 秒「正方跳题」再滚，滚轮声跟着晚 1.5 秒
      if (along('matchStart')) return null;
      return ['draw', along('skip') ? SKIP_HOLD : 0];
    case 'topicStart':
      return ['topicStart', 0];
    case 'skip':
      return ['skip', 0];
    case 'pause':
      return ['pause', 0];
    case 'resume':
      return ['resume', 0];
    // 随机事件（方案第 12.2 节）：主控撤销、取消的不出声，跟画面一致
    case 'evAlarm':
      return ['evAlarm', 0];
    case 'evReveal':
      return [e.cat === 'chance' ? 'evChance' : e.cat === 'challenge' ? 'evChallenge' : 'evCrisis', 0];
    case 'evFast':
      return ['lowTime', 0];
    case 'evEnd':
      if (e.why === 'success') return ['evSuccess', 0];
      if (e.why === 'fail') return ['evFail', 0];
      return e.why === 'unlocked' || e.why === 'expired' || e.why === 'down' ? ['evUnlock', along('down') ? 0.5 : 0] : null;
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

/** 这一方最近一次「改时间」（主控改的，或撤销改时间）的时刻；事件表的最后一段里没有就是 -Infinity */
function lastSet(events: readonly Emitted[], side: Side): number {
  for (let i = events.length - 1, n = 0; i >= 0 && n < 64; i--, n++) {
    const e = events[i];
    if (e.type === 'setRemaining' && e.side === side) return e.at;
  }
  return -Infinity;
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
  /** 推出来的四样：上一帧读秒还剩几秒、各方是否告急、是否倒地、倒数用的上一帧（undefined = 还没看过，第一帧不响） */
  let graceSec: number | null = null;
  const low: Partial<Record<Side, boolean>> = {};
  const down: Partial<Record<Side, boolean>> = {};
  /** rem / at：上一帧的剩余时间和时刻；set：看到过的最近一次改时间；last：最近响过的那一秒（Infinity = 还没响） */
  const count: Partial<Record<Side, { rem: number; at: number; set: number; last: number }>> = {};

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
      for (const n of chain.parts) n.disconnect();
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
    BANKS[set][cue]({ ac: c, dry: chain.input, wet: chain.send, echo: chain.echo, wave }, c.currentTime + 0.015 + Math.max(0, delay), arg);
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
      // 最后 5 秒倒数；顺便知道这一帧这一方的时间是不是被主控改过（跳过去的）
      const jumped = countdown(side, now, s, events, live);
      // 时间告急：发言方的时间正在走、跌破阈值的那一下（改时间改到阈值以下不响，说着话被改的也不响）
      const l = isLowTime(s, side);
      if (low[side] === false && l && s.phase === 'PLAY' && s.speaker === side && !s.paused && !jumped && live) play('lowTime');
      low[side] = l;
      // 复活：奖励时间里倒地方的剩余时间回复（主控改时间的复活不响）
      const d = isDown(s, side) && s.phase !== 'LOBBY';
      if (down[side] === true && !d && s.phase === 'BONUS' && live && !(events && manualTime(events, side, now))) play('revive');
      down[side] = d;
    }
  }

  /**
   * 最后 5 秒倒数：这一方是发言方、时间真的在走（闯关阶段、没暂停；奖励时间里发言方的时间不减，不倒数），
   * 剩余时间往下跨过 5、4、3、2、1 秒的那一下各响一下（这一刻大屏上向上取整的数字正好跳到这一秒）；跨过 1 秒换一个音，归零是倒地。
   * - 只算真的走过去的：这一帧少掉的时间和两帧之间过去的时间对得上，而且这期间没有新的改时间事件。主控把时间改到 5 秒以内的那一下不响
   *   （这一方正说着话时，落到的那一秒也不补响）；改成正好 3 秒、这一方再开口，3、2、1 照样响（从 3000 毫秒往下走就是跨过了 3 秒）。
   * - 暂停就停；时间回升到响过的那一秒之上（奖励时间里回复、主控加时间），之后能重新倒数。
   * 返回：这一帧这一方的时间是不是跳过去的（变了、又不是真的走过去的），告急也看它。只在闯关阶段有意义：
   * 那时剩余时间只会因为发言变少，变多、少得太快、有新的改时间事件，都是主控改的；奖励时间里的回复也算「跳」，但那时两样都不响。
   */
  function countdown(side: Side, now: number, s: State, events: readonly Emitted[] | undefined, live: boolean): boolean {
    const r = s[side].remaining;
    const c = count[side];
    const set = Math.max(events ? lastSet(events, side) : -Infinity, c ? c.set : -Infinity);
    let last = c ? c.last : Infinity;
    let jumped = false;
    if (r >= last * 1000 + REARM) last = Infinity;
    if (c) {
      /** 这一帧往下跨过的最低那一秒 */
      const v = Math.floor(r / 1000) + 1;
      const run = s.phase === 'PLAY' && s.speaker === side && !s.paused;
      const real = r < c.rem && c.rem - r <= now - c.at + JUMP_SLACK && set <= c.set;
      jumped = r !== c.rem && !real;
      if (run && real && v <= COUNT_FROM && c.rem >= v * 1000 && v < last && v * 1000 - r <= LATE) {
        if (live) play(v === 1 ? 'countdownLast' : 'countdown', 0, { k: v, n: COUNT_FROM });
        last = v;
      } else if (run && jumped) {
        // 说着话被改了时间：落到的这一秒算响过了（改成正好 3 秒，下一帧往下走也不响 3，接着响 2、1）
        last = Math.ceil(r / 1000 - 1e-6);
      }
    }
    count[side] = { rem: r, at: now, set, last };
    return jumped;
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
