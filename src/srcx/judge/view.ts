/**
 * 评委端要显示的东西，全部由「现在」的状态推出来（纯函数，不碰界面）。
 * 「现在」的状态 = apply(view.state, tick, 服务器时间)，在 app.tsx 里每 ~100 毫秒算一次。
 * 规则以 docs/shuangrenchengxing-spec.md v0.2 为准：§6 票与引信、§10.2 评委端。
 */

import {
  clockText,
  currentThreshold,
  doubleOn,
  eventParams,
  eventView,
  fuseRemaining,
  graceRemaining,
  inGrace,
  lastCellWarning,
  platinumOn,
  platinumWait,
  stanceSwapped,
  type EventView,
  type JudgeState,
  type Phase,
  type Speaker,
  type State,
} from '../engine/index.ts';

export type Link = 'connecting' | 'open' | 'reconnecting' | 'closed';

/** 灯色，一种颜色一份差事（DESIGN.md）：蓝 = 票，琥珀 = 引信 / 奖励时间 / 注意，红 = 告警 / 最后一格，橙 = 过关，白 = 其他 */
export type Tone = 'off' | 'white' | 'blue' | 'amber' | 'red' | 'orange';

export interface Slot {
  /** ready = 手里有这张票；charging = 正在回的那一张；used = 投出去了 */
  kind: 'ready' | 'charging' | 'used';
  /** 回充进度 0–1（只有 charging 有意义） */
  progress: number;
  /** 回充停着：没人发言或者暂停（§6.4 回票随发言时间累积） */
  stalled: boolean;
}

export interface Cell {
  /** spare = 这一格现在用不上（闯关阶段过线以后的格子） */
  kind: 'spare' | 'empty' | 'vote' | 'fuse' | 'burnt';
  /** 正在烧的那一格烧掉了多少（0–1），只有一格有 */
  burn: number;
}

export interface Bar {
  mode: 'vote' | 'fuse';
  /** 格子；maxCells 太多时（> 40）是 null，画成一根连续的条 */
  cells: Cell[] | null;
  /** 连续条用：亮着的比例、过线标记的位置（都是 0–1） */
  fill: number;
  mark: number | null;
  /** 读数：闯关「7 / 11」，奖励时间「00:23」 */
  count: number;
  of: number;
  clock: string | null;
}

export interface Model {
  phase: Phase;
  phaseWord: string;
  phaseTone: Tone;
  /** 「第 n / of 关」；入场时没有 */
  level: { n: number; of: number } | null;
  topic: string | null;
  speaker: Speaker;
  paused: boolean;
  /** 读秒还剩几秒（向上取整）；不在读秒时 null */
  grace: number | null;
  me: JudgeState | null;
  maxVotes: number;
  slots: Slot[];
  /** 闯关阶段三票都投完了：保护罩扣下来罩住票位（DESIGN.md 橙色保护罩） */
  allUsed: boolean;
  bar: Bar;
  lastCell: boolean;
  full: boolean;
  /** 能不能投 */
  can: boolean;
  /** 不能投的原因（能投时是 null） */
  why: string | null;
  /** 能投时的一句提示 */
  hint: string | null;
  /** 大按键上的字 */
  legend: string;
  /** 随机事件（方案第 12.2 节）：警报 / 揭晓 / 生效中的那一张；解除了是 null */
  event: EventView | null;
  /** 白金时刻：票不限量；wait = 自己下一票还要等多少毫秒（两票之间隔 gap 毫秒） */
  platinum: boolean;
  wait: number;
  gap: number;
  /** 双倍票生效中 */
  double: boolean;
  /** 立场互换中：正方说反方的立场 */
  swapped: boolean;
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

export function phaseWord(s: State): [string, Tone] {
  switch (s.phase) {
    case 'LOBBY':
      return ['等待入场', 'off'];
    case 'DRAW':
      return ['抽题', 'white'];
    case 'PLAY': {
      const g = graceRemaining(s);
      if (inGrace(s) && g !== null) return [`读秒 ${Math.ceil(g / 1000)}`, 'red'];
      return ['闯关中', 'white'];
    }
    case 'BONUS':
      return ['奖励时间', 'amber'];
    case 'CLEARED':
      return [s.lastClear?.perfect ? '完美过关' : '过关', 'orange'];
    case 'WON':
      return ['挑战成功', 'white'];
    case 'LOST':
      return ['挑战失败', 'red'];
    default:
      return ['', 'off'];
  }
}

function bar(s: State): Bar {
  const p = s.params;
  const M = p.maxCells;
  const th = currentThreshold(s);
  const cellMs = p.cellSeconds * 1000;
  const compact = M > 40;

  // 奖励时间：引信。过关和通关以后：引信停在烧完的样子（强制过关时 totalCells 可能是 0）
  if (s.phase === 'BONUS' || s.phase === 'CLEARED' || s.phase === 'WON') {
    const T = s.phase === 'BONUS' ? s.totalCells : 0;
    const cells: Cell[] | null = compact
      ? null
      : Array.from({ length: M }, (_, i) => {
          if (i >= T) return { kind: 'empty', burn: 0 };
          const f = clamp01((s.burned - i * cellMs) / cellMs);
          if (f >= 1) return { kind: 'burnt', burn: 1 };
          return { kind: 'fuse', burn: f };
        });
    const rem = fuseRemaining(s);
    return { mode: 'fuse', cells, fill: Math.max(0, T * cellMs - s.burned) / (M * cellMs), mark: null, count: T, of: M, clock: clockText(rem) };
  }

  // 入场、抽题、闯关、失败：票数条。过线以后的格子在闯关阶段用不上，画成备用键帽（DESIGN.md 票数条）
  const lit = s.phase === 'PLAY' || s.phase === 'LOST' ? s.voteCount : 0;
  const cells: Cell[] | null = compact
    ? null
    : Array.from({ length: M }, (_, i) => {
        if (i >= th) return { kind: 'spare', burn: 0 };
        return { kind: i < lit ? 'vote' : 'empty', burn: 0 };
      });
  return { mode: 'vote', cells, fill: lit / M, mark: th / M, count: lit, of: th, clock: null };
}

function slots(s: State, me: JudgeState | null): Slot[] {
  const max = s.params.maxVotes;
  if (!me) return Array.from({ length: max }, () => ({ kind: 'used' as const, progress: 0, stalled: true }));
  const charging = s.phase === 'BONUS' && me.votes < max;
  const stalled = s.paused || s.speaker === 'none';
  return Array.from({ length: max }, (_, i) => {
    if (i < me.votes) return { kind: 'ready', progress: 1, stalled: false };
    if (charging && i === me.votes)
      return { kind: 'charging', progress: clamp01(me.recharge / (s.params.rechargeSeconds * 1000)), stalled };
    return { kind: 'used', progress: 0, stalled: false };
  });
}

/** 按连接状态和「现在」的状态算出整个画面。live = null：还没收到第一份状态。 */
export function model(live: State, seat: number, link: Link): Model {
  const s = live;
  const p = s.params;
  const me = s.judges.find((j) => j.seat === seat) ?? null;
  const [word, tone] = phaseWord(s);
  const full = s.phase === 'BONUS' && s.totalCells >= p.maxCells;
  const lastCell = lastCellWarning(s);
  const g = graceRemaining(s);
  const grace = s.phase === 'PLAY' && inGrace(s) && g !== null ? Math.ceil(g / 1000) : null;

  let why: string | null = null;
  if (link === 'connecting') why = '正在连接房间，连上以后才能投票';
  else if (link === 'reconnecting') why = '网络断了，正在重连；连上之前不能投票';
  else if (link === 'closed') why = '和房间的连接已经断开';
  else if (!me) why = `本场没有 ${seat} 号评委座位（评委人数可能改少了），请找主持人`;
  else if (s.phase === 'LOBBY') why = '比赛还没开始，开始以后才能投票';
  else if (s.phase === 'DRAW') why = '正在抽题，本题开始以后才能投票';
  else if (s.phase === 'CLEARED') why = '本题已过关，下一题开始以后才能投票';
  else if (s.phase === 'WON') why = '挑战成功，比赛结束。辛苦了';
  else if (s.phase === 'LOST') why = '挑战失败，比赛结束。辛苦了';
  else if (full) why = `引信已满（${p.maxCells} 格），这一题不能再投了`;
  else if (me.votes <= 0 && !platinumOn(s)) {
    if (s.phase === 'PLAY') why = `${p.maxVotes} 票都投出了。闯关阶段不回票，过线进入奖励时间以后才开始回票`;
    else if (s.paused) why = '票用完了。现在暂停着，回票也停着';
    else if (s.speaker === 'none') why = '票用完了。回票随发言时间走，现在没人发言，回票停着';
    else why = `票用完了。有人发言时每 ${p.rechargeSeconds} 秒回 1 票`;
  }

  // 随机事件：白金时刻票不扣、两票隔几秒；双倍票一张算两张
  const ev = eventView(s);
  const evLive = ev && ev.stage !== 'ended' ? ev : null;
  const plat = platinumOn(s); // 揭晓那一刻就生效（停表的 6 秒里也不扣票）
  const gap = eventParams(p).platGap * 1000;
  const wait = plat && me ? platinumWait(s, seat) : 0;
  const dbl = doubleOn(s);

  let hint: string | null = null;
  if (!why) {
    if (grace !== null) hint = `读秒 ${grace} 秒：还差 ${Math.max(0, currentThreshold(s) - s.voteCount)} 票过线`;
    else if (lastCell) hint = `最后一格！投一票给引信续 ${p.cellSeconds} 秒`;
    else if (s.paused) hint = '已暂停：计时停着，仍然可以投票';
    else if (evLive && evLive.stage !== 'on') hint = '随机事件揭晓中：全场停表，仍然可以投票';
    else if (plat) hint = `白金时刻：票不限量，同一位评委两票之间隔 ${gap / 1000} 秒`;
    else if (dbl) hint = s.phase === 'BONUS' ? `双倍票：每一票给引信续 ${p.cellSeconds * 2} 秒` : '双倍票：每一票算两张';
    else if (s.phase === 'BONUS') hint = `奖励时间：每一票给引信续 ${p.cellSeconds} 秒`;
    else hint = '听到好内容就投';
  }

  const level =
    s.phase === 'LOBBY'
      ? null
      : { n: Math.min(p.targetLevels, s.phase === 'CLEARED' || s.phase === 'WON' ? s.clearedCount : s.clearedCount + 1), of: p.targetLevels };

  return {
    phase: s.phase,
    phaseWord: word,
    phaseTone: tone,
    level,
    topic: s.topic?.text ?? null,
    speaker: s.speaker,
    paused: s.paused,
    grace,
    me,
    maxVotes: p.maxVotes,
    slots: slots(s, me),
    allUsed: !!me && s.phase === 'PLAY' && me.votes <= 0 && !plat,
    bar: bar(s),
    lastCell,
    full,
    can: !why && wait <= 0,
    why,
    hint,
    legend: full ? '已满' : '投票',
    event: evLive,
    platinum: plat,
    wait,
    gap,
    double: dbl,
    swapped: stanceSwapped(s),
  };
}
