/**
 * 随机事件（站主 2026-12-03，方案第 12.2 节）。规则引擎的一部分：engine.ts 在推进时间、投票、换发言方、过线、撤销这些地方调这里的函数，
 * 这里只改传进来的 ctx.s（engine 已经深拷贝过），和 engine 一样是纯函数。
 *
 * 一张事件的一生：
 * - 警报（2 秒）→ 揭晓（6 秒，揭晓那一刻抽卡、生效）。这 8 秒里所有计时停住（像暂停），票照常能投。
 * - 生效：有的卡立刻生效完（评委回满、急救包），有的按「接下来 x 秒发言」走完（双倍票、限时挑战、引信冻结），
 *   有的到过线（发言锁定、门槛、短兵相接、白金时刻），立场互换到本题结束。
 * - 「接下来 x 秒发言」按本题累计发言时间算（TopicEvents.spoken：有人发言、没暂停、没在停表时才走）。
 *
 * 抽卡用的随机数在警报开始时就抽好存进状态（LiveEvent.roll）：大屏、评委手机本机推进到揭晓那一刻，抽出来的卡和服务器一样。
 */

import { currentThreshold, fuseRemaining, inGrace, isDown } from './derive.ts';
import { audienceMode, EVENT_CARDS, eventParams, ms } from './params.ts';
import type { Emitted, EventCard, EventEnd, LiveEvent, Rejection, Side, Speaker, State } from './types.ts';

/** 警报 2 秒，事件卡 6 秒；这 8 秒停表 */
export const ALARM_MS = 2000;
export const CARD_MS = 6000;
export const HOLD_MS = ALARM_MS + CARD_MS;
/** 自动事件到点时被挡住（有人倒地、读秒）：每 10 秒发言再看一次 */
const RETRY_MS = 10_000;
const EPS = 1e-6;

type Ctx = { s: State; out: Emitted[] };
type Result = { ok: true } | Rejection;

/** engine.ts 借给这里用的零件 */
export interface Kit {
  enterBonus(ctx: Ctx): void;
  settle(ctx: Ctx, manual: boolean): void;
  setRemaining(ctx: Ctx, side: Side, value: number): number;
}

const OK: Result = { ok: true };
const no = (reason: string, message: string): Rejection => ({ ok: false, reason, message });
const emit = (ctx: Ctx, type: string, extra: Record<string, unknown> = {}) => ctx.out.push({ type, at: ctx.s.now, ...extra });
const sideName = (x: Side) => (x === 'pro' ? '正方' : '反方');

/* ================================================================== 卡 */

export type EventCat = 'crisis' | 'chance' | 'challenge';

export interface CardInfo {
  name: string;
  cat: EventCat;
  /** 横幅上的英文小字 */
  en: string;
  /** 奖励时间里主持人按 E 能抽到 */
  bonus: boolean;
  /** 揭晓就生效完，没有持续的状态 */
  instant: boolean;
  /** 站主定的默认启用（★） */
  star: boolean;
}

export const CARD_INFO: Record<EventCard, CardInfo> = {
  swap: { name: '立场互换', cat: 'crisis', en: 'STANCE SWAP', bonus: false, instant: false, star: true },
  lock: { name: '发言锁定', cat: 'crisis', en: 'FLOOR LOCK', bonus: false, instant: false, star: true },
  raise: { name: '门槛上调', cat: 'crisis', en: 'BAR RAISED', bonus: false, instant: false, star: true },
  melee: { name: '短兵相接', cat: 'crisis', en: 'CLOSE QUARTERS', bonus: false, instant: false, star: false },
  platinum: { name: '白金时刻', cat: 'crisis', en: 'PLATINUM MINUTE', bonus: false, instant: false, star: false },
  refill: { name: '评委回满', cat: 'chance', en: 'FULL RELOAD', bonus: true, instant: true, star: true },
  double: { name: '双倍票', cat: 'chance', en: 'DOUBLE VOTES', bonus: true, instant: false, star: true },
  aid: { name: '急救包', cat: 'chance', en: 'FIRST AID', bonus: false, instant: true, star: false },
  lower: { name: '门槛下调', cat: 'chance', en: 'BAR LOWERED', bonus: false, instant: false, star: false },
  challenge: { name: '限时挑战', cat: 'challenge', en: 'TIMED CHALLENGE', bonus: false, instant: false, star: true },
  freeze: { name: '引信冻结', cat: 'chance', en: 'FUSE FREEZE', bonus: true, instant: false, star: false },
};

export const CAT_NAME: Record<EventCat, string> = { crisis: '危机', chance: '机遇', challenge: '挑战' };
export const CAT_EN: Record<EventCat, string> = { crisis: 'CRISIS', chance: 'CHANCE', challenge: 'CHALLENGE' };

/** 只在闯关阶段有用的卡：过线就结束 */
const PLAY_ONLY: ReadonlySet<EventCard> = new Set(['lock', 'raise', 'melee', 'platinum', 'lower', 'challenge']);

/* ================================================================== 查询 */

export const eventsOn = (s: State) => !!s.params.events?.on;

const live = (s: State) => s.phase === 'PLAY' || s.phase === 'BONUS';

/** 过线用的总票数：评委的票，加上这道题开了、而且能帮过线的观众票 */
export function crossTotal(s: State): number {
  const p = s.params;
  const aud = !!s.aud?.on && audienceMode(p) && p.audienceScope !== 'fuse';
  return p.judgeCount * p.maxVotes + (aud ? p.audienceVotes : 0);
}
/** 门槛上调：超过总票数的 2/3（21 → 15；24 → 17） */
export const raisedThreshold = (s: State) => Math.floor((crossTotal(s) * 2) / 3) + 1;
/** 白金时刻：窗口里要超过总票数的 1/3（21 → 8；24 → 9） */
export const platinumNeed = (s: State) => Math.floor(crossTotal(s) / 3) + 1;

/** 本题最近一张事件（含已经结束的）；不在题里是 null */
export const lastEvent = (s: State): LiveEvent | null => (live(s) ? (s.ev?.cur ?? null) : null);

/** 还没结束的这张（警报中、揭晓中、生效中） */
export function curEvent(s: State): LiveEvent | null {
  const c = lastEvent(s);
  return c && !c.end ? c : null;
}

/** 正在停表（警报 + 揭晓的 8 秒） */
export const holding = (s: State) => !!lastEvent(s)?.frozen;
/** 警报在响（还没揭晓） */
export const alarming = (s: State) => {
  const c = lastEvent(s);
  return !!c && c.frozen && !c.applied;
};

function liveCard(s: State, card: EventCard): LiveEvent | null {
  const c = lastEvent(s);
  return c && c.applied && !c.end && c.card === card ? c : null;
}

/** 立场互换中：大屏立场牌、评委端的立场字对调 */
export const stanceSwapped = (s: State) => !!liveCard(s, 'swap');
/** 发言锁定中被锁的一方 */
export const lockedSide = (s: State): Side | null => (s.phase === 'PLAY' ? (liveCard(s, 'lock')?.side ?? null) : null);
/** 白金时刻：评委的票不限量（不扣票） */
export const platinumOn = (s: State) => s.phase === 'PLAY' && !!liveCard(s, 'platinum');
/** 双倍票生效中 */
export const doubleOn = (s: State) => !!liveCard(s, 'double');
/** 引信冻结中（奖励时间里引信不烧） */
export const fuseFrozen = (s: State) => s.phase === 'BONUS' && !!liveCard(s, 'freeze');

/** 发言方的钟走多快：短兵相接这一次发言过了正常计时的秒数，走双倍 */
export function speakRate(s: State): number {
  const m = s.phase === 'PLAY' ? liveCard(s, 'melee') : null;
  return m?.turn && m.turn.fast && m.turn.side === s.speaker ? 2 : 1;
}

/** 白金时刻：最近一个窗口里的票数 */
export function windowCount(s: State): number {
  const pl = s.phase === 'PLAY' ? liveCard(s, 'platinum') : null;
  if (!pl?.plat || !s.ev) return 0;
  const cut = s.ev.spoken - ms(eventParams(s.params).platWindow);
  let n = 0;
  for (const v of pl.plat.votes) if (v.t >= cut - EPS) n++;
  return n;
}

/** 白金时刻：这位评委下一票还要等多少毫秒（防连点）；0 = 现在就能投 */
export function platinumWait(s: State, seat: number): number {
  const pl = platinumOn(s) ? liveCard(s, 'platinum') : null;
  const last = pl?.plat?.last[String(seat)];
  if (last === undefined) return 0;
  return Math.max(0, last + ms(eventParams(s.params).platGap) - s.now);
}

/** 这张卡现在能不能抽（方案第 12.2 节每张卡的条件）。manual = 主持人按 E */
export function eligible(s: State, card: EventCard, manual: boolean): boolean {
  const e = eventParams(s.params);
  if (!e.cards.includes(card)) return false;
  const p = s.params;
  if (s.phase === 'BONUS') {
    if (!manual || !CARD_INFO[card].bonus) return false;
    if (card === 'refill') return s.judges.some((j) => j.votes < p.maxVotes);
    if (card === 'double') return s.totalCells < p.maxCells;
    return card === 'freeze';
  }
  if (s.phase !== 'PLAY' || card === 'freeze') return false;
  const th = currentThreshold(s);
  const short = th - s.voteCount;
  switch (card) {
    case 'swap':
    case 'melee':
    case 'double':
    case 'challenge':
      return true;
    case 'lock':
      return s.speaker !== 'none' && s[s.speaker].remaining >= ms(e.lockMinSeconds) - EPS;
    case 'raise':
      return s.voteCount * 2 >= th && raisedThreshold(s) > th;
    case 'platinum':
      return short >= 3;
    case 'refill':
      return s.judges.some((j) => j.votes < p.maxVotes);
    case 'aid':
      return Math.min(s.pro.remaining, s.con.remaining) < ms(e.aidBelow) - EPS;
    case 'lower':
      return short >= 3 && th > 1;
  }
  return false;
}

export const eligibleCards = (s: State, manual: boolean): EventCard[] => EVENT_CARDS.filter((c) => eligible(s, c, manual));

/* ================================================================== 随机数（和 engine.ts 抽题用的同一个 mulberry32、同一个种子状态） */

function roll(s: State): number {
  const t = (s.rng + 0x6d2b79f5) >>> 0;
  let r = Math.imul(t ^ (t >>> 15), t | 1);
  r ^= r + Math.imul(r ^ (r >>> 7), r | 61);
  s.rng = t;
  return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
}

/* ================================================================== 本题开始 / 结束 */

/** 开始本题：建本题的事件状态；按频率抽这道题来不来、什么时候来（第 1 关不来；来过事件的下一道题不来） */
export function startEvents(ctx: Ctx) {
  const s = ctx.s;
  if (!eventsOn(s)) {
    s.ev = null;
    return;
  }
  const e = eventParams(s.params);
  s.ev = { seq: s.topicSeq, spoken: 0, due: null, thr: null, cur: null };
  if (s.clearedCount < 1 || s.evLastSeq === s.topicSeq - 1 || !(e.chance > 0) || !e.cards.some((c) => c !== 'freeze')) return;
  if (roll(s) >= e.chance) return;
  s.ev.due = ms(e.after) + roll(s) * Math.max(0, ms(e.before) - ms(e.after));
}

/** 本题结束（过关、失败）：事件全部收起 */
export function endEvents(ctx: Ctx) {
  const ev = ctx.s.ev;
  if (!ev) return;
  ev.due = null;
  const c = ev.cur;
  if (c) {
    if (!c.end) c.end = 'over';
    c.frozen = false;
    c.hold = 0;
  }
}

/* ================================================================== 推进时间 */

/** flow 的一段：停表时只走停表，返回 true（其他计时都停着） */
export function evHold(s: State, dt: number): boolean {
  if (!holding(s)) return false;
  const c = s.ev!.cur!;
  c.hold = Math.max(0, c.hold - dt);
  return true;
}

/** flow 的一段（不在停表）：累计发言时间；短兵相接记这一次发言说了多久 */
export function evSpeak(s: State, dt: number) {
  const ev = s.ev;
  if (!ev || s.speaker === 'none' || !live(s)) return;
  ev.spoken += dt;
  const m = s.phase === 'PLAY' ? liveCard(s, 'melee') : null;
  if (m?.turn && m.turn.side === s.speaker) m.turn.ms += dt;
}

/** 停表时：下一个到点就是揭晓或者停表结束；不在停表是 null */
export function evHoldDeadline(s: State): number | null {
  if (!holding(s)) return null;
  const c = s.ev!.cur!;
  return s.now + Math.max(0, c.applied ? c.hold : c.hold - CARD_MS);
}

/** 不在停表时，事件自己的到点时刻（都按发言时间，没人发言就不走） */
export function evDeadlines(s: State, times: number[]) {
  const ev = s.ev;
  if (!ev || !live(s) || s.speaker === 'none') return;
  const e = eventParams(s.params);
  if (s.phase === 'PLAY' && ev.due !== null && !curEvent(s)) times.push(s.now + Math.max(0, ev.due - ev.spoken));
  const c = curEvent(s);
  if (c?.applied) {
    if (c.until !== null) times.push(s.now + Math.max(0, c.until - ev.spoken));
    if (c.card === 'melee' && s.phase === 'PLAY' && c.turn && !c.turn.fast && c.turn.side === s.speaker) {
      times.push(s.now + Math.max(0, ms(e.meleeSeconds) - c.turn.ms));
    }
  }
}

/** 处理「现在」到点的事件。返回是否真的处理了什么 */
export function evFire(ctx: Ctx, kit: Kit): boolean {
  const s = ctx.s;
  const ev = s.ev;
  if (!ev || !live(s)) return false;
  const e = eventParams(s.params);
  const c = ev.cur;
  if (c && c.frozen) {
    if (!c.applied && c.hold <= CARD_MS + EPS) {
      c.hold = CARD_MS;
      reveal(ctx, kit);
      return true;
    }
    if (c.applied && c.hold <= EPS) {
      c.frozen = false;
      c.hold = 0;
      if (!c.end && c.card && CARD_INFO[c.card].instant) c.end = 'applied';
      emit(ctx, 'evLive', { card: c.card });
      return true;
    }
    return false;
  }
  let did = false;
  if (c && c.applied && !c.end) {
    if (c.until !== null && ev.spoken >= c.until - EPS) {
      expire(ctx, c, kit);
      did = true;
    } else if (c.card === 'melee' && s.phase === 'PLAY' && c.turn && !c.turn.fast && c.turn.side === s.speaker && c.turn.ms >= ms(e.meleeSeconds) - EPS) {
      c.turn.fast = true;
      emit(ctx, 'evFast', { side: c.turn.side });
      did = true;
    }
  }
  // 自动事件到点：被挡住（有人倒地、读秒）就 10 秒发言以后再看；一张卡都不满足就本题不来
  if (s.phase === 'PLAY' && ev.due !== null && !curEvent(s) && ev.spoken >= ev.due - EPS) {
    did = true;
    if (isDown(s, 'pro') || isDown(s, 'con') || inGrace(s)) ev.due += RETRY_MS;
    else if (!eligibleCards(s, false).length) ev.due = null;
    else startAlarm(ctx, false);
  }
  return did;
}

/* ================================================================== 来一张 */

function startAlarm(ctx: Ctx, manual: boolean, want?: EventCard) {
  const s = ctx.s;
  const ev = s.ev!;
  ev.due = null;
  ev.cur = {
    card: null,
    manual,
    ...(want ? { want } : {}),
    roll: roll(s),
    hold: HOLD_MS,
    frozen: true,
    applied: false,
    from: ev.spoken,
    until: null,
    end: null,
  };
  emit(ctx, 'evAlarm', manual ? { host: true } : {});
}

/** 揭晓：在这一刻满足条件的卡里抽一张（用警报开始时抽好的随机数），立刻生效。一张都不满足就作废 */
function reveal(ctx: Ctx, kit: Kit) {
  const s = ctx.s;
  const ev = s.ev!;
  const c = ev.cur!;
  const list = eligibleCards(s, c.manual);
  const card = c.want && list.includes(c.want) ? c.want : list.length ? list[Math.min(list.length - 1, Math.floor(c.roll * list.length))] : null;
  if (!card) {
    c.end = 'cancelled';
    c.frozen = false;
    c.hold = 0;
    emit(ctx, 'evCancel', { why: 'none' });
    return;
  }
  const e = eventParams(s.params);
  const p = s.params;
  c.card = card;
  c.applied = true;
  c.from = ev.spoken;
  s.evLastSeq = s.topicSeq;
  const th = currentThreshold(s);
  const info: Record<string, unknown> = { card, cat: CARD_INFO[card].cat };
  let after: 'cross' | 'settle' | null = null;
  switch (card) {
    case 'lock':
      c.side = s.speaker as Side;
      c.got = 0;
      c.need = e.lockVotes;
      Object.assign(info, { side: c.side, need: c.need });
      break;
    case 'raise':
      c.prevThr = ev.thr;
      ev.thr = Math.max(th, raisedThreshold(s));
      Object.assign(info, { from: th, thr: ev.thr });
      break;
    case 'lower':
      c.prevThr = ev.thr;
      ev.thr = Math.max(1, th - e.lowerDelta);
      Object.assign(info, { from: th, thr: ev.thr });
      after = 'cross';
      break;
    case 'melee':
      c.turn = { side: s.speaker === 'none' ? null : s.speaker, ms: 0, fast: false };
      break;
    case 'platinum':
      c.plat = { votes: [], last: {}, free: {}, need: platinumNeed(s) };
      Object.assign(info, { need: c.plat.need });
      break;
    case 'refill':
      c.adds = s.judges.map((j) => {
        const a = p.maxVotes - j.votes;
        j.votes = p.maxVotes;
        j.recharge = 0;
        return a;
      });
      Object.assign(info, { votes: c.adds.reduce((a, b) => a + b, 0) });
      break;
    case 'double':
      c.until = ev.spoken + ms(e.doubleSeconds);
      c.extra = [];
      break;
    case 'aid': {
      const pr = s.pro.remaining;
      const co = s.con.remaining;
      const side: Side = Math.abs(pr - co) < 1 ? ((c.roll * 9973) % 1 < 0.5 ? 'pro' : 'con') : pr < co ? 'pro' : 'con';
      const before = s[side].remaining;
      c.side = side;
      c.add = ms(e.aidSeconds);
      s[side].remaining = before + c.add;
      Object.assign(info, { side, seconds: e.aidSeconds });
      if (before <= 0) ctx.out.push({ type: 'revive', at: s.now, side });
      after = 'settle';
      break;
    }
    case 'challenge':
      c.until = ev.spoken + ms(e.challengeSeconds);
      c.got = 0;
      c.need = e.challengeVotes;
      c.prevThr = ev.thr;
      Object.assign(info, { need: c.need });
      break;
    case 'freeze':
      c.until = ev.spoken + ms(e.freezeSeconds);
      break;
    case 'swap':
      break;
  }
  s.undo = { kind: 'event', seq: ev.seq };
  emit(ctx, 'evReveal', c.manual ? { ...info, host: true } : info);
  if (after === 'cross') crossCheck(ctx, kit);
  if (after === 'settle') kit.settle(ctx, false);
}

/** 按发言时间走完的卡到点：双倍票、引信冻结结束；限时挑战没拿够 → 失败，过线 +delta */
function expire(ctx: Ctx, c: LiveEvent, kit: Kit) {
  const s = ctx.s;
  if (c.card === 'challenge') {
    const e = eventParams(s.params);
    const ev = s.ev!;
    const from = currentThreshold(s);
    ev.thr = Math.min(Math.max(1, crossTotal(s)), from + e.challengeDelta);
    c.end = 'fail';
    emit(ctx, 'evEnd', { card: c.card, why: 'fail', thr: ev.thr, from });
    crossCheck(ctx, kit);
    return;
  }
  c.end = 'expired';
  emit(ctx, 'evEnd', { card: c.card, why: 'expired' });
}

/* ================================================================== 主持人 */

/** E：立刻来一张（不管频率、冷却和第 1 关，只看卡的条件；奖励时间里只抽奖励时间能用的卡） */
export function triggerEvent(ctx: Ctx, want?: EventCard): Result {
  const s = ctx.s;
  if (!eventsOn(s)) return no('events-off', '这场没有开随机事件（建房时在「随机事件」里打开）');
  if (!live(s)) return no('phase', '只能在闯关阶段或奖励时间里来事件');
  if (want !== undefined && !EVENT_CARDS.includes(want)) return no('bad-card', '没有这张事件卡');
  if (!s.ev || s.ev.seq !== s.topicSeq) s.ev = { seq: s.topicSeq, spoken: 0, due: null, thr: null, cur: null };
  const c = s.ev.cur;
  if (c?.frozen) return no('busy', c.applied ? '事件卡正在揭晓' : '事件警报已经在响了');
  if (c && !c.end && c.card) return no('busy', `「${CARD_INFO[c.card].name}」还在生效，结束以后才能再来一张`);
  const list = eligibleCards(s, true);
  if (!list.length) {
    return no(
      'no-card',
      s.phase === 'BONUS' ? '奖励时间里能用的卡（评委回满、双倍票、引信冻结）现在都没启用或者不满足条件' : '启用的事件卡现在都不满足条件',
    );
  }
  if (want && !list.includes(want)) return no('not-eligible', `「${CARD_INFO[want].name}」现在不满足条件`);
  startAlarm(ctx, true, want);
  return OK;
}

/** Esc（警报响着的 2 秒里）：取消这张。本题之后也不再自动来 */
export function cancelEvent(ctx: Ctx): Result {
  const c = lastEvent(ctx.s);
  if (!c || !c.frozen || c.end) return no('no-alarm', '现在没有在响的事件警报');
  if (c.applied) return no('revealed', `「${c.card ? CARD_INFO[c.card].name : '事件'}」已经揭晓生效了；要撤销按 Ctrl Z`);
  c.end = 'cancelled';
  c.frozen = false;
  c.hold = 0;
  emit(ctx, 'evCancel', { host: true });
  return OK;
}

/** Ctrl Z 撤销一张生效了的事件：恢复它改过的字段（过线票数、评委手里的票、加的时间、多算的票），不倒流时间 */
export function undoEvent(ctx: Ctx, seq: number, kit: Kit): Result {
  const s = ctx.s;
  const ev = s.ev;
  const c = lastEvent(s);
  if (!ev || ev.seq !== seq || !c || !c.applied || !c.card) return no('too-late', '这道题已经结束，事件不能再撤销');
  if (c.end === 'undone' || c.end === 'over') return no('too-late', '这张事件已经撤销过了');
  const p = s.params;
  const card = c.card;
  switch (card) {
    case 'raise':
    case 'lower':
    case 'challenge':
      ev.thr = c.prevThr ?? null;
      break;
    case 'refill':
      c.adds?.forEach((a, i) => {
        const j = s.judges[i];
        if (j) j.votes = Math.max(0, j.votes - a);
      });
      break;
    case 'double': {
      let n = 0;
      for (const x of c.extra ?? []) if (x.phase === s.phase) n++;
      if (s.phase === 'PLAY') s.voteCount = Math.max(0, s.voteCount - n);
      else {
        // 引信只减还没烧到的格子（留着正在烧的那一格）
        const room = Math.max(0, Math.floor((fuseRemaining(s) + EPS) / ms(p.cellSeconds)) - 1);
        s.totalCells -= Math.min(n, room);
      }
      c.extra = [];
      break;
    }
    case 'aid':
      if (c.side && c.add) kit.setRemaining(ctx, c.side, Math.max(0, s[c.side].remaining - c.add));
      break;
    default:
      // 立场互换、发言锁定、短兵相接、白金时刻、引信冻结：停下就是撤销（白金时刻里评委本来就没扣票）
      break;
  }
  c.end = 'undone';
  c.frozen = false;
  c.hold = 0;
  emit(ctx, 'undo', { kind: 'event', card, manual: true });
  crossCheck(ctx, kit);
  kit.settle(ctx, true);
  return OK;
}

/** Ctrl Z 正赶上警报在响：当成取消 */
export const undoIsCancel = (s: State) => alarming(s);

/* ================================================================== 投票 */

export interface VoteMode {
  /** 白金时刻：评委的票不扣 */
  free: boolean;
  /** 双倍票 */
  x2: boolean;
  reject?: Rejection;
}

/** 投票之前：这一票怎么算。manual = 主控代投 / 手动票（不受白金时刻的连点限制） */
export function voteMode(s: State, seat: number | null, manual: boolean): VoteMode {
  const pl = s.phase === 'PLAY' ? liveCard(s, 'platinum') : null;
  const x2 = doubleOn(s);
  if (pl?.plat && seat !== null) {
    if (!manual) {
      const wait = platinumWait(s, seat);
      if (wait > EPS) {
        const gap = eventParams(s.params).platGap;
        return { free: true, x2, reject: no('too-fast', `白金时刻：同一位评委两票之间至少隔 ${gap} 秒`) };
      }
    }
    return { free: true, x2 };
  }
  return { free: false, x2 };
}

/** 一票计入以后：白金时刻记窗口，双倍票记多算的那张，发言锁定、限时挑战记进度；闯关阶段再看过没过线 */
export function afterVote(ctx: Ctx, seat: number | null, vm: VoteMode, manual: boolean, x2Applied: boolean, kit: Kit) {
  const s = ctx.s;
  const ev = s.ev;
  const c = curEvent(s);
  if (ev && c?.applied) {
    const e = eventParams(s.params);
    if (c.card === 'platinum' && s.phase === 'PLAY' && c.plat) {
      c.plat.votes.push({ t: ev.spoken, seat });
      const cut = ev.spoken - ms(e.platWindow);
      while (c.plat.votes.length && c.plat.votes[0].t < cut - EPS) c.plat.votes.shift();
      if (seat !== null) {
        if (!manual) c.plat.last[String(seat)] = s.now;
        if (vm.free) c.plat.free[String(seat)] = (c.plat.free[String(seat)] ?? 0) + 1;
      }
    }
    if (c.card === 'double' && x2Applied) (c.extra ??= []).push({ seat, phase: s.phase === 'BONUS' ? 'BONUS' : 'PLAY' });
    if ((c.card === 'lock' || c.card === 'challenge') && s.phase === 'PLAY') {
      c.got = (c.got ?? 0) + 1;
      if (c.got >= (c.need ?? 1)) {
        if (c.card === 'lock') {
          c.end = 'unlocked';
          emit(ctx, 'evEnd', { card: 'lock', why: 'unlocked', side: c.side });
        } else {
          c.end = 'success';
          const from = currentThreshold(s);
          ev.thr = Math.max(1, from - e.challengeDelta);
          emit(ctx, 'evEnd', { card: 'challenge', why: 'success', thr: ev.thr, from });
        }
      }
    }
  }
  crossCheck(ctx, kit);
}

/** 闯关阶段看过没过线：白金时刻看窗口，其他看总票数 */
export function crossCheck(ctx: Ctx, kit: Kit) {
  const s = ctx.s;
  if (s.phase !== 'PLAY') return;
  const pl = liveCard(s, 'platinum');
  if (pl?.plat) {
    if (windowCount(s) >= pl.plat.need) kit.enterBonus(ctx);
    return;
  }
  if (s.voteCount >= currentThreshold(s)) kit.enterBonus(ctx);
}

/**
 * 减票（§10.1）之前：白金时刻里投的票不扣评委的票，减的时候也不退；双倍票里的那一票多算的一张一起减；
 * 发言锁定、限时挑战的进度退一票。返回要不要退票给评委、要多减几张。
 */
export function reduceMode(ctx: Ctx, seat: number | null): { refund: boolean; extra: number } {
  const s = ctx.s;
  const c = lastEvent(s);
  let refund = true;
  let extra = 0;
  if (!c?.applied || c.end === 'undone') return { refund, extra };
  if (c.card === 'platinum' && s.phase === 'PLAY' && c.plat && seat !== null && !c.end) {
    const k = String(seat);
    if ((c.plat.free[k] ?? 0) > 0) {
      c.plat.free[k] -= 1;
      refund = false;
      for (let i = c.plat.votes.length - 1; i >= 0; i--) {
        if (c.plat.votes[i].seat === seat) {
          c.plat.votes.splice(i, 1);
          break;
        }
      }
    }
  }
  if (c.card === 'double' && c.extra) {
    const ph = s.phase === 'BONUS' ? 'BONUS' : 'PLAY';
    const i = c.extra.map((x) => x.seat === seat && x.phase === ph).lastIndexOf(true);
    const roomOk = ph === 'PLAY' || fuseRemaining(s) >= 2 * ms(s.params.cellSeconds) - EPS;
    if (i >= 0 && roomOk) {
      c.extra.splice(i, 1);
      extra = 1;
    }
  }
  if ((c.card === 'lock' || c.card === 'challenge') && !c.end && s.phase === 'PLAY' && c.got) c.got -= 1;
  return { refund, extra };
}

/* ================================================================== 其他钩子 */

/** 换发言方之前（主控的意图）：发言锁定中，只能换成被锁的这一方或者无人发言 */
export function speakerCheck(s: State, sp: Speaker): Rejection | null {
  const c = s.phase === 'PLAY' ? liveCard(s, 'lock') : null;
  if (!c?.side || sp === 'none' || sp === c.side) return null;
  const left = Math.max(0, (c.need ?? 0) - (c.got ?? 0));
  return no('locked', `发言锁定：${sideName(c.side)}还要再拿 ${left} 票（或者过线）才能换人`);
}

/** 发言方变了：短兵相接换成对方开口，算新的一次发言（中间按无人发言再接着说不算） */
export function onSpeaker(s: State, sp: Speaker) {
  const m = s.phase === 'PLAY' ? liveCard(s, 'melee') : null;
  if (m?.turn && sp !== 'none' && sp !== m.turn.side) m.turn = { side: sp, ms: 0, fast: false };
}

/** 过线：只在闯关阶段有用的卡结束；自动事件的警报正在响就作废；本题不再自动来 */
export function onCrossed(ctx: Ctx) {
  const s = ctx.s;
  const ev = s.ev;
  if (!ev) return;
  ev.due = null;
  const c = ev.cur;
  if (!c || c.end) return;
  if (!c.applied) {
    if (!c.manual) {
      c.end = 'cancelled';
      c.frozen = false;
      c.hold = 0;
      emit(ctx, 'evCancel', { why: 'crossed' });
    }
    return;
  }
  if (c.card && PLAY_ONLY.has(c.card)) {
    c.end = c.card === 'challenge' ? 'success' : 'crossed';
    emit(ctx, 'evEnd', { card: c.card, why: 'crossed' });
  }
}

/** 剩余时间变了以后（倒地、改时间）：被锁的一方倒地就解锁 */
export function onSettle(ctx: Ctx) {
  const s = ctx.s;
  const c = s.phase === 'PLAY' ? liveCard(s, 'lock') : null;
  if (c?.side && isDown(s, c.side)) {
    c.end = 'down';
    emit(ctx, 'evEnd', { card: 'lock', why: 'down', side: c.side });
  }
}

/* ================================================================== 给界面的 */

export type EventStage = 'alarm' | 'card' | 'on' | 'ended';

export interface EventView {
  stage: EventStage;
  card: EventCard | null;
  info: CardInfo | null;
  manual: boolean;
  /** 一句话规则（带这一场的具体数字） */
  line: string;
  /** 持续多久（横幅右边的小字） */
  dur: string;
  /** 停表还剩多少毫秒（警报 + 揭晓） */
  hold: number;
  /** 按发言时间走的卡：还剩多少毫秒、一共多少毫秒 */
  left: number | null;
  span: number | null;
  /** 发言锁定、限时挑战：拿到几票 / 要几票 */
  got: number | null;
  need: number | null;
  /** 发言锁定：被锁的一方；急救包：加时间的一方 */
  side: Side | null;
  /** 结束的原因（stage = ended） */
  end: EventEnd | null;
  /** 白金时刻：窗口里几票 / 要几票、窗口几秒 */
  win: number | null;
  winNeed: number | null;
  winSecs: number | null;
  /** 短兵相接：这一次发言是谁、说了多少毫秒、正常计时多少毫秒、是不是已经双倍 */
  turn: { side: Side | null; ms: number; of: number; fast: boolean } | null;
  /** 改过线的卡：现在的过线票数 */
  thr: number | null;
  /** 立场互换中 */
  swapped: boolean;
}

/** 这张卡的一句话规则和持续多久（带这一场的数字）。th = 揭晓以后的过线票数 */
export function cardText(s: State, card: EventCard, side: Side | null, th: number): { line: string; dur: string } {
  const e = eventParams(s.params);
  const sd = side ? sideName(side) : '发言方';
  switch (card) {
    case 'swap':
      return { line: '正反双方交换立场，辩到本题结束', dur: '到本题结束' };
    case 'lock':
      return { line: `${sd}不能换人：再拿 ${e.lockVotes} 票或者过线才能坐下`, dur: `再拿 ${e.lockVotes} 票` };
    case 'raise':
      return { line: `本题过线改成超过总票数的 2/3：${th} 票`, dur: '到过线' };
    case 'melee':
      return { line: `每次发言只有前 ${e.meleeSeconds} 秒正常计时，之后钟走双倍`, dur: '到过线' };
    case 'platinum':
      return { line: `任意连续 ${e.platWindow} 秒发言里拿到 ${platinumNeed(s)} 票就过线 · 评委的票不限量`, dur: '到过线' };
    case 'refill':
      return { line: '所有评委手里的票立刻回满', dur: '立即生效' };
    case 'double':
      return { line: `接下来 ${e.doubleSeconds} 秒发言里，每张票算两张`, dur: `${e.doubleSeconds} 秒` };
    case 'aid':
      return { line: `${sd}剩余时间 +${e.aidSeconds} 秒`, dur: '立即生效' };
    case 'lower':
      return { line: `本题过线 −${e.lowerDelta}：${th} 票`, dur: '到过线' };
    case 'challenge':
      return { line: `${e.challengeSeconds} 秒发言里拿到 ${e.challengeVotes} 票：过线 −${e.challengeDelta}；拿不到：过线 +${e.challengeDelta}`, dur: `${e.challengeSeconds} 秒` };
    case 'freeze':
      return { line: `接下来 ${e.freezeSeconds} 秒发言里引信不烧，剩余时间回复照常`, dur: `${e.freezeSeconds} 秒` };
  }
}

/** 本题最近这张事件给界面看的样子；没有是 null */
export function eventView(s: State): EventView | null {
  const c = lastEvent(s);
  const ev = s.ev;
  if (!c || !ev) return null;
  const e = eventParams(s.params);
  const stage: EventStage = c.end && !c.frozen ? 'ended' : c.frozen ? (c.applied ? 'card' : 'alarm') : 'on';
  const card = c.card;
  const th = currentThreshold(s);
  const side = c.side ?? null;
  const t = card ? cardText(s, card, side, th) : { line: '', dur: '' };
  const timed = c.until !== null && c.applied;
  const pl = card === 'platinum' && c.plat ? c.plat : null;
  return {
    stage,
    card,
    info: card ? CARD_INFO[card] : null,
    manual: c.manual,
    line: t.line,
    dur: t.dur,
    hold: c.frozen ? c.hold : 0,
    left: timed ? Math.max(0, c.until! - ev.spoken) : null,
    span: timed ? c.until! - c.from : null,
    got: card === 'lock' || card === 'challenge' ? (c.got ?? 0) : null,
    need: card === 'lock' || card === 'challenge' ? (c.need ?? null) : null,
    side,
    end: c.end,
    win: pl ? windowCount(s) : null,
    winNeed: pl ? pl.need : null,
    winSecs: pl ? e.platWindow : null,
    turn: card === 'melee' && c.turn ? { side: c.turn.side, ms: c.turn.ms, of: ms(e.meleeSeconds), fast: c.turn.fast } : null,
    thr: card === 'raise' || card === 'lower' || card === 'challenge' ? th : null,
    swapped: stanceSwapped(s),
  };
}
