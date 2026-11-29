/**
 * 规则动画的分镜：12 章，每一步一句旁白、一段画面。数字从 DEFAULT_PARAMS / threshold() 取，和引擎一致。
 * 有比赛进行的那几章（时间、评委、过线、奖励时间、过关、跳题、倒地、读秒）由 story.ts 里的真引擎算；
 * 片头、关卡、挑战成功、小结是纯画面。
 *
 * frameAt(第几步, 这一步的第几秒) 是纯函数：同样的输入永远画出同一帧。这个文件不碰 DOM。
 */

import { DEFAULT_PARAMS as P, graceRemaining, inGrace, threshold, type Emitted, type Event, type Side, type State } from '../engine/index.ts';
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

/* ------------------------------------------------------------------ 章节和步骤 */

export interface Chapter {
  n: string;
  title: string;
}

export const CHAPTERS: Chapter[] = [
  { n: '01', title: '双人成行' },
  { n: '02', title: `一场比赛：${P.targetLevels} 关` },
  { n: '03', title: '时间：说话才走' },
  { n: '04', title: '评委：听到好内容就投' },
  { n: '05', title: '过线' },
  { n: '06', title: '奖励时间' },
  { n: '07', title: '过关' },
  { n: '08', title: '跳题' },
  { n: '09', title: '倒地和复活' },
  { n: '10', title: '读秒和失败' },
  { n: '11', title: '挑战成功' },
  { n: '12', title: '记住三句话' },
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
  /** 这一步里发生的事：[第几秒, 事件]（投票写成 [第几秒, 评委序号 0–6]） */
  ev?: [number, Event | number][];
  draw?: (f: Frame, t: number, x: Ctx) => void;
  /** 纯画面步骤的音效：[第几秒, 音效, 参数] */
  cues?: [number, Cue, CueArg?][];
}

/* ------------------------------------------------------------------ 故事（真引擎） */

const STORIES: Record<string, Story> = {
  // 主线：一道题从闯关到过关（第 3–7 章）
  main: new Story({ id: 'main', topics: [TOPICS[1]], setup: [{ type: 'startMatch' }, { type: 'startTopic' }] }),
  // 完美过关：开场已经 21 格，靠评委回票续满 30 格（快进）
  perfect: new Story({
    id: 'perfect',
    topics: [TOPICS[2]],
    setup: [
      { type: 'startMatch' },
      { type: 'startTopic' },
      { type: 'setSpeaker', speaker: 'pro' },
      ...seatsVotes('pf0', [0, 1, 2, 3, 4, 5, 6, 0, 1, 2, 3, 4, 5, 6, 0, 1, 2, 3, 4, 5, 6]),
    ],
  }),
  // 跳题
  skip: new Story({
    id: 'skip',
    topics: [TOPICS[3], TOPICS[0]],
    seed: 2,
    setup: [{ type: 'startMatch' }, { type: 'startTopic' }, { type: 'setSpeaker', speaker: 'pro' }, ...seatsVotes('sk0', [0, 2, 4, 5])],
  }),
  // 倒地和复活：反方只剩 7.3 秒
  down: new Story({
    id: 'down',
    topics: [TOPICS[0]],
    setup: [
      { type: 'setRemaining', side: 'pro', ms: 200_000 },
      { type: 'setRemaining', side: 'con', ms: 7300 },
      { type: 'startMatch' },
      { type: 'startTopic' },
    ],
  }),
  // 读秒：正方已经倒地，反方只剩 3.3 秒，已经 6 票。rescue = 读秒里过线，fail = 没过线
  rescue: new Story({ id: 'rescue', topics: [TOPICS[3]], setup: graceSetup('rs') }),
  fail: new Story({ id: 'fail', topics: [TOPICS[3]], setup: graceSetup('fl') }),
};

function seatsVotes(id: string, seats: number[]): Event[] {
  return seats.map((j, k) => ({ type: 'vote', seat: j + 1, voteId: `${id}-${k}` }));
}
function graceSetup(id: string): Event[] {
  return [
    { type: 'setRemaining', side: 'pro', ms: 0 },
    { type: 'setRemaining', side: 'con', ms: 3300 },
    { type: 'startMatch' },
    { type: 'startTopic' },
    ...seatsVotes(id, [0, 1, 2, 3, 4, 5]),
  ];
}
/** 读秒那两步：反方 0.3 秒开口，3.6 秒倒地 → 读秒从比赛时间 3.6 秒开始 */
const GRACE_AT = 3.6;
STORIES.rescue.add(0.3, { type: 'setSpeaker', speaker: 'con' });
STORIES.fail.add(0.3, { type: 'setSpeaker', speaker: 'con' });
// 读秒里陆续到 5 票：第 11 票在读秒第 3.3 秒到
for (const [k, g] of [4.5, 5.1, 5.7, 6.3, 6.9].entries()) STORIES.rescue.add(g, { type: 'vote', seat: [6, 0, 1, 2, 3][k] + 1, voteId: '' });
// 完美过关：回票以后接着投（发言累计 20 秒回 1 票）
for (let j = 0; j < 7; j++) STORIES.perfect.add(20.3 + j * 0.12, { type: 'vote', seat: j + 1, voteId: '' });
for (let j = 0; j < 2; j++) STORIES.perfect.add(40.3 + j * 0.12, { type: 'vote', seat: j + 1, voteId: '' });

/* ------------------------------------------------------------------ 画面零件 */

const sp = (speaker: 'pro' | 'con' | 'none'): Event => ({ type: 'setSpeaker', speaker });

/** 由比赛状态画出：双方时间、发言、票数条 / 引信、评委票位、辩题、关卡灯、横幅、光点、读秒 */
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
    // 跳题：已投的票作废，整排褪掉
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
const callout = (f: Frame, text: string, x: number, y: number, tx: number | null, ty: number | null, o: number, tone: Tone = 'ink') => {
  if (o > 0.001) f.callouts.push({ text, x, y, tx, ty, o, tone });
};
const ring = (f: Frame, x: number, y: number, w: number, h: number, o: number, tone: Tone = 'white') => {
  if (o > 0.001) f.rings.push({ x, y, w, h, o, tone });
};
const line = (f: Frame, text: string, o: number, size = 56, tone: Tone = 'ink') => {
  f.board.lines.push({ text, o, size, tone, dy: (1 - o) * 26 });
};
/** 跳题牌的中心 x */
const SKIP_CHIP = { pro: 230, con: 1688 };
/** 计时屏的位置 */
const clockAt = (side: Side) => ({ x: SIDE_X[side], y: CLOCK_Y });
const RING_CLOCK = (side: Side) => [SIDE_X[side] - 200, CLOCK_Y - 66, 400, 132] as const;
const fast = (f: Frame, x: Ctx) => {
  if (x.rate > 1.05) f.chip = { text: x.rate >= 2 ? `快进 ×${Math.round(x.rate)}` : '演示加速', o: 1 };
};

/* ------------------------------------------------------------------ 分镜 */

/** 奖励时间那几步的倍速（比赛秒 / 真实秒） */
const BONUS_RATE = 1.37;

export const STEPS: Step[] = [
  /* ================= 01 片头 ================= */
  {
    ch: 0,
    say: '这是「双人成行」：一种合作闯关的辩论玩法。',
    dur: 6,
    draw: (f, t) => {
      f.head.o = 0;
      f.title = { big: '双人成行', sub: '一种合作闯关的辩论玩法', o: fadeIn(t, 0.2, 0.9), s: 0.94 + 0.06 * ease.outCubic(t / 1.4) };
      for (const side of ['pro', 'con'] as Side[]) {
        f[side].o = fadeIn(t, 2.2, 0.6);
        f[side].slide = 1 - ease.outCubic((t - 2.2) / 1.0);
      }
    },
  },
  {
    ch: 0,
    say: '台上两位辩手：一位正方，一位反方。',
    dur: 6,
    draw: (f, t) => {
      f.title = { big: '双人成行', sub: '一种合作闯关的辩论玩法', o: fadeOut(t, 0, 0.6), s: 1 };
      show(f, { sides: 1 });
      ring(f, SIDE_X.pro - 214, 156, 428, 300, during(t, 0.7, 2.8));
      callout(f, '正方', 680, 300, SIDE_X.pro + 160, WINDOW_Y, during(t, 0.9, 6.5));
      ring(f, SIDE_X.con - 214, 156, 428, 300, during(t, 2.9, 5.6));
      callout(f, '反方', 1240, 300, SIDE_X.con - 160, WINDOW_Y, during(t, 3.1, 6.5));
    },
  },
  {
    ch: 0,
    say: '但他们不比谁赢，而是两个人一起闯关。',
    dur: 6,
    draw: (f, t) => {
      show(f, { sides: 1 });
      f.vs = { o: fadeIn(t, 0.3, 0.5), strike: ease.outCubic((t - 1.9) / 0.4), together: ease.outBack((t - 2.7) / 0.5) };
    },
  },

  /* ================= 02 一场比赛 ================= */
  {
    ch: 1,
    say: `一场比赛默认要闯 ${P.targetLevels} 关。`,
    dur: 6,
    draw: (f, t) => {
      show(f, { sides: 1, mid: fadeIn(t, 0.2, 0.5) });
      f.mid.levelsO = 1;
      f.mid.reveal = clamp((t - 0.7) / 0.16, 0, 8);
      f.mid.topic = '';
      callout(f, `默认 ${P.targetLevels} 关`, 960, 450, 960, 330, during(t, 2.4, 6.5));
    },
  },
  {
    ch: 1,
    say: '每一关，先随机抽一道辩题。',
    dur: 6,
    cues: [[0.8, 'draw']],
    draw: (f, t) => {
      show(f, { sides: 1, mid: 1 });
      f.mid.levelsO = 1;
      f.mid.topic = TOPICS[0];
      f.mid.roll = t < 0.8 ? 0 : clamp((t - 0.8) / 1.3);
      if (t < 0.8) f.mid.topic = '';
      f.mid.cur = t > 2.2 ? 0 : -1;
      callout(f, '第 1 关的辩题', 960, 450, 960, 270, during(t, 2.6, 6.5));
    },
  },
  {
    ch: 1,
    say: `这一关过了，再抽下一道；${P.targetLevels} 关全过，就是挑战成功。`,
    dur: 7,
    cues: [
      [0.9, 'cleared'],
      [2.6, 'draw'],
    ],
    draw: (f, t) => {
      show(f, { sides: 1, mid: 1 });
      f.mid.levelsO = 1;
      f.mid.lit = t > 0.9 ? 1 : 0;
      f.mid.cur = t > 0.9 ? (t > 4 ? 1 : -1) : 0;
      f.mid.topic = t < 2.6 ? TOPICS[0] : TOPICS[1];
      f.mid.prev = TOPICS[0];
      f.mid.roll = t < 2.6 ? -1 : clamp((t - 2.6) / 1.3);
      ring(f, 592, 280, 92, 56, during(t, 0.9, 2.4), 'orange');
      callout(f, `${P.targetLevels} 关全过 = 挑战成功`, 960, 450, 1290, 310, during(t, 4.3, 7.5), 'orange');
    },
  },

  /* ================= 03 时间 ================= */
  {
    ch: 2,
    say: `每人有一块自己的时间，默认 ${MIN} 分钟。`,
    dur: 6,
    story: 'main',
    g: 0,
    draw: (f, t) => {
      show(f, { sides: 1, mid: 1 });
      for (const side of ['pro', 'con'] as Side[]) f[side].clockO = fadeIn(t, 0.3, 0.6);
      line(f, `每人 ${MIN} 分钟（默认）`, fadeIn(t, 1.4), 60);
      ring(f, ...RING_CLOCK('pro'), during(t, 1.6, 6.5));
      ring(f, ...RING_CLOCK('con'), during(t, 1.6, 6.5));
    },
  },
  {
    ch: 2,
    say: '正方发言时，只有正方的时间在走。',
    dur: 6.5,
    story: 'main',
    ev: [[0.5, sp('pro')]],
    draw: (f, t) => {
      show(f, { sides: 1, mid: 1 });
      callout(f, '在走', 640, 420, clockAt('pro').x + 150, CLOCK_Y - 40, during(t, 1.3, 7), 'white');
      callout(f, '不动', 1280, 420, clockAt('con').x - 150, CLOCK_Y - 40, during(t, 2.6, 7));
    },
  },
  {
    ch: 2,
    say: '换反方说：正方的时间停下，反方的开始走。',
    dur: 6.5,
    story: 'main',
    ev: [[0.8, sp('con')]],
    draw: (f, t) => {
      show(f, { sides: 1, mid: 1 });
      callout(f, '停了', 640, 420, clockAt('pro').x + 150, CLOCK_Y - 40, during(t, 1.4, 7));
      callout(f, '在走', 1280, 420, clockAt('con').x - 150, CLOCK_Y - 40, during(t, 1.4, 7), 'white');
    },
  },
  {
    ch: 2,
    say: '没人说话的时候，两边的时间都停着。',
    dur: 6,
    story: 'main',
    ev: [[0.6, sp('none')]],
    draw: (f, t) => {
      show(f, { sides: 1, mid: 1 });
      line(f, '没人说话 → 都不走', fadeIn(t, 1.3), 56);
      callout(f, '停', 640, 420, clockAt('pro').x + 150, CLOCK_Y - 40, during(t, 1.8, 6.5));
      callout(f, '停', 1280, 420, clockAt('con').x - 150, CLOCK_Y - 40, during(t, 1.8, 6.5));
    },
  },

  /* ================= 04 评委 ================= */
  {
    ch: 3,
    say: `台下坐着 ${J} 位评委。`,
    dur: 5,
    story: 'main',
    draw: (f, t) => {
      show(f, { sides: 1, mid: 1, judges: fadeIn(t, 1.0, 0.5), bar: fadeIn(t, 2.8, 0.6) });
      f.judges.reveal = clamp((t - 1.2) / 0.14, 0, J);
      f.judges.lamps = full(J, 0);
      callout(f, `${J} 位评委（默认）`, 960, 560, 960, 760, during(t, 2.2, 6));
    },
  },
  {
    ch: 3,
    say: `每道题，每位评委手里有 ${V} 票。`,
    dur: 6,
    story: 'main',
    draw: (f, t) => {
      show(f, { sides: 1, mid: 1, judges: 1, bar: 1 });
      f.judges.lamps = f.judges.lamps.map((row, j) => row.map((v, k) => v * clamp((t - 0.5 - j * 0.12 - k * 0.09) / 0.2)));
      ring(f, judgeX(0) - 52, JUDGE.lampY - 22, 104, 44, during(t, 2.0, 6.5), 'blue');
      callout(f, `每人 ${V} 票`, 640, 560, judgeX(0) + 30, JUDGE.lampY - 26, during(t, 2.2, 6.5), 'blue');
    },
  },
  {
    ch: 3,
    say: '听到好内容，评委就按一下投一票，票数条亮一格。',
    dur: 8.5,
    story: 'main',
    ev: [
      [0.3, sp('pro')],
      [1.8, 2],
      [3.4, 5],
      [4.4, 0],
      [5.0, 1],
      [5.6, 3],
      [6.2, 4],
      [6.8, 6],
    ],
    draw: (f, t) => {
      show(f, { sides: 1, mid: 1, judges: 1, bar: 1 });
      callout(f, '听到好内容就按', 1180, 560, judgeX(2) + 20, JUDGE.headY - 30, during(t, 0.6, 3.0), 'blue');
      callout(f, '亮一格', 760, 560, cellX(0), BAR.y - 4, during(t, 2.1, 4.3), 'blue');
      callout(f, '已经 7 票', 760, 560, cellX(6), BAR.y - 4, during(t, 7.0, 9), 'blue');
    },
  },

  /* ================= 05 过线 ================= */
  {
    ch: 4,
    say: `票数要过半才「过线」：${J} 位 × ${V} 票 = ${J * V} 票，过半是 ${TH} 票。`,
    dur: 8,
    story: 'main',
    draw: (f, t) => {
      show(f, { sides: 1, mid: 1, judges: 1, bar: 1 });
      line(f, `${J} 位评委 × ${V} 票 = ${J * V} 票`, fadeIn(t, 0.5), 52);
      line(f, `过半：${TH} 票`, fadeIn(t, 2.8), 64, 'blue');
      f.bar.th = during(t, 3.0, 9);
      callout(f, '过线', 620, 470, BAR.x + TH * BAR.pitch - 3, BAR.y - 6, during(t, 3.4, 9), 'blue');
    },
  },
  {
    ch: 4,
    say: `第 ${TH} 票一到，马上「过线」！`,
    dur: 7,
    story: 'main',
    ev: [
      [0.8, 2],
      [1.5, 5],
      [2.2, 0],
      [2.6, sp('none')],
      [3.2, 1],
    ],
    draw: (f, t) => {
      show(f, { sides: 1, mid: 1, judges: 1, bar: 1 });
      f.bar.th = 1;
      callout(f, '正方说完坐下', 640, 420, clockAt('pro').x + 150, CLOCK_Y - 40, during(t, 2.6, 3.9));
    },
  },

  /* ================= 06 奖励时间 ================= */
  {
    ch: 5,
    say: '过线以后进入「奖励时间」：票数条变成一根引信。',
    dur: 7,
    story: 'main',
    rate: BONUS_RATE,
    draw: (f, t) => {
      show(f, { sides: 1, mid: 1, judges: 1, bar: 1 });
      callout(f, `引信 ${TH} 格`, 660, 500, cellX(5), BAR.y - 4, during(t, 1.2, 7.5), 'amber');
      callout(f, `每格 ${P.cellSeconds} 秒（默认）`, 1160, 500, cellX(10), BAR.y - 4, during(t, 3.2, 7.5), 'amber');
    },
  },
  {
    ch: 5,
    say: '有人说话，引信才会烧；没人说话，引信就停住。',
    dur: 8,
    story: 'main',
    rate: BONUS_RATE,
    ev: [
      [0.8, sp('con')],
      [3.4, sp('none')],
    ],
    draw: (f, t, x) => {
      show(f, { sides: 1, mid: 1, judges: 1, bar: 1 });
      fast(f, x);
      const b = f.bar.burned;
      callout(f, '有人说话 → 烧', 760, 560, cellX(Math.floor(b)), BAR.y - 4, during(t, 1.1, 3.4), 'amber');
      callout(f, '没人说话 → 停', 760, 560, cellX(Math.floor(b)), BAR.y - 4, during(t, 3.9, 8.5));
    },
  },
  {
    ch: 5,
    say: '正在说话的人，这时不扣时间。',
    dur: 6,
    story: 'main',
    rate: BONUS_RATE,
    ev: [[0.5, sp('con')]],
    draw: (f, t, x) => {
      show(f, { sides: 1, mid: 1, judges: 1, bar: 1 });
      fast(f, x);
      ring(f, ...RING_CLOCK('con'), during(t, 1.0, 7));
      callout(f, '不扣时间', 1280, 420, clockAt('con').x - 150, CLOCK_Y - 40, during(t, 1.2, 7), 'white');
    },
  },
  {
    ch: 5,
    say: '另一位的剩余时间反而往回涨，这叫「剩余时间回复」。',
    dur: 7.5,
    story: 'main',
    rate: BONUS_RATE,
    draw: (f, t, x) => {
      show(f, { sides: 1, mid: 1, judges: 1, bar: 1 });
      fast(f, x);
      ring(f, ...RING_CLOCK('pro'), during(t, 0.8, 8), 'heal');
      callout(f, '对方说 1 秒，这边 +1 秒', 700, 400, clockAt('pro').x + 150, CLOCK_Y - 40, during(t, 1.0, 8), 'heal');
    },
  },
  {
    ch: 5,
    say: '评委用掉的票，会在有人说话时慢慢回来。',
    dur: 7,
    story: 'main',
    rate: BONUS_RATE,
    draw: (f, t, x) => {
      show(f, { sides: 1, mid: 1, judges: 1, bar: 1 });
      fast(f, x);
      ring(f, judgeX(0) - 60, JUDGE.lampY - 24, judgeX(6) - judgeX(0) + 120, 48, during(t, 0.8, 7.5), 'blue');
      callout(f, `说话累计 ${P.rechargeSeconds} 秒回 1 票（默认）`, 960, 455, judgeX(3), JUDGE.lampY - 26, during(t, 1.0, 7.5), 'blue');
    },
  },
  {
    ch: 5,
    say: '奖励时间里再投一票，引信就长一格。',
    dur: 7,
    story: 'main',
    rate: BONUS_RATE,
    ev: [[2.0, 3]],
    draw: (f, t, x) => {
      show(f, { sides: 1, mid: 1, judges: 1, bar: 1 });
      fast(f, x);
      callout(f, `+1 格 = +${P.cellSeconds} 秒`, 1100, 560, cellX(TH) + 4, BAR.y - 4, during(t, 2.7, 7.5), 'amber');
    },
  },
  {
    ch: 5,
    say: '只剩最后一格时会亮红灯提醒：这时候的一票最关键。',
    dur: 6.5,
    story: 'main',
    rate: BONUS_RATE,
    ev: [[4.6, sp('none')]],
    draw: (f, t, x) => {
      show(f, { sides: 1, mid: 1, judges: 1, bar: 1 });
      fast(f, x);
      const s = x.s;
      if (s?.lastCellOn) callout(f, '最后一格', 1150, 560, cellX(s.totalCells - 1), BAR.y - 4, 1, 'red');
    },
  },

  /* ================= 07 过关 ================= */
  {
    ch: 6,
    say: '引信烧完，这一关就过了！',
    dur: 6,
    story: 'main',
    rate: BONUS_RATE,
    ev: [[0.5, sp('con')]],
    draw: (f) => {
      show(f, { sides: 1, mid: 1, judges: 1, bar: 1 });
    },
  },
  {
    ch: 6,
    say: `如果引信续满 ${P.maxCells} 格再烧完，就是「完美过关」。`,
    dur: 12,
    story: 'perfect',
    g: 0,
    rate: [
      [0, 1],
      [1.4, 12],
      [4.8, 40],
      [6.4, 6],
      [8.7, 1],
    ],
    draw: (f, t, x) => {
      show(f, { sides: 1, mid: 1, judges: 1, bar: 1 });
      fast(f, x);
      const s = x.s;
      callout(f, `已经 ${s?.totalCells ?? 0} 格`, 960, 560, cellX(Math.max(0, (s?.totalCells ?? 1) - 1)), BAR.y - 4, during(t, 0.3, 1.6), 'amber');
      if (s && s.totalCells >= P.maxCells) callout(f, `满 ${P.maxCells} 格`, 1300, 560, cellX(P.maxCells - 1), BAR.y - 4, during(t, 0, 7.6), 'amber');
    },
  },

  /* ================= 08 跳题 ================= */
  {
    ch: 7,
    say: `遇到不想辩的题，每人有 ${P.skipsPerSide} 次跳题机会。`,
    dur: 7,
    story: 'skip',
    g: 0,
    ev: [
      [1.2, sp('con')],
      [3.2, { type: 'skip', side: 'con' }],
    ],
    draw: (f, t) => {
      show(f, { sides: 1, mid: 1, judges: 1, bar: 1 });
      callout(f, `每人 ${P.skipsPerSide} 次`, 1180, 420, SKIP_CHIP.con, 204, during(t, 0.6, 3.0));
      callout(f, '反方用掉了', 1180, 420, SKIP_CHIP.con, 204, during(t, 3.4, 7.5), 'orange');
    },
  },
  {
    ch: 7,
    say: '跳过的题作废，已投的票清零；已经用掉的时间不退。',
    dur: 6.5,
    story: 'skip',
    ev: [[1.6, { type: 'startTopic' }]],
    draw: (f, t) => {
      show(f, { sides: 1, mid: 1, judges: 1, bar: 1 });
      callout(f, '票清零', 760, 560, cellX(2), BAR.y - 4, during(t, 0.4, 7));
      callout(f, '时间不退', 640, 420, clockAt('pro').x + 150, CLOCK_Y - 40, during(t, 1.6, 7));
      callout(f, '时间不退', 1280, 420, clockAt('con').x - 150, CLOCK_Y - 40, during(t, 1.6, 7));
    },
  },

  /* ================= 09 倒地和复活 ================= */
  {
    ch: 8,
    say: '时间只剩最后 5 秒时，数字会变红、一跳一跳地倒数。',
    dur: 7,
    story: 'down',
    g: 0,
    ev: [[0.5, sp('con')]],
    draw: (f, t) => {
      show(f, { sides: 1, mid: 1, judges: 1, bar: 1 });
      callout(f, '最后 5 秒', 1280, 420, clockAt('con').x - 150, CLOCK_Y - 40, during(t, 2.4, 7.5), 'red');
    },
  },
  {
    ch: 8,
    say: '走到 00:00 就「倒地」：倒地的人在闯关时不能再发言。',
    dur: 7,
    story: 'down',
    ev: [[2.8, sp('con')]],
    draw: (f, t) => {
      show(f, { sides: 1, mid: 1, judges: 1, bar: 1 });
      callout(f, '倒地', 1250, 500, clockAt('con').x - 150, CLOCK_Y - 20, during(t, 1.0, 7.5), 'red');
      f.con.noSpeak = during(t, 2.8, 7.5);
      callout(f, '不能发言', 1140, 412, SIDE_X.con - 160, 216, during(t, 3.0, 7.5), 'red');
    },
  },
  {
    ch: 8,
    say: '正方接着说。过线进入奖励时间后，正方每说一秒，倒地的反方就回复一秒。',
    dur: 8,
    story: 'down',
    ev: [[0.5, sp('pro')], ...Array.from({ length: TH }, (_, k): [number, number] => [1.3 + k * 0.17, k % J])],
    draw: (f, t) => {
      show(f, { sides: 1, mid: 1, judges: 1, bar: 1 });
      ring(f, ...RING_CLOCK('con'), during(t, 3.8, 8.5), 'heal');
    },
  },
  {
    ch: 8,
    say: '时间回来了，就是「复活」：回到闯关以后，反方又能发言了。',
    dur: 6.5,
    story: 'down',
    draw: (f, t) => {
      show(f, { sides: 1, mid: 1, judges: 1, bar: 1 });
      f.con.revive = Math.max(f.con.revive, fadeIn(t, 0.2, 0.3));
      callout(f, '复活', 1280, 420, clockAt('con').x - 150, CLOCK_Y - 40, during(t, 0.6, 7), 'green');
    },
  },

  /* ================= 10 读秒和失败 ================= */
  {
    ch: 9,
    say: `如果两个人都倒地了，就开始 ${P.graceSeconds} 秒读秒。`,
    dur: 6.5,
    story: 'fail',
    g: 0,
    draw: (f, t) => {
      show(f, { sides: 1, mid: 1, judges: 1, bar: 1 });
      callout(f, '正方已经倒地', 640, 420, clockAt('pro').x + 150, CLOCK_Y - 40, during(t, 0.3, 3.4), 'red');
      callout(f, '反方也倒地', 1280, 420, clockAt('con').x - 150, CLOCK_Y - 40, during(t, 3.7, 7), 'red');
    },
  },
  {
    ch: 9,
    say: `读秒里评委还能投票：凑够 ${TH} 票过线，就能救回来。`,
    dur: 7,
    story: 'rescue',
    g: GRACE_AT - 0.6,
    draw: (f, t) => {
      show(f, { sides: 1, mid: 1, judges: 1, bar: 1 });
      f.bar.th = 1;
      f.chip = { text: '情况一', o: 1 };
      callout(f, '救回来了！', 1180, 560, BAR.x + TH * BAR.pitch, BAR.y - 6, during(t, 4.6, 7.5), 'amber');
    },
  },
  {
    ch: 9,
    say: '要是读秒走完还没过线：挑战失败。',
    dur: 8.5,
    story: 'fail',
    g: GRACE_AT - 0.6,
    draw: (f, t) => {
      show(f, { sides: 1, mid: 1, judges: 1, bar: 1 });
      f.bar.th = 1;
      f.chip = { text: '情况二', o: 1 };
      callout(f, `还差 ${TH - 6} 票`, 640, 480, cellX(6), BAR.y - 4, during(t, 1.4, 5.2), 'blue');
    },
  },

  /* ================= 11 挑战成功 ================= */
  {
    ch: 10,
    say: `${P.targetLevels} 关全部过关，就是「挑战成功」！`,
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

  /* ================= 12 小结 ================= */
  {
    ch: 11,
    say: '记住三句话：说话才扣时间；评委的票推着过线；过线以后，引信烧完就过关。',
    dur: 9.5,
    draw: (f, t) => {
      f.summary = [
        { n: '1', text: '说话才扣时间', o: fadeIn(t, 0.6, 0.6) },
        { n: '2', text: '评委的票推着过线', o: fadeIn(t, 3.0, 0.6) },
        { n: '3', text: '过线以后，引信烧完就过关', o: fadeIn(t, 5.6, 0.6) },
      ];
    },
  },
  {
    ch: 11,
    say: '好了，比赛开始！',
    dur: 5,
    cues: [[0.4, 'matchStart']],
    draw: (f, t) => {
      f.head.o = 0;
      f.title = { big: '双人成行', sub: '比赛开始！', o: fadeIn(t, 0.2, 0.8), s: 0.94 + 0.06 * ease.outCubic(t / 1.4) };
      for (const side of ['pro', 'con'] as Side[]) {
        f[side].o = fadeIn(t, 0.6, 0.6);
      }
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
  st.draw?.(f, t, x);
  // 镜头：只有辩手和辩题的几章，整块往下挪到画面中间（没有计时屏时挪得更多）；章节交接时镜头慢慢移过去
  const lerpCam = (A: Frame['cam'], B: Frame['cam'], k: number) => ({ s: A.s + (B.s - A.s) * k, y: A.y + (B.y - A.y) * k });
  const ID = { s: 1, y: 0 };
  if (st.ch <= 1 || st.ch === 10 || i === STEPS.length - 1) f.cam = { ...CAM_A };
  if (st.ch === 2) f.cam = i === CHAPTER_FIRST[2] ? lerpCam(CAM_A, CAM_B, ease.inOut(t / 0.9)) : { ...CAM_B };
  if (i === CHAPTER_FIRST[3]) f.cam = lerpCam(CAM_B, ID, ease.inOut(t / 1.2));
  if (i === CHAPTER_FIRST[10]) f.cam = lerpCam(ID, CAM_A, ease.inOut(t / 1.0));
  return f;
}

/** 镜头（以舞台 y 150 为基准放大）：A = 只有辩手和辩题，B = 加上计时屏 */
const CAM_A = { s: 1.04, y: 160 };
const CAM_B = { s: 1.04, y: 104 };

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
    }
  }
  // 最后 5 秒的倒数：看发言方的显示从 6 跳到 5、4……1 的那一刻（抽样找；只在有人时间快用完的步骤里找）
  const s0 = story.at(g0);
  const s1 = story.at(g1);
  const near = (['pro', 'con'] as Side[]).some((sd) => Math.min(s0[sd].remaining, s1[sd].remaining) <= 7000 && Math.max(s0[sd].remaining, s1[sd].remaining) > 0);
  const prev: Record<string, number> = {};
  for (let t = 0; near && t <= st.dur + 1e-9; t += 1 / 30) {
    const s = story.at(gOf(m, t));
    for (const side of ['pro', 'con'] as Side[]) {
      const shown = Math.ceil(s[side].remaining / 1000 - 1e-9);
      const before = prev[side];
      if (before !== undefined && shown < before && shown >= 1 && shown <= 5 && s.phase === 'PLAY' && s.speaker === side) {
        out.push([t, shown === 1 ? 'countdownLast' : 'countdown', { k: shown, n: 5 }]);
      }
      prev[side] = shown;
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

/** 核对用：每个故事被引擎拒绝的事件 */
export function storyReport() {
  return Object.values(STORIES).map((s) => ({ id: s.id, rejected: s.rejected, events: s.events.map((e) => `${(e.at / 1000).toFixed(2)} ${e.type}`) }));
}
