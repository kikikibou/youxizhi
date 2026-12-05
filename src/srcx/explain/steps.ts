/**
 * 规则动画的分镜：12 章，每一步一句旁白、一段画面。
 * 旁白照站主改过的文案（2026-12-05《介绍动画》）：一句一步，长句在句号处拆开，字不改（「合创」按上下文改成「合作」）。
 * 数字从 DEFAULT_PARAMS / threshold() 取，和引擎一致。
 * 有比赛进行的那几章（时间、关卡、评委、过线、奖励时间、跳过、突发事件、倒地）由 story.ts 里的真引擎算；
 * 片头、挑战成功、搜索、可选项、片尾是纯画面。第 4 章起右边多一台评委的手机（真的评委端，main.ts 喂状态）。
 *
 * frameAt(第几步, 这一步的第几秒) 是纯函数：同样的输入永远画出同一帧。这个文件不碰 DOM。
 */

import {
  CAT_EN,
  CAT_NAME,
  DEFAULT_EVENTS,
  DEFAULT_PARAMS as P,
  EVENT_CARDS,
  eventView,
  graceRemaining,
  inGrace,
  lockedSide,
  threshold,
  type Emitted,
  type Event,
  type Side,
  type State,
} from '../engine/index.ts';
import type { Cue, CueArg } from '../screen/sound.ts';
import {
  BAR,
  blank,
  cellX,
  cellY,
  clamp,
  CLOCK_Y,
  during,
  ease,
  fadeIn,
  fadeOut,
  full,
  judgeX,
  JUDGE,
  lampX,
  LEVEL_Y,
  levelX,
  PHONE_HL,
  pulseAt,
  SIDE_X,
  WINDOW_Y,
  type BannerKind,
  type Frame,
  type Tone,
} from './frame.ts';
import { Story } from './story.ts';

/* ------------------------------------------------------------------ 数字（都从引擎的默认参数来） */

const TH = threshold(P);
const MIN = P.initialTime / 60;
const J = P.judgeCount;
const V = P.maxVotes;

const TOPICS = ['网购差评是消费者的权利还是负担', '高铁上应不应该设立静音车厢', '旅行的意义在于目的地还是路上', '读纸质书比读电子书更好吗'];
/** 评委手机上的立场字（演示用） */
const STANCE: Record<string, [string, string]> = {
  [TOPICS[0]]: ['是权利', '是负担'],
  [TOPICS[1]]: ['应该设', '不该设'],
  [TOPICS[2]]: ['在目的地', '在路上'],
  [TOPICS[3]]: ['更好', '未必'],
};
/** 评委手机演示的是几号评委（舞台上第 3 位） */
export const PHONE_SEAT = 3;
const PJ = PHONE_SEAT - 1;

/* ------------------------------------------------------------------ 章节和步骤 */

export interface Chapter {
  n: string;
  title: string;
}

export const CHAPTERS: Chapter[] = [
  { n: '01', title: '双人成行' },
  { n: '02', title: '时间' },
  { n: '03', title: `闯过 ${P.targetLevels} 关` },
  { n: '04', title: '评委' },
  { n: '05', title: '过线' },
  { n: '06', title: '奖励时间' },
  { n: '07', title: '奖励时间会延长' },
  { n: '08', title: '跳题' },
  { n: '09', title: '突发事件' },
  { n: '10', title: '倒地和复活' },
  { n: '11', title: '挑战成功' },
  { n: '12', title: '更多玩法' },
];

/** 画面上下文：这一步对应的比赛状态 */
export interface Ctx {
  s: State | null;
  ev: Emitted[];
  /** 比赛时间（秒） */
  g: number;
  /** 当前倍速（比赛秒 / 真实秒） */
  rate: number;
  story: Story | null;
}

export interface Step {
  ch: number;
  say: string;
  dur: number;
  story?: string;
  /** 倍速：一个数，或分段 [从第几秒起, 倍速] */
  rate?: number | [number, number][];
  /** 从比赛时间几秒开始（不写就接着同一个故事的上一步） */
  g?: number;
  /** 这一步里发生的事：[第几秒, 事件]（投票写成 [第几秒, 评委序号 0–6]，第几秒是这一票落到票数条上的时刻） */
  ev?: [number, Event | number][];
  draw?: (f: Frame, t: number, x: Ctx) => void;
  /** 纯画面步骤的音效：[第几秒, 音效, 参数] */
  cues?: [number, Cue, CueArg?][];
}

/* ------------------------------------------------------------------ 故事（真引擎） */

/** 突发事件那两段：开随机事件、所有卡都能用，但不自动来（只按剧本出卡） */
const EVENTS_ON = { events: { ...DEFAULT_EVENTS, on: true, chance: 0, cards: [...EVENT_CARDS] } };

const STORIES: Record<string, Story> = {
  // 主线：一道题从开始、来票、过线、奖励时间到过关（第 2–7 章）
  main: new Story({ id: 'main', topics: [TOPICS[1]], setup: [{ type: 'startMatch' }, { type: 'startTopic' }] }),
  // 跳过
  skip: new Story({
    id: 'skip',
    topics: [TOPICS[3], TOPICS[0]],
    seed: 2,
    setup: [{ type: 'startMatch' }, { type: 'startTopic' }, { type: 'setSpeaker', speaker: 'pro' }, ...seatsVotes('sk0', [0, 2, 4, 5])],
  }),
  // 突发事件：立场互换
  swap: new Story({
    id: 'swap',
    params: EVENTS_ON,
    topics: [TOPICS[0]],
    seed: 3,
    setup: [{ type: 'startMatch' }, { type: 'startTopic' }, { type: 'setSpeaker', speaker: 'pro' }, ...seatsVotes('sw0', [0, 4])],
  }),
  // 突发事件：发言锁定
  lock: new Story({
    id: 'lock',
    params: EVENTS_ON,
    topics: [TOPICS[2]],
    seed: 4,
    setup: [{ type: 'startMatch' }, { type: 'startTopic' }, { type: 'setSpeaker', speaker: 'pro' }, ...seatsVotes('lk0', [1, 3, 6])],
  }),
  // 倒地和复活：反方只剩 31.5 秒（先听 30 秒的提示，再快进到最后 5 秒）
  down: new Story({
    id: 'down',
    topics: [TOPICS[0]],
    setup: [
      { type: 'setRemaining', side: 'pro', ms: 200_000 },
      { type: 'setRemaining', side: 'con', ms: 31_500 },
      { type: 'startMatch' },
      { type: 'startTopic' },
    ],
  }),
  // 失败：正方已经倒地，反方只剩 3.3 秒，已经 6 票，读秒里没过线
  fail: new Story({
    id: 'fail',
    topics: [TOPICS[3]],
    setup: [
      { type: 'setRemaining', side: 'pro', ms: 0 },
      { type: 'setRemaining', side: 'con', ms: 3300 },
      { type: 'startMatch' },
      { type: 'startTopic' },
      ...seatsVotes('fl', [0, 1, 2, 3, 4, 5]),
    ],
  }),
};

function seatsVotes(id: string, seats: number[]): Event[] {
  return seats.map((j, k) => ({ type: 'vote', seat: j + 1, voteId: `${id}-${k}` }));
}
STORIES.fail.add(0.3, { type: 'setSpeaker', speaker: 'con' });

/* ------------------------------------------------------------------ 画面零件 */

const sp = (speaker: 'pro' | 'con' | 'none'): Event => ({ type: 'setSpeaker', speaker });
const sideName = (x: Side) => (x === 'pro' ? '正方' : '反方');

/** 由比赛状态画出：双方时间、发言、票数条 / 引信、评委票位、辩题、关卡灯、横幅、光点、读秒、突发事件 */
function fromState(f: Frame, x: Ctx) {
  const s = x.s;
  if (!s) return;
  const g = x.g;
  const ms = g * 1000;
  /** 一件事过去多少「真实秒」 */
  const ago = (e: Emitted) => (ms - e.at) / 1000 / x.rate;
  // 动效只看开场以后的事：建房时（比赛时间 0）的抽题、过线、改时间不放动效
  const live = x.ev.filter((e) => e.at > 0);
  const last = (type: string, pred: (e: Emitted) => boolean = () => true) => {
    for (let i = live.length - 1; i >= 0; i--) if (live[i].type === type && pred(live[i])) return live[i];
    return null;
  };
  const p = s.params;

  /* ---- 双方 ---- */
  const spk = last('speaker');
  const spkAgo = spk ? ago(spk) : 99;
  for (const side of ['pro', 'con'] as Side[]) {
    const F = f[side];
    const rem = s[side].remaining;
    F.clock = rem / 1000;
    const healing = s.phase === 'BONUS' && s.speaker !== 'none' && s.speaker !== side;
    const speaking = s.speaker === side && (s.phase === 'PLAY' || s.phase === 'BONUS');
    F.speak = speaking ? clamp(spkAgo / 0.3) : 0;
    if (rem <= 0 && !healing) F.tone = 'down';
    else if (healing) F.tone = 'heal';
    else if (s.phase === 'PLAY' && speaking && rem <= 5000) {
      F.tone = 'last';
      const sec = rem / 1000;
      F.pulse = 1 - clamp((Math.ceil(sec - 1e-9) - sec) / 0.28);
    }
    // 倒地：人像压暗；复活：慢慢站回来
    const dn = last('down', (e) => e.side === side);
    const rv = last('revive', (e) => e.side === side);
    if (rem <= 0) F.down = dn ? ease.outCubic(ago(dn) / 0.6) : 1;
    else if (rv && ago(rv) < 0.6) F.down = 1 - ease.outCubic(ago(rv) / 0.6);
    if (rv && !rv.manual) F.revive = during(ago(rv), 0, 2.6, 0.2);
    F.skip = s[side].skipsLeft > 0 ? 'avail' : 'used';
  }

  /* ---- 辩题、关卡灯 ---- */
  f.mid.topic = s.topic?.text ?? '';
  const draws = x.ev.filter((e) => e.type === 'draw');
  const dr = draws[draws.length - 1];
  if (dr && draws.length > 1 && ago(dr) < 1.5) {
    f.mid.roll = clamp(ago(dr) / 1.3);
    f.mid.prev = x.story?.topicText(draws[draws.length - 2].topicId) ?? '';
  }
  f.mid.levelsO = 1;
  f.mid.lit = s.clearedCount;
  f.mid.cur = s.phase === 'CLEARED' || s.phase === 'WON' ? -1 : s.clearedCount;

  /* ---- 票数条 / 引信 ---- */
  const B = f.bar;
  const crossed = last('crossed');
  if (s.phase === 'BONUS' || s.phase === 'CLEARED' || s.phase === 'WON') {
    B.mode = 'fuse';
    B.total = s.totalCells;
    B.burned = Math.min(s.burned, s.totalCells * p.cellSeconds * 1000) / (p.cellSeconds * 1000);
    B.lit = s.voteCount;
    if (crossed) {
      B.wave = clamp(ago(crossed) / 0.9);
      B.flash = pulseAt(ago(crossed), 0, 0.7);
    } else B.wave = 1;
    const fv = last('vote', (e) => e.phase === 'BONUS');
    if (fv && ago(fv) < 0.8) {
      B.fresh = (fv.totalCells as number) - 1;
      B.freshO = 1 - ago(fv) / 0.8;
    }
  } else {
    B.mode = 'vote';
    B.lit = s.voteCount;
    // 跳过：已投的票作废，整排褪掉
    const sk = last('skip');
    if (sk && ago(sk) < 1.2) {
      const start = last('topicStart', (e) => e.at < sk.at);
      B.lit = x.ev.filter((e) => e.type === 'vote' && e.phase === 'PLAY' && e.at <= sk.at && (!start || e.at > start.at)).length;
      B.fade = clamp(ago(sk) / 1.0);
    }
  }

  /* ---- 评委票位：1 = 有票，小数 = 回充中 ---- */
  f.judges.lamps = s.judges.map((j) =>
    Array.from({ length: V }, (_, k) => (k < j.votes ? 1 : k === j.votes && s.phase === 'BONUS' && j.recharge > 0 ? clamp(j.recharge / (p.rechargeSeconds * 1000)) : 0)),
  );
  // 来票：评委那儿闪一下
  for (const e of live) if (e.type === 'vote' && typeof e.seat === 'number' && ago(e) < 0.9) f.judges.hit[e.seat - 1] = Math.max(f.judges.hit[e.seat - 1], 1 - ago(e) / 0.9);

  /* ---- 飞行中的光点：剧本里马上要到的票（到达前 FLY 秒从评委出发） ---- */
  if (x.story) {
    const flying = x.story.votesBetween(g, g + FLY * x.rate);
    const used: Record<number, number> = {};
    flying.forEach((v, i) => {
      const k = 1 - (v.g - g) / (FLY * x.rate);
      const j = v.seat - 1;
      const js = s.judges[j];
      if (!js || js.votes - (used[j] ?? 0) <= 0) return;
      const slot = js.votes - 1 - (used[j] ?? 0);
      used[j] = (used[j] ?? 0) + 1;
      f.judges.lamps[j][slot] = 0;
      const target = (s.phase === 'BONUS' ? s.totalCells : s.voteCount) + i;
      if (s.phase === 'BONUS' && target >= p.maxCells) return;
      const x0 = lampX(j, slot);
      const y0 = JUDGE.lampY;
      const x1 = cellX(Math.min(target, BAR.n - 1));
      const y1 = cellY;
      const e = ease.inOut(k);
      f.dots.push({ x: x0 + (x1 - x0) * e, y: y0 + (y1 - y0) * e - Math.sin(Math.PI * e) * 150, o: clamp(k / 0.12) * clamp((1 - k) / 0.1 + 0.3), tone: s.phase === 'BONUS' ? 'amber' : 'blue' });
      f.judges.hit[j] = Math.max(f.judges.hit[j], clamp(k / 0.2));
    });
  }

  /* ---- 剩余时间回复的光导 ---- */
  if (s.phase === 'BONUS' && s.speaker !== 'none') {
    f.pipe = { o: clamp(spkAgo / 0.4), from: s.speaker, t: g / x.rate };
  }

  /* ---- 读秒 ---- */
  if (inGrace(s)) {
    const r = (graceRemaining(s) ?? 0) / 1000;
    f.count = { o: 1, n: Math.ceil(r - 1e-9), k: 1 - clamp((Math.ceil(r - 1e-9) - r) / 0.3) };
  } else {
    const gr = last('grace');
    const end = last('crossed', (e) => !!gr && e.at >= gr.at) ?? last('lost');
    if (gr && end && ago(end) < 0.5) f.count = { o: 1 - ago(end) / 0.5, n: 0, k: 0 };
  }

  /* ---- 突发事件：警报 → 事件卡（全场停表）→ 生效 ---- */
  const evv = eventView(s);
  if (evv) {
    const al = last('evAlarm');
    const rv = last('evReveal');
    const lv = last('evLive');
    const card = (close: number) => ({
      cat: evv.info ? CAT_NAME[evv.info.cat] : '',
      catEn: evv.info ? CAT_EN[evv.info.cat] : '',
      name: evv.info?.name ?? '',
      en: evv.info?.en ?? '',
      line: evv.line,
      tag: evv.dur,
      hold: evv.hold / 1000,
      close,
    });
    if (evv.stage === 'alarm') f.ev = { stage: 'alarm', t: al ? ago(al) : 0, ...card(0) };
    else if (evv.stage === 'card') f.ev = { stage: 'card', t: rv ? ago(rv) : 0, ...card(0) };
    else if (lv && ago(lv) < 0.35) f.ev = { stage: 'card', t: 9, ...card(ago(lv) / 0.35) };
    // 立场互换：两边名牌上的立场对调，到本题结束
    if (evv.swapped) {
      const k = rv ? ease.outCubic(ago(rv) / 0.6) : 1;
      f.pro.swapped = f.con.swapped = k;
      if (evv.stage === 'on') f.evPlate = { o: lv ? fadeIn(ago(lv), 0.2) : 1, text: '立场互换 · 到本题结束' };
    }
    // 发言锁定：被锁的一方窗口上挂一块锁牌，再拿够票（或者过线）才解锁
    const locked = lockedSide(s);
    if (locked && evv.card === 'lock') {
      const left = Math.max(0, (evv.need ?? 0) - (evv.got ?? 0));
      f[locked].lock = { o: rv ? fadeIn(ago(rv), 0.4) : 1, text: '不能换人', got: evv.got ?? 0, need: evv.need ?? 0, open: false };
      if (evv.stage === 'on') f.evPlate = { o: lv ? fadeIn(ago(lv), 0.2) : 1, text: `发言锁定 · ${sideName(locked)}再拿 ${left} 票才能换人` };
    } else if (evv.card === 'lock' && evv.stage === 'ended' && evv.side) {
      const end = last('evEnd');
      const a = end ? ago(end) : 9;
      if (a < 1.8) f[evv.side].lock = { o: 1 - clamp((a - 1.2) / 0.6), text: '解锁', got: evv.need ?? 0, need: evv.need ?? 0, open: true };
    }
  }

  /* ---- 横幅 ---- */
  const kinds: [string, BannerKind, number][] = [
    ['crossed', 'cross', 1.1],
    ['cleared', 'clear', 2.2],
    ['won', 'won', 3.6],
    ['lost', 'lost', 3.2],
  ];
  let best: { e: Emitted; kind: BannerKind; hold: number } | null = null;
  for (const [type, kind0, hold] of kinds) {
    const e = last(type);
    if (!e) continue;
    const kind: BannerKind = type === 'cleared' && e.perfect ? 'perfect' : kind0;
    const h = kind === 'perfect' ? 2.8 : hold;
    if (ago(e) < 0 || ago(e) > h + 0.6) continue;
    if (!best || e.at > best.e.at) best = { e, kind, hold: h };
  }
  if (best) f.banner = { kind: best.kind, ...bannerText(best.kind, s), t: ago(best.e), hold: best.hold };
}

export function bannerText(kind: BannerKind, s: State | null): { big: string; sub: string } {
  const n = Math.max(1, s?.clearedCount ?? 1);
  switch (kind) {
    case 'cross':
      return { big: '过线', sub: '奖励时间 · BONUS TIME' };
    case 'clear':
      return { big: `第 ${n} 关 · 过关`, sub: 'STAGE CLEAR' };
    case 'perfect':
      return { big: '完美过关', sub: `第 ${n} 关 · PERFECT CLEAR` };
    case 'won':
      return { big: '挑战成功', sub: `全部 ${P.targetLevels} 关 · MISSION COMPLETE` };
    case 'lost':
      return { big: '挑战失败', sub: `已过关 ${s?.clearedCount ?? 0} / ${P.targetLevels} · MISSION FAILED` };
  }
}

/** 一票从评委飞到票数条要多久（真实秒） */
export const FLY = 0.55;

/* ---- 画面上常用的几样 ---- */

/** 舞台中间的几块：o 是不透明度 */
function show(f: Frame, o: { sides?: number; mid?: number; bar?: number; judges?: number }) {
  if (o.sides !== undefined) f.pro.o = f.con.o = o.sides;
  if (o.mid !== undefined) f.mid.o = o.mid;
  if (o.bar !== undefined) f.bar.o = o.bar;
  if (o.judges !== undefined) f.judges.o = o.judges;
}
const ALL = { sides: 1, mid: 1, bar: 1, judges: 1 };
const callout = (f: Frame, text: string, x: number, y: number, tx: number | null, ty: number | null, o: number, tone: Tone = 'ink') => {
  if (o > 0.001) f.callouts.push({ text, x, y, tx, ty, o, tone });
};
const ring = (f: Frame, x: number, y: number, w: number, h: number, o: number, tone: Tone = 'white') => {
  if (o > 0.001) f.rings.push({ x, y, w, h, o, tone });
};
const line = (f: Frame, text: string, o: number, size = 56, tone: Tone = 'ink') => {
  f.board.lines.push({ text, o, size, tone, dy: (1 - o) * 26 });
};
/** 手机上框出一块 */
const phoneHl = (f: Frame, box: keyof typeof PHONE_HL, o: number) => {
  if (o > 0.001) f.phone.hl = { y: PHONE_HL[box][0], h: PHONE_HL[box][1], o };
};
/** 跳过牌的中心 x */
const SKIP_CHIP = { pro: 230, con: 1688 };
/** 计时屏的位置 */
const clockAt = (side: Side) => ({ x: SIDE_X[side], y: CLOCK_Y });
const RING_CLOCK = (side: Side) => [SIDE_X[side] - 200, CLOCK_Y - 66, 400, 132] as const;
/** 指向计时屏的标注：字框在计时屏里侧上方 */
const atClock = (f: Frame, side: Side, text: string, o: number, tone: Tone = 'ink', dy = 0) =>
  callout(f, text, side === 'pro' ? 690 : 1230, 420 + dy, clockAt(side).x + (side === 'pro' ? 150 : -150), CLOCK_Y - 40, o, tone);
const fast = (f: Frame, x: Ctx) => {
  if (x.rate > 1.05) f.chip = { text: x.rate >= 2 ? `快进 ×${Math.round(x.rate)}` : '演示加速', o: 1 };
};
/** 第 3 位评委（手机演示的那位）的人像框 */
const ringJudge = (f: Frame, o: number) => ring(f, judgeX(PJ) - 50, JUDGE.headY - 48, 100, 98, o, 'blue');

/* ------------------------------------------------------------------ 分镜 */

/** 奖励时间那几步的倍速（比赛秒 / 真实秒） */
const BONUS_RATE = 1.37;

export const STEPS: Step[] = [
  /* ================= 01 双人成行 ================= */
  {
    ch: 0,
    say: '「双人成行」赛制，是一种合作闯关的辩论赛新玩法。',
    dur: 6.5,
    draw: (f, t) => {
      f.head.o = 0;
      f.title = { big: '双人成行', sub: '合作闯关的辩论赛新玩法', o: fadeIn(t, 0.2, 0.9), s: 0.94 + 0.06 * ease.outCubic(t / 1.4) };
      for (const side of ['pro', 'con'] as Side[]) {
        f[side].o = fadeIn(t, 2.6, 0.6);
        f[side].slide = 1 - ease.outCubic((t - 2.6) / 1.0);
      }
    },
  },
  {
    ch: 0,
    say: '正方与反方并不需要彼此决出胜负，而是合作闯关，共同追求胜利。',
    dur: 7.5,
    draw: (f, t) => {
      f.title = { big: '双人成行', sub: '合作闯关的辩论赛新玩法', o: fadeOut(t, 0, 0.6), s: 1 };
      show(f, { sides: 1 });
      ring(f, SIDE_X.pro - 214, 156, 428, 300, during(t, 0.6, 2.6));
      callout(f, '正方', 680, 300, SIDE_X.pro + 160, WINDOW_Y, during(t, 0.8, 8));
      ring(f, SIDE_X.con - 214, 156, 428, 300, during(t, 1.4, 3.4));
      callout(f, '反方', 1240, 300, SIDE_X.con - 160, WINDOW_Y, during(t, 1.6, 8));
      f.vs = { o: fadeIn(t, 2.4, 0.5), strike: ease.outCubic((t - 3.4) / 0.4), together: ease.outBack((t - 4.4) / 0.5) };
    },
  },

  /* ================= 02 时间 ================= */
  {
    ch: 1,
    say: `以这场演示比赛为例：正反双方各自拥有 ${MIN} 分钟的初始时间。`,
    dur: 6.5,
    story: 'main',
    g: 0,
    draw: (f, t) => {
      show(f, { sides: 1 });
      for (const side of ['pro', 'con'] as Side[]) f[side].clockO = fadeIn(t, 0.3, 0.6);
      line(f, `各 ${MIN} 分钟`, fadeIn(t, 1.4), 64);
      ring(f, ...RING_CLOCK('pro'), during(t, 1.6, 7));
      ring(f, ...RING_CLOCK('con'), during(t, 1.6, 7));
    },
  },
  {
    ch: 1,
    say: '双方轮流发言，单次发言时长由辩手自行决定。',
    dur: 8.5,
    story: 'main',
    rate: 3,
    ev: [
      [0.4, sp('pro')],
      [4.4, sp('con')],
      [6.9, sp('none')],
    ],
    draw: (f, t, x) => {
      show(f, { sides: 1 });
      fast(f, x);
      atClock(f, 'pro', '正方发言', during(t, 0.7, 4.4), 'white');
      atClock(f, 'con', '反方发言', during(t, 4.7, 6.9), 'white');
      line(f, '说多久，自己定', fadeIn(t, 5.6), 60);
    },
  },

  /* ================= 03 闯过 8 关 ================= */
  {
    ch: 2,
    say: `正反双方的共同目标，是在这 ${MIN} 分钟时间用尽之前闯过 ${P.targetLevels} 关。`,
    dur: 7,
    story: 'main',
    draw: (f, t) => {
      show(f, { sides: 1, mid: fadeIn(t, 0.2, 0.5) });
      f.mid.reveal = clamp((t - 0.7) / 0.16, 0, P.targetLevels);
      f.mid.topic = '';
      f.mid.cur = -1;
      callout(f, `${P.targetLevels} 关`, 960, 450, 960, LEVEL_Y + 26, during(t, 2.2, 7.5));
      ring(f, ...RING_CLOCK('pro'), during(t, 3.8, 7.5));
      ring(f, ...RING_CLOCK('con'), during(t, 3.8, 7.5));
    },
  },
  {
    ch: 2,
    say: '每一关开始前，都会临场从辩题库中随机抽取一道题目。',
    dur: 6,
    story: 'main',
    cues: [[0.8, 'draw']],
    draw: (f, t) => {
      show(f, { sides: 1, mid: 1 });
      f.mid.prev = '';
      f.mid.roll = t < 0.8 ? -1 : clamp((t - 0.8) / 1.3);
      if (t < 0.8) f.mid.topic = '';
      f.mid.cur = t > 2.2 ? 0 : -1;
      callout(f, '第 1 关的辩题', 960, 450, 960, 262, during(t, 2.6, 6.5));
    },
  },
  {
    ch: 2,
    say: '辩手需要立刻以这个辩题开始比赛。只有成功闯过这一题之后，才会抽取下一关的辩题。',
    dur: 8.5,
    story: 'main',
    ev: [[0.6, sp('pro')]],
    draw: (f, t) => {
      show(f, { sides: 1, mid: 1 });
      atClock(f, 'pro', '马上开始', during(t, 0.9, 3.6), 'white');
      ring(f, levelX(1) - 46, LEVEL_Y - 28, 92, 56, during(t, 3.8, 9));
      callout(f, '过了这一关，才抽下一题', 1080, 450, levelX(1), LEVEL_Y + 26, during(t, 4.0, 9));
    },
  },

  /* ================= 04 评委 ================= */
  {
    ch: 3,
    say: `在这场演示比赛里，台下一共 ${J} 名评委，评委通过各自的手机接入系统。`,
    dur: 8.5,
    story: 'main',
    draw: (f, t) => {
      show(f, { ...ALL, judges: fadeIn(t, 1.0, 0.5), bar: fadeIn(t, 2.6, 0.6) });
      f.judges.reveal = clamp((t - 1.2) / 0.14, 0, J);
      f.judges.lamps = full(J, 0);
      callout(f, `${J} 名评委`, 960, 560, 960, JUDGE.headY - 50, during(t, 2.0, 4.6));
      ringJudge(f, during(t, 4.6, 9));
      callout(f, '用手机接入', judgeX(PJ) + 150, 975, judgeX(PJ), JUDGE.lampY + 22, during(t, 4.8, 9), 'blue');
    },
  },
  {
    ch: 3,
    say: `每一道辩题里，评委都会拥有最多 ${V} 票。`,
    dur: 6,
    story: 'main',
    draw: (f, t) => {
      show(f, ALL);
      f.judges.lamps = f.judges.lamps.map((row, j) => row.map((v, k) => v * clamp((t - 0.5 - j * 0.12 - k * 0.09) / 0.2)));
      ring(f, lampX(PJ, 0) - 22, JUDGE.lampY - 22, 104, 44, during(t, 2.0, 7), 'blue');
      callout(f, `每题最多 ${V} 票`, lampX(PJ, 1) + 170, 975, lampX(PJ, 1), JUDGE.lampY + 22, during(t, 2.2, 7), 'blue');
      phoneHl(f, 'votes', during(t, 2.4, 7));
    },
  },
  {
    ch: 3,
    say: '评委不是为了胜负投票。而是在比赛过程中，任何时候，当评委听到自己心中「好的内容」之后，可以为双方辩手投出一票。',
    dur: 11.5,
    story: 'main',
    ev: [
      [3.2, PJ],
      [4.2, 5],
      [5.0, 0],
      [5.6, sp('con')],
      [6.2, 3],
      [7.0, 1],
      [8.0, PJ],
      [9.0, 4],
    ],
    draw: (f, t) => {
      show(f, ALL);
      line(f, '不是为了分胜负', during(t, 0.4, 2.6), 60);
      ringJudge(f, during(t, 2.4, 4.6));
      callout(f, '听到好内容就投', 760, 560, judgeX(PJ), JUDGE.headY - 50, during(t, 2.6, 4.8), 'blue');
      phoneHl(f, 'button', during(t, 2.4, 4.0));
      callout(f, '亮一格', 640, 470, cellX(0), BAR.y - 4, during(t, 3.6, 5.6), 'blue');
      phoneHl(f, 'button', during(t, 7.2, 8.6));
      callout(f, '已经 7 票', 760, 470, cellX(6), BAR.y - 4, during(t, 9.4, 12), 'blue');
    },
  },

  /* ================= 05 过线 ================= */
  {
    ch: 4,
    say: `每道辩题，都必须积累超过总票数的一半——也就是至少 ${TH} 票，才算是闯关成功。`,
    dur: 8.5,
    story: 'main',
    draw: (f, t) => {
      show(f, ALL);
      line(f, `${J} 名评委 × ${V} 票 = ${J * V} 票`, fadeIn(t, 0.5), 52);
      line(f, `过半：至少 ${TH} 票`, fadeIn(t, 2.8), 64, 'blue');
      f.bar.th = during(t, 3.0, 9);
    },
  },
  {
    ch: 4,
    say: `当第 ${TH} 票被投出的瞬间，计时器会自动宣布「过线」。`,
    dur: 7,
    story: 'main',
    ev: [
      [0.8, 6],
      [1.5, 0],
      [2.2, 3],
      [3.0, 5],
    ],
    draw: (f, t) => {
      show(f, ALL);
      f.bar.th = 1;
      callout(f, `第 ${TH} 票`, 760, 470, cellX(TH - 1), BAR.y - 4, during(t, 2.0, 3.0), 'blue');
    },
  },

  /* ================= 06 奖励时间 ================= */
  {
    ch: 5,
    say: '在「过线」之后，这道已经通关的辩题并不会立刻结束，而是进入「奖励时间」。',
    dur: 8,
    story: 'main',
    rate: BONUS_RATE,
    draw: (f, t, x) => {
      show(f, ALL);
      fast(f, x);
      callout(f, '这道题还没结束', 960, 440, 960, 262, during(t, 0.8, 4.0));
      callout(f, '奖励时间', 660, 500, cellX(5), BAR.y - 4, during(t, 3.4, 8.5), 'amber');
      phoneHl(f, 'bar', during(t, 3.6, 8.5));
    },
  },
  {
    ch: 5,
    say: '在「奖励时间」内，双方辩手还是会继续这道辩题的辩论。',
    dur: 6,
    story: 'main',
    rate: BONUS_RATE,
    ev: [[2.6, sp('pro')]],
    draw: (f, t, x) => {
      show(f, ALL);
      fast(f, x);
      atClock(f, 'con', '反方接着说', during(t, 0.4, 2.6), 'white');
      atClock(f, 'pro', '正方接着说', during(t, 2.9, 6.5), 'white');
    },
  },
  {
    ch: 5,
    say: '只是这个时候，辩手的发言不仅不会减少自己的时间，反而还会改为给另一位辩手增加时间。',
    dur: 8.5,
    story: 'main',
    rate: BONUS_RATE,
    draw: (f, t, x) => {
      show(f, ALL);
      fast(f, x);
      ring(f, ...RING_CLOCK('pro'), during(t, 0.8, 9));
      atClock(f, 'pro', '自己的时间不减', during(t, 1.0, 9), 'white');
      ring(f, ...RING_CLOCK('con'), during(t, 3.4, 9), 'heal');
      atClock(f, 'con', '对方的时间往上加', during(t, 3.6, 9), 'heal');
    },
  },
  {
    ch: 5,
    say: '相当于一个给队友的「回血机制」。',
    dur: 5,
    story: 'main',
    rate: BONUS_RATE,
    draw: (f, t, x) => {
      show(f, ALL);
      fast(f, x);
      ring(f, ...RING_CLOCK('con'), during(t, 0.2, 5.5), 'heal');
      line(f, '给队友回血', fadeIn(t, 0.5), 64, 'heal');
    },
  },

  /* ================= 07 奖励时间会延长 ================= */
  {
    ch: 6,
    say: '进入「奖励时间」后，评委也依然可以继续投票。',
    dur: 8,
    story: 'main',
    rate: BONUS_RATE,
    ev: [
      [1.2, 1],
      [2.4, PJ],
      [3.4, 4],
      [4.4, 6],
      [5.4, 0],
    ],
    draw: (f, t, x) => {
      show(f, ALL);
      fast(f, x);
      phoneHl(f, 'button', during(t, 1.6, 3.2));
      const s = x.s;
      const end = Math.max(0, (s?.totalCells ?? 1) - 1);
      callout(f, `每一票 +${P.cellSeconds} 秒`, 1100, 500, cellX(end), BAR.y - 4, during(t, 1.8, 8.5), 'amber');
    },
  },
  {
    ch: 6,
    say: '只要投票还在继续，「奖励时间」就也会跟着延长，直到所有票数带来的奖励时间消耗完，或者奖励时间到达一道辩题的上限。',
    dur: 12,
    story: 'main',
    rate: [
      [0, BONUS_RATE],
      [4.6, 7],
      [7.4, 1],
    ],
    ev: [
      [0.8, 3],
      [1.6, 5],
    ],
    draw: (f, t, x) => {
      show(f, ALL);
      fast(f, x);
      const s = x.s;
      const end = Math.max(0, (s?.totalCells ?? 1) - 1);
      callout(f, '跟着延长', 1100, 500, cellX(end), BAR.y - 4, during(t, 0.6, 4.2), 'amber');
      ring(f, cellX(25) - 24, BAR.y - 8, cellX(BAR.n - 1) - cellX(25) + 48, BAR.h + 16, during(t, 4.4, 7.4), 'amber');
      callout(f, `上限 ${P.maxCells} 格（${(P.maxCells * P.cellSeconds) / 60} 分钟）`, 1060, 440, cellX(25) - 10, BAR.y - 6, during(t, 4.6, 7.4), 'amber');
    },
  },

  /* ================= 08 跳过 ================= */
  {
    ch: 7,
    say: `遇到不想继续的题目，每位辩手有${P.skipsPerSide === 1 ? '一' : ` ${P.skipsPerSide} `}次选择「跳过」的机会。`,
    dur: 7,
    story: 'skip',
    g: 0,
    ev: [
      [1.2, sp('con')],
      [3.2, { type: 'skip', side: 'con' }],
    ],
    draw: (f, t) => {
      show(f, ALL);
      callout(f, `每人 ${P.skipsPerSide} 次`, 1180, 420, SKIP_CHIP.con, 204, during(t, 0.6, 3.0));
      callout(f, '反方用掉了', 1180, 420, SKIP_CHIP.con, 204, during(t, 3.4, 7.5), 'orange');
    },
  },
  {
    ch: 7,
    say: '跳过的题目会作废，已经投出的票清零，已经用掉的时间不会退还。',
    dur: 7,
    story: 'skip',
    ev: [[1.6, { type: 'startTopic' }]],
    draw: (f, t) => {
      show(f, ALL);
      callout(f, '票清零', 960, 520, cellX(2), BAR.y - 4, during(t, 0.4, 7.5));
      atClock(f, 'pro', '时间不退', during(t, 2.0, 7.5));
      atClock(f, 'con', '时间不退', during(t, 2.0, 7.5));
    },
  },

  /* ================= 09 突发事件 ================= */
  {
    ch: 8,
    say: '为了增加戏剧性与挑战难度，可以设置在比赛过程中，允许触发各种各样的「突发事件」。',
    dur: 9,
    story: 'swap',
    g: 0,
    ev: [[1.0, { type: 'triggerEvent', card: 'swap' }]],
    draw: (f) => {
      show(f, ALL);
    },
  },
  {
    ch: 8,
    say: '比如「临时让正反双方交换立场」，',
    dur: 5.5,
    story: 'swap',
    draw: (f, t) => {
      show(f, ALL);
      callout(f, '改辩反方立场', 680, 470, SIDE_X.pro + 160, WINDOW_Y, during(t, 0.8, 7));
      callout(f, '改辩正方立场', 1240, 470, SIDE_X.con - 160, WINDOW_Y, during(t, 1.2, 7));
    },
  },
  {
    ch: 8,
    say: '或者「锁定某个辩手必须再拿到一定票数才能坐下换人」等等。',
    dur: 11,
    story: 'lock',
    g: 0,
    rate: [
      [0, 1],
      [3.4, 3],
      [5.0, 1],
    ],
    ev: [
      [0.6, { type: 'triggerEvent', card: 'lock' }],
      [6.6, 4],
      [7.8, 5],
      [8.8, sp('con')],
    ],
    draw: (f, t, x) => {
      show(f, ALL);
      fast(f, x);
      atClock(f, 'con', '解锁，可以换人了', during(t, 8.9, 11.5), 'green');
    },
  },
  {
    ch: 8,
    say: '具体的事件设置可以主持人后台提前选择。',
    dur: 6.5,
    story: 'lock',
    draw: (f, t) => {
      const o = fadeIn(t, 0.3, 0.5);
      show(f, { sides: 1 - 0.85 * o, mid: 1, bar: 1 - o, judges: 1 - o });
      f.catalog = { o, on: EVENT_CARDS.map((c, k) => (DEFAULT_EVENTS.cards.includes(c) ? fadeIn(t, 1.4 + k * 0.25, 0.25) : 0)) };
    },
  },

  /* ================= 10 倒地和复活 ================= */
  {
    ch: 9,
    say: '当某位辩手总时间只剩最后 5 秒时，计时器会发出提示。',
    dur: 10,
    story: 'down',
    g: 0,
    rate: [
      [0, 1],
      [2.6, 8],
      [5.4, 1],
    ],
    ev: [[0.4, sp('con')]],
    draw: (f, t, x) => {
      show(f, ALL);
      fast(f, x);
      atClock(f, 'con', '剩 30 秒：提示音', during(t, 1.7, 4.6), 'amber');
      atClock(f, 'con', '最后 5 秒：每秒一响', during(t, 7.0, 10.5), 'red');
    },
  },
  {
    ch: 9,
    say: '当计时器走到 00:00 时，如果此时还未通关，该辩手视为「倒地」。「倒地」的辩手不能发言，但挑战不会立刻失败。',
    dur: 10.5,
    story: 'down',
    ev: [[4.4, sp('con')]],
    draw: (f, t) => {
      show(f, ALL);
      atClock(f, 'con', '倒地', during(t, 2.5, 11), 'red', 80);
      f.con.noSpeak = during(t, 4.4, 11);
      callout(f, '不能发言', SIDE_X.con, 110, SIDE_X.con - 160, 200, during(t, 4.6, 11), 'red');
      line(f, '挑战还没失败', fadeIn(t, 7.0), 56);
    },
  },
  {
    ch: 9,
    say: '另一位依然有剩余时间的辩手，可以继续发言。',
    dur: 6,
    story: 'down',
    ev: [[0.5, sp('pro')]],
    draw: (f, t) => {
      show(f, ALL);
      atClock(f, 'pro', '正方接着说', during(t, 0.8, 6.5), 'white');
    },
  },
  {
    ch: 9,
    say: '如果在这段时间内，成功过线进入「奖励时间」，那么可以让「倒地」的辩手复活，重新拥有时间并进入可以发言的状态。',
    dur: 11.5,
    story: 'down',
    ev: [...Array.from({ length: TH }, (_, k): [number, number] => [0.8 + k * 0.17, k % J]), [8.2, sp('con')]],
    draw: (f, t) => {
      show(f, ALL);
      ring(f, ...RING_CLOCK('con'), during(t, 3.4, 8), 'heal');
      f.con.revive = Math.max(f.con.revive, during(t, 4.2, 8.2, 0.3));
      atClock(f, 'con', '复活', during(t, 4.2, 8), 'green');
      callout(f, '又能发言了', 1140, 412, SIDE_X.con - 160, 216, during(t, 8.4, 12), 'green');
    },
  },
  {
    ch: 9,
    say: `只有当两名辩手都倒地 ${P.graceSeconds} 秒且未过线之后，挑战才会失败。`,
    dur: 12,
    story: 'fail',
    g: 0,
    draw: (f, t) => {
      show(f, ALL);
      f.bar.th = 1;
      atClock(f, 'pro', '正方已经倒地', during(t, 0.3, 3.6), 'red');
      atClock(f, 'con', '反方也倒地', during(t, 3.8, 6.4), 'red');
      callout(f, `${P.graceSeconds} 秒里没过线`, 760, 470, cellX(6), BAR.y - 4, during(t, 5.0, 8.4), 'blue');
    },
  },

  /* ================= 11 挑战成功 ================= */
  {
    ch: 10,
    say: `如果在时间用尽前，成功闯过了 ${P.targetLevels} 个辩题，就是「挑战成功」。`,
    dur: 7.5,
    cues: [[3.2, 'won']],
    draw: (f, t) => {
      show(f, { sides: 1, mid: 1 });
      f.mid.levelsO = 1;
      f.mid.topic = TOPICS[2];
      f.mid.lit = clamp(Math.floor((t - 0.4) / 0.32) + 1, 0, P.targetLevels);
      f.mid.cur = -1;
      if (t >= 3.2) f.banner = { kind: 'won', ...bannerText('won', null), t: t - 3.2, hold: 3.6 };
    },
  },
  {
    ch: 10,
    say: '只是看规则如果有些抽象的话，也可以在视频网站平台搜索「双人成行」辩论赛规则的设计者 · 新国辩组委会的官方号，来看一下实际比赛的视频。',
    dur: 12.5,
    draw: (f, t) => {
      f.search = { o: fadeIn(t, 0.3, 0.5), typed: clamp((t - 1.4) / 2.0), result: fadeIn(t, 4.0, 0.6) };
    },
  },

  /* ================= 12 更多玩法 ================= */
  {
    ch: 11,
    say: '系统上也设置了允许大众投票并且按照比例计入评委票数的选项，',
    dur: 7,
    draw: (f, t) => {
      f.options = { o: fadeIn(t, 0.2, 0.5), rows: [{ o: fadeIn(t, 0.8), on: fadeIn(t, 2.2, 0.3) }] };
    },
  },
  {
    ch: 11,
    say: '以及开放观众投票推荐想要辩手打的辩题等等可选项。',
    dur: 6.5,
    draw: (f, t) => {
      f.options = { o: 1, rows: [{ o: 1, on: 1 }, { o: fadeIn(t, 0.3), on: fadeIn(t, 1.8, 0.3) }] };
    },
  },
  {
    ch: 11,
    say: '具体可以交给各个赛制的主办方自由定制。',
    dur: 7,
    draw: (f, t) => {
      f.options = {
        o: 1,
        rows: [
          { o: 1, on: 1 },
          { o: 1, on: 1 },
          ...[0, 1, 2, 3].map((k) => ({ o: fadeIn(t, 0.6 + k * 0.45), on: k === 3 ? fadeIn(t, 2.8, 0.3) : 0 })),
        ],
      };
    },
  },
  {
    ch: 11,
    say: '如果您有其他自己的想法或者改进意见，欢迎随时联系我们。',
    dur: 6.5,
    cues: [[0.4, 'matchStart']],
    draw: (f, t) => {
      f.head.o = fadeOut(t, 0, 0.5);
      f.options = { o: fadeOut(t, 0, 0.5), rows: Array.from({ length: 6 }, (_, k) => ({ o: 1, on: k === 0 || k === 1 || k === 5 ? 1 : 0 })) };
      f.title = { big: '双人成行', sub: '欢迎随时联系我们', o: fadeIn(t, 0.5, 0.8), s: 0.94 + 0.06 * ease.outCubic((t - 0.5) / 1.4) };
    },
  },
];

/* ------------------------------------------------------------------ 时间轴：把每一步的播放时间映射到故事的比赛时间 */

interface Map {
  g0: number;
  seg: [number, number][];
}
const maps: (Map | null)[] = [];
{
  const nextG: Record<string, number> = {};
  for (const st of STEPS) {
    if (!st.story) {
      maps.push(null);
      continue;
    }
    const g0 = st.g ?? nextG[st.story] ?? 0;
    const seg: [number, number][] = typeof st.rate === 'object' ? st.rate : [[0, st.rate ?? 1]];
    const m = { g0, seg };
    maps.push(m);
    for (const [t, ev] of st.ev ?? []) {
      const e: Event = typeof ev === 'number' ? { type: 'vote', seat: ev + 1, voteId: '' } : ev;
      STORIES[st.story].add(gOf(m, t), e);
    }
    nextG[st.story] = gOf(m, st.dur);
  }
  const ends: Record<string, number> = {};
  STEPS.forEach((st, i) => {
    const m = maps[i];
    if (st.story && m) ends[st.story] = Math.max(ends[st.story] ?? 0, gOf(m, st.dur));
  });
  for (const [id, story] of Object.entries(STORIES)) story.seal((ends[id] ?? 0) + 1);
}

function gOf(m: Map, t: number): number {
  let g = m.g0;
  for (let i = 0; i < m.seg.length; i++) {
    const [a, r] = m.seg[i];
    const b = i + 1 < m.seg.length ? m.seg[i + 1][0] : Infinity;
    if (t <= a) break;
    g += (Math.min(t, b) - a) * r;
  }
  return g;
}
function rateAt(m: Map, t: number): number {
  let r = m.seg[0][1];
  for (const [a, rr] of m.seg) if (t >= a) r = rr;
  return r;
}
/** 比赛时间 → 这一步的播放时间（音效排时刻用） */
function tOf(m: Map, g: number, dur: number): number {
  let lo = 0;
  let hi = dur;
  for (let k = 0; k < 40; k++) {
    const mid = (lo + hi) / 2;
    if (gOf(m, mid) < g) lo = mid;
    else hi = mid;
  }
  return hi;
}

/* ------------------------------------------------------------------ 对外 */

export const STARTS: number[] = [];
export const TOTAL = STEPS.reduce((acc, st) => {
  STARTS.push(acc);
  return acc + st.dur;
}, 0);
/** 每章从第几步开始 */
export const CHAPTER_FIRST: number[] = CHAPTERS.map((_, c) => STEPS.findIndex((st) => st.ch === c));

/** 有评委手机的几章（第 04–10 章） */
const PHONE_CH = [3, 9];
const hasPhone = (ch: number) => ch >= PHONE_CH[0] && ch <= PHONE_CH[1];

export function frameAt(i: number, t: number): Frame {
  const st = STEPS[i];
  const f = blank();
  const c = CHAPTERS[st.ch];
  const first = CHAPTER_FIRST[st.ch] === i;
  f.head = { n: c.n, text: c.title, o: first ? fadeIn(t, 0, 0.5) : 1 };
  const m = maps[i];
  let x: Ctx = { s: null, ev: [], g: 0, rate: 1, story: null };
  if (st.story && m) {
    const story = STORIES[st.story];
    const g = gOf(m, t);
    x = { s: story.at(g), ev: story.until(g), g, rate: rateAt(m, t), story };
    fromState(f, x);
  }
  // 评委的手机：第 04 章开头滑进来，第 11 章开头收走
  if (hasPhone(st.ch)) {
    const enter = i === CHAPTER_FIRST[PHONE_CH[0]];
    f.phone.o = enter ? fadeIn(t, 2.6, 0.6) : 1;
    f.phone.slide = enter ? 1 - ease.outCubic((t - 2.6) / 1.0) : 0;
  } else if (i === CHAPTER_FIRST[PHONE_CH[1] + 1]) {
    f.phone.o = fadeOut(t, 0, 0.6);
  }
  st.draw?.(f, t, x);
  // 镜头：只有辩手（和辩题）的几章，整块往下挪到画面中间；有手机的几章，整块缩小、往左让出右边；章节交接时镜头慢慢移过去
  const lerpCam = (A: Frame['cam'], B: Frame['cam'], k: number) => ({ s: A.s + (B.s - A.s) * k, x: A.x + (B.x - A.x) * k, y: A.y + (B.y - A.y) * k });
  if (st.ch === 0 || st.ch >= 10) f.cam = { ...CAM_A };
  if (st.ch === 1 || st.ch === 2) f.cam = i === CHAPTER_FIRST[1] ? lerpCam(CAM_A, CAM_B, ease.inOut(t / 0.9)) : { ...CAM_B };
  if (hasPhone(st.ch)) f.cam = i === CHAPTER_FIRST[3] ? lerpCam(CAM_B, CAM_P, ease.inOut((t - 0.2) / 1.4)) : { ...CAM_P };
  if (i === CHAPTER_FIRST[10]) f.cam = lerpCam(CAM_P, CAM_A, ease.inOut(t / 1.0));
  return f;
}

/** 镜头（以舞台 (960, 150) 为基准缩放）：A = 只有辩手和辩题，B = 加上计时屏，P = 全部、给右边的手机让位 */
const CAM_A = { s: 1.04, x: 0, y: 160 };
const CAM_B = { s: 1.04, x: 0, y: 104 };
const CAM_P = { s: 0.79, x: -180, y: 44 };

/** 这一步要响的音效：[第几秒, 音效, 参数]。故事里的从引擎事件推出来 */
export function cuesOf(i: number): [number, Cue, CueArg?][] {
  return CUES[i];
}

const CUES: [number, Cue, CueArg?][][] = STEPS.map((st, i) => {
  const out: [number, Cue, CueArg?][] = [...(st.cues ?? [])];
  const m = maps[i];
  if (!st.story || !m) return out;
  const story = STORIES[st.story];
  const g0 = gOf(m, 0);
  const g1 = gOf(m, st.dur);
  const inStep = (e: Emitted) => e.at > g0 * 1000 + 1e-6 && e.at <= g1 * 1000 + 1e-6;
  const ev = story.events;
  for (let k = 0; k < ev.length; k++) {
    const e = ev[k];
    if (!inStep(e)) continue;
    const t = tOf(m, e.at / 1000, st.dur);
    const crossedNow = ev.some((o) => o.type === 'crossed' && Math.abs(o.at - e.at) < 1e-6);
    switch (e.type) {
      case 'vote':
        if (e.phase === 'PLAY' && !crossedNow) out.push([t, 'vote', { k: e.voteCount as number, n: TH }]);
        else if (e.phase === 'BONUS') out.push([t, 'fuse', { k: e.totalCells as number, n: P.maxCells }]);
        break;
      case 'crossed':
        out.push([t, 'crossed']);
        break;
      case 'lastCell':
        out.push([t, 'lastCell']);
        break;
      case 'cleared':
        out.push([t, e.perfect ? 'perfect' : 'cleared']);
        break;
      case 'down':
        if (!e.manual) out.push([t, 'down']);
        break;
      case 'revive':
        if (!e.manual) out.push([t, 'revive']);
        break;
      case 'grace':
        out.push([t, 'grace']);
        // 读秒每过一秒响一下（读秒结束或者过线就不响了）
        for (let sec = 1; sec < P.graceSeconds; sec++) {
          const at = e.at + sec * 1000;
          const ended = ev.some((o) => (o.type === 'lost' || o.type === 'crossed') && o.at > e.at && o.at <= at);
          if (ended || at > g1 * 1000) continue;
          out.push([tOf(m, at / 1000, st.dur), sec === P.graceSeconds - 1 ? 'graceLast' : 'graceTick']);
        }
        break;
      case 'lost':
        out.push([t, 'lost']);
        break;
      case 'draw':
        out.push([t, 'draw']);
        break;
      case 'skip':
        out.push([t, 'skip']);
        break;
      case 'evAlarm':
        out.push([t, 'evAlarm']);
        break;
      case 'evReveal':
        out.push([t, e.cat === 'chance' ? 'evChance' : e.cat === 'challenge' ? 'evChallenge' : 'evCrisis']);
        break;
      case 'evEnd':
        if (e.why === 'unlocked') out.push([t, 'evUnlock']);
        break;
    }
  }
  // 时间告急（跌破 30 秒那一下）和最后 5 秒的倒数：看发言方的显示跳过那一刻（抽样找；只在有人时间快用完的步骤里找）
  const s0 = story.at(g0);
  const s1 = story.at(g1);
  const low = P.lowTimeSeconds * 1000;
  const near = (['pro', 'con'] as Side[]).some((sd) => Math.min(s0[sd].remaining, s1[sd].remaining) <= low && Math.max(s0[sd].remaining, s1[sd].remaining) > 0);
  const prev: Record<string, number> = {};
  const prevRem: Record<string, number> = {};
  for (let t = 0; near && t <= st.dur + 1e-9; t += 1 / 30) {
    const s = story.at(gOf(m, t));
    for (const side of ['pro', 'con'] as Side[]) {
      const rem = s[side].remaining;
      const shown = Math.ceil(rem / 1000 - 1e-9);
      const before = prev[side];
      const live = s.phase === 'PLAY' && s.speaker === side;
      if (before !== undefined && shown < before && shown >= 1 && shown <= 5 && live) {
        out.push([t, shown === 1 ? 'countdownLast' : 'countdown', { k: shown, n: 5 }]);
      }
      if (prevRem[side] !== undefined && prevRem[side] >= low && rem < low && rem > 0 && live) out.push([t, 'lowTime']);
      prev[side] = shown;
      prevRem[side] = rem;
    }
  }
  out.sort((a, b) => a[0] - b[0]);
  // 快进时一串来票挤在一起：同一种音效 0.12 秒内只响一次；复活和过线同时发生时，复活晚 0.7 秒再响
  const tidy: [number, Cue, CueArg?][] = [];
  for (const c of out) {
    if (c[1] === 'revive' && out.some((o) => o[1] === 'crossed' && Math.abs(o[0] - c[0]) < 0.05)) c[0] += 0.7;
    const prevSame = tidy.filter((o) => o[1] === c[1]).pop();
    if (prevSame && c[0] - prevSame[0] < 0.12) continue;
    tidy.push(c);
  }
  return tidy.sort((a, b) => a[0] - b[0]);
});

/**
 * 评委手机「按一下投票键」的时刻（这一步的第几秒）：剧本里这位评委的票从评委那儿出发的那一刻。
 * 只在正常往前放、走过那一刻时按（main.ts），跳过去不补按。
 */
export function tapsOf(i: number): number[] {
  return TAPS[i];
}
const TAPS: number[][] = STEPS.map((st) => (st.ev ?? []).filter(([, ev]) => ev === PJ).map(([t]) => Math.max(0, t - FLY)));

/** 评委手机此刻该显示什么：哪一份状态（key 变了才重发）、比赛时间（毫秒）、立场字。这一步没有比赛就是 null */
export function phoneFeed(i: number, t: number): { key: string; state: State; now: number; stance: [string, string] | null } | null {
  const st = STEPS[i];
  const m = maps[i];
  if (!st.story || !m) return null;
  const story = STORIES[st.story];
  const g = gOf(m, t);
  const { state, k } = story.beatAt(g);
  const text = state.topic?.text ?? '';
  return { key: `${story.id}:${k}`, state, now: g * 1000, stance: STANCE[text] ?? null };
}

/** 核对用：每个故事被引擎拒绝的事件 */
export function storyReport() {
  return Object.values(STORIES).map((s) => ({ id: s.id, rejected: s.rejected, events: s.events.map((e) => `${(e.at / 1000).toFixed(2)} ${e.type}`) }));
}
