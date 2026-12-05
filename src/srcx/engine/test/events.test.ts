/**
 * 随机事件（站主 2026-12-03，方案第 12.2 节）：
 * - 只在闯关阶段自动来；本题累计发言 45–150 秒之间的一个随机时刻；第 1 关不来；一道题最多一张；来过的下一道题不来；
 *   读秒中、有人倒地时不来（到点被挡住就每 10 秒发言再看一次）；每道题按频率抽（默认 30%）；卡从启用的、满足条件的里抽。
 * - 警报 2 秒 → 揭晓 6 秒：这 8 秒所有计时停住，票照常能投。
 * - 主持人：E 立刻来一张（不管频率、冷却和第 1 关）；奖励时间里只抽奖励时间能用的卡；警报时 Esc 取消；生效以后 Ctrl Z 撤销。
 * - 每张卡的效果和条件。
 */

import { describe, expect, it } from 'vitest';
import {
  ALARM_MS,
  apply,
  CARD_MS,
  checkParams,
  currentThreshold,
  DEFAULT_EVENTS,
  DEFAULT_PARAMS,
  EVENT_CARDS,
  eventView,
  fuseRemaining,
  HOLD_MS,
  lockedSide,
  nextDeadline,
  stanceSwapped,
  windowCount,
  type EventCard,
  type EventParams,
  type Params,
} from '../index.ts';
import { Room } from './room.ts';

const S = 1000;

const EV = (more: Partial<EventParams> = {}, p: Partial<Params> = {}): Partial<Params> => ({
  ...p,
  events: { ...DEFAULT_EVENTS, on: true, cards: [...EVENT_CARDS], ...more },
});

/** 开了随机事件的房间，开始第一题 */
function room(more: Partial<EventParams> = {}, p: Partial<Params> = {}, seed = 7) {
  const r = new Room(EV(more, p), seed);
  r.do({ type: 'startMatch' });
  r.do({ type: 'startTopic' });
  return r;
}

/** 强制过关，开始下一题 */
function nextTopic(r: Room) {
  r.do({ type: 'forceClear' });
  r.do({ type: 'next' });
  r.do({ type: 'startTopic' });
}

/** 按 E 指定一张卡，走完 2 秒警报，停在揭晓那一刻 */
function trigger(r: Room, card: EventCard) {
  r.do({ type: 'triggerEvent', card });
  r.wait(ALARM_MS);
  expect(r.s.ev?.cur?.card).toBe(card);
  expect(r.s.ev?.cur?.applied).toBe(true);
}

/** 揭晓完（再 6 秒），事件进入生效 */
function settleIn(r: Room) {
  r.wait(CARD_MS);
  expect(r.s.ev?.cur?.frozen).toBe(false);
}

/** 在同一时刻投 n 票（座位轮流，跳过没票的） */
function votes(r: Room, n: number) {
  r.votes(n);
}

describe('随机事件：参数', () => {
  it('默认关；30%；★ 的卡默认启用；发言锁定 2 票、短兵相接 15 秒、白金时刻 60 秒', () => {
    const e = DEFAULT_PARAMS.events;
    expect(e.on).toBe(false);
    expect(e.chance).toBe(0.3);
    expect(e.cards).toEqual(['swap', 'lock', 'raise', 'refill', 'double', 'challenge']);
    expect([e.lockVotes, e.meleeSeconds, e.platWindow, e.doubleSeconds, e.challengeSeconds, e.challengeVotes]).toEqual([2, 15, 60, 30, 45, 4]);
  });

  it('建房时只给一部分事件参数，其他按默认补齐；校验挡掉不对的数', () => {
    const r = new Room({ events: { on: true } as EventParams });
    expect(r.s.params.events.chance).toBe(0.3);
    expect(r.s.params.events.cards.length).toBe(6);
    expect(checkParams({ ...DEFAULT_PARAMS, events: { ...DEFAULT_EVENTS, on: true, chance: 1.5 } }).ok).toBe(false);
    expect(checkParams({ ...DEFAULT_PARAMS, events: { ...DEFAULT_EVENTS, on: true, cards: ['nope' as EventCard] } }).ok).toBe(false);
    expect(checkParams({ ...DEFAULT_PARAMS, events: { ...DEFAULT_EVENTS, on: true, after: 100, before: 50 } }).ok).toBe(false);
  });

  it('没开随机事件：状态里没有事件，按 E 被拒绝', () => {
    const r = new Room();
    r.startPlay();
    expect(r.s.ev).toBeNull();
    expect(r.try({ type: 'triggerEvent' }).ok).toBe(false);
  });
});

describe('随机事件：自动触发', () => {
  it('第 1 关不来（频率 100% 也不来）', () => {
    const r = room({ chance: 1 });
    expect(r.s.ev?.due).toBeNull();
    r.speak('pro');
    r.wait(200 * S);
    expect(r.events('evAlarm')).toHaveLength(0);
  });

  it('第 2 关起按频率来：在累计发言 45–150 秒之间的随机时刻响警报', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const r = room({ chance: 1 }, {}, seed);
      nextTopic(r);
      const due = r.s.ev!.due!;
      expect(due).toBeGreaterThanOrEqual(45 * S);
      expect(due).toBeLessThanOrEqual(150 * S);
      r.speak('pro');
      r.wait(due - 1);
      expect(r.events('evAlarm')).toHaveLength(0);
      r.wait(1);
      expect(r.events('evAlarm')).toHaveLength(1);
    }
  });

  it('没人发言时不算时间：要累计发言满了才来', () => {
    const r = room({ chance: 1 });
    nextTopic(r);
    const due = r.s.ev!.due!;
    r.wait(400 * S); // 没人发言
    expect(r.events('evAlarm')).toHaveLength(0);
    r.speak('con');
    r.wait(due);
    expect(r.events('evAlarm')).toHaveLength(1);
  });

  it('频率 0：不来；来过事件的下一道题不来', () => {
    const r0 = room({ chance: 0 });
    nextTopic(r0);
    expect(r0.s.ev?.due).toBeNull();

    const r = room({ chance: 1 });
    nextTopic(r); // 第 2 关：会来
    r.speak('pro');
    r.wait(200 * S);
    expect(r.events('evReveal')).toHaveLength(1);
    nextTopic(r); // 第 3 关：冷却，不来
    expect(r.s.ev?.due).toBeNull();
    nextTopic(r); // 第 4 关：又能来
    expect(r.s.ev?.due).not.toBeNull();
  });

  it('一道题最多一张：揭晓以后本题不会再自动来', () => {
    const r = room({ chance: 1, cards: ['refill'] });
    nextTopic(r);
    r.speak('pro');
    r.votes(2);
    r.wait(400 * S);
    expect(r.events('evAlarm')).toHaveLength(1);
  });

  it('到点时有人倒地：被挡住，每 10 秒发言再看一次', () => {
    const r = room({ chance: 1, cards: ['swap'] });
    nextTopic(r);
    r.do({ type: 'setRemaining', side: 'con', ms: 0 });
    const due = r.s.ev!.due!;
    r.speak('pro');
    r.wait(due + 25 * S);
    expect(r.events('evAlarm')).toHaveLength(0);
    expect(r.s.ev!.due).toBeCloseTo(due + 30 * S, 3);
    r.do({ type: 'setRemaining', side: 'con', ms: 60 * S }); // 反方复活
    r.wait(5 * S);
    expect(r.events('evAlarm')).toHaveLength(1);
  });

  it('到点时一张满足条件的卡都没有：本题不来', () => {
    const r = room({ chance: 1, cards: ['raise'] }); // 门槛上调要票数到过线的一半
    nextTopic(r);
    r.speak('pro');
    r.wait(200 * S);
    expect(r.events('evAlarm')).toHaveLength(0);
    expect(r.s.ev!.due).toBeNull();
  });

  it('警报那 2 秒里过线：自动事件作废', () => {
    const r = room({ chance: 1, cards: ['swap'] });
    nextTopic(r);
    r.speak('pro');
    r.votes(10);
    r.wait(r.s.ev!.due! + 500);
    expect(r.events('evAlarm')).toHaveLength(1);
    r.votes(1); // 第 11 票：过线
    expect(r.s.phase).toBe('BONUS');
    expect(r.events('evCancel')).toHaveLength(1);
    expect(r.s.ev!.cur!.frozen).toBe(false);
    r.wait(10 * S);
    expect(r.events('evReveal')).toHaveLength(0);
  });
});

describe('随机事件：停表 8 秒', () => {
  it('警报和揭晓的 8 秒里钟停住、票照常能投；之后接着走', () => {
    const r = room();
    r.speak('pro');
    r.wait(10 * S);
    const pro = r.rem('pro');
    r.do({ type: 'triggerEvent', card: 'swap' });
    expect(nextDeadline(r.s)).toBe(r.t + ALARM_MS);
    r.wait(1 * S);
    r.votes(2);
    expect(r.s.voteCount).toBe(2);
    r.wait(HOLD_MS - 1 * S);
    expect(r.rem('pro')).toBeCloseTo(pro, 6);
    r.wait(3 * S);
    expect(r.rem('pro')).toBeCloseTo(pro - 3 * S, 6);
  });

  it('暂停时停表也停（暂停 10 秒，警报还在）', () => {
    const r = room();
    r.speak('pro');
    r.do({ type: 'triggerEvent', card: 'swap' });
    r.wait(500);
    r.do({ type: 'pause' });
    r.wait(10 * S);
    expect(r.s.ev!.cur!.applied).toBe(false);
    r.do({ type: 'resume' });
    r.wait(1500);
    expect(r.s.ev!.cur!.applied).toBe(true);
  });

  it('揭晓时抽的卡由警报开始时存下的随机数决定：别的端拿不到种子也抽出同一张', () => {
    const r = room({ cards: ['swap', 'melee', 'challenge', 'double'] });
    r.speak('pro');
    r.do({ type: 'triggerEvent' });
    const peek = apply({ ...r.s, rng: 0 }, { type: 'tick' }, r.t + ALARM_MS);
    r.wait(ALARM_MS);
    expect(peek.state.ev!.cur!.card).toBe(r.s.ev!.cur!.card);
  });
});

describe('随机事件：主持人', () => {
  it('E：第 1 关、频率 0 也能来；奖励时间里只抽奖励时间能用的卡', () => {
    const r = room({ chance: 0 });
    r.speak('pro');
    r.do({ type: 'triggerEvent' });
    r.wait(HOLD_MS);
    expect(r.events('evReveal')).toHaveLength(1);

    const b = room({ cards: [...EVENT_CARDS] });
    b.speak('pro');
    b.votes(11);
    expect(b.s.phase).toBe('BONUS');
    for (let i = 0; i < 6; i++) {
      const before = b.events('evReveal').length;
      b.do({ type: 'triggerEvent' });
      b.wait(ALARM_MS);
      const card = b.s.ev!.cur!.card!;
      expect(['refill', 'double', 'freeze']).toContain(card);
      expect(b.events('evReveal')).toHaveLength(before + 1);
      b.do({ type: 'undo' });
      b.wait(1);
    }
    expect(b.try({ type: 'triggerEvent', card: 'swap' }).ok).toBe(false);
  });

  it('E：已经有一张在生效时拒绝；警报在响时拒绝', () => {
    const r = room();
    r.speak('pro');
    r.do({ type: 'triggerEvent', card: 'swap' });
    expect(r.try({ type: 'triggerEvent' }).reason).toBe('busy');
    r.wait(HOLD_MS);
    expect(r.try({ type: 'triggerEvent' }).reason).toBe('busy');
  });

  it('Esc 取消警报：不生效、钟接着走、本题不再自动来；揭晓以后 Esc 不管用', () => {
    const r = room();
    r.speak('pro');
    r.do({ type: 'triggerEvent', card: 'swap' });
    r.wait(1 * S);
    r.do({ type: 'cancelEvent' });
    expect(r.s.ev!.cur!.end).toBe('cancelled');
    const pro = r.rem('pro');
    r.wait(2 * S);
    expect(r.rem('pro')).toBeCloseTo(pro - 2 * S, 6);
    expect(r.events('evReveal')).toHaveLength(0);

    r.do({ type: 'triggerEvent', card: 'swap' });
    r.wait(ALARM_MS + 1);
    expect(r.try({ type: 'cancelEvent' }).reason).toBe('revealed');
  });

  it('警报在响时 Ctrl Z = 取消', () => {
    const r = room();
    r.speak('pro');
    r.do({ type: 'triggerEvent', card: 'swap' });
    r.do({ type: 'undo' });
    expect(r.s.ev!.cur!.end).toBe('cancelled');
  });

  it('Ctrl Z 撤销生效了的事件：门槛恢复、评委的票退回、加的时间扣回、立场换回来', () => {
    const r = room();
    r.speak('pro');
    r.votes(6);
    trigger(r, 'raise');
    expect(currentThreshold(r.s)).toBe(15);
    r.do({ type: 'undo' });
    expect(currentThreshold(r.s)).toBe(11);
    expect(r.s.ev!.cur!.end).toBe('undone');
    expect(r.s.ev!.cur!.frozen).toBe(false);

    const f = room();
    f.speak('pro');
    f.votes(4);
    trigger(f, 'refill');
    expect(f.s.judges.every((j) => j.votes === 3)).toBe(true);
    settleIn(f);
    f.do({ type: 'undo' });
    expect(f.s.judges.reduce((a, j) => a + j.votes, 0)).toBe(21 - 4);

    const a = room();
    a.do({ type: 'setRemaining', side: 'con', ms: 100 * S });
    a.speak('pro');
    trigger(a, 'aid');
    expect(a.rem('con')).toBe(160 * S);
    a.do({ type: 'undo' });
    expect(a.rem('con')).toBe(100 * S);

    const w = room();
    w.speak('pro');
    trigger(w, 'swap');
    expect(stanceSwapped(w.s)).toBe(true);
    w.do({ type: 'undo' });
    expect(stanceSwapped(w.s)).toBe(false);
  });

  it('跳题、强制过关撤销时，事件跟着回来', () => {
    const r = room();
    r.speak('pro');
    trigger(r, 'swap');
    settleIn(r);
    r.do({ type: 'skip', side: 'pro' });
    expect(r.s.ev).toBeNull();
    r.do({ type: 'undo' });
    expect(stanceSwapped(r.s)).toBe(true);
  });
});

describe('随机事件：每张卡', () => {
  it('立场互换：到本题结束（过线以后也是）', () => {
    const r = room();
    r.speak('pro');
    trigger(r, 'swap');
    settleIn(r);
    expect(stanceSwapped(r.s)).toBe(true);
    r.votes(11);
    expect(r.s.phase).toBe('BONUS');
    expect(stanceSwapped(r.s)).toBe(true);
    nextTopic(r);
    expect(stanceSwapped(r.s)).toBe(false);
  });

  it('发言锁定：正在说的一方不能换人；N、P 照常；再拿 2 票解锁', () => {
    const r = room();
    r.speak('pro');
    trigger(r, 'lock');
    expect(lockedSide(r.s)).toBe('pro');
    settleIn(r);
    expect(r.try({ type: 'setSpeaker', speaker: 'con' }).reason).toBe('locked');
    r.speak('none');
    expect(r.try({ type: 'setSpeaker', speaker: 'con' }).reason).toBe('locked');
    r.do({ type: 'pause' });
    r.do({ type: 'resume' });
    r.speak('pro');
    r.votes(1);
    expect(lockedSide(r.s)).toBe('pro');
    r.votes(1);
    expect(lockedSide(r.s)).toBeNull();
    expect(r.events('evEnd').at(-1)?.why).toBe('unlocked');
    r.speak('con');
  });

  it('发言锁定：被锁的一方时间扣完倒地也解锁；只在发言中、剩 ≥ 90 秒时抽得到', () => {
    const r = room();
    r.do({ type: 'setRemaining', side: 'pro', ms: 95 * S });
    r.speak('pro');
    trigger(r, 'lock');
    settleIn(r);
    r.wait(96 * S);
    expect(lockedSide(r.s)).toBeNull();
    expect(r.events('evEnd').at(-1)?.why).toBe('down');

    const n = room({ cards: ['lock'] });
    expect(n.try({ type: 'triggerEvent' }).reason).toBe('no-card'); // 没人发言
    n.do({ type: 'setRemaining', side: 'con', ms: 80 * S });
    n.speak('con');
    expect(n.try({ type: 'triggerEvent' }).reason).toBe('no-card'); // 不到 90 秒
  });

  it('门槛上调：超过总票数的 2/3（21 → 15，开了观众票 24 → 17）；票数到过线一半以后才抽得到', () => {
    const r = room({ cards: ['raise'] });
    r.speak('pro');
    r.votes(5);
    expect(r.try({ type: 'triggerEvent' }).reason).toBe('no-card');
    r.votes(1);
    trigger(r, 'raise');
    expect(currentThreshold(r.s)).toBe(15);
    settleIn(r);
    r.votes(8);
    expect(r.s.phase).toBe('PLAY');
    r.votes(1);
    expect(r.s.phase).toBe('BONUS');
    expect(r.s.totalCells).toBe(15);

    const a = new Room(EV({ cards: ['raise'] }, { judgingMode: 'judges_plus_audience' }));
    a.do({ type: 'startMatch' });
    a.do({ type: 'startTopic', audienceReady: 20 });
    a.speak('pro');
    a.votes(7);
    trigger(a, 'raise');
    expect(currentThreshold(a.s)).toBe(17);
  });

  it('短兵相接：每次发言前 15 秒正常计时，之后钟走双倍；按 N 再接着说不重新给；对方开口才算新的一次', () => {
    const r = room();
    r.speak('pro');
    trigger(r, 'melee');
    settleIn(r);
    const p0 = r.rem('pro');
    r.wait(15 * S);
    expect(r.rem('pro')).toBeCloseTo(p0 - 15 * S, 6);
    expect(r.events('evFast')).toHaveLength(1);
    r.wait(5 * S);
    expect(r.rem('pro')).toBeCloseTo(p0 - 25 * S, 6);
    r.speak('none');
    r.wait(3 * S);
    r.speak('pro');
    r.wait(2 * S);
    expect(r.rem('pro')).toBeCloseTo(p0 - 29 * S, 6);
    r.speak('con');
    const c0 = r.rem('con');
    r.wait(10 * S);
    expect(r.rem('con')).toBeCloseTo(c0 - 10 * S, 6);
    r.speak('pro');
    const p1 = r.rem('pro');
    r.wait(16 * S);
    expect(r.rem('pro')).toBeCloseTo(p1 - 17 * S, 6);
  });

  it('短兵相接：双倍时倒地的时刻算对；过线就结束', () => {
    const r = room();
    r.do({ type: 'setRemaining', side: 'pro', ms: 25 * S });
    r.speak('pro');
    trigger(r, 'melee');
    settleIn(r);
    r.wait(15 * S); // 剩 10 秒，之后走双倍 → 5 秒后倒地
    r.wait(5 * S - 1);
    expect(r.rem('pro')).toBeGreaterThan(0);
    r.wait(1);
    expect(r.rem('pro')).toBe(0);
    expect(r.events('down')).toHaveLength(1);

    const x = room();
    x.speak('pro');
    trigger(x, 'melee');
    settleIn(x);
    x.votes(11);
    expect(x.s.ev!.cur!.end).toBe('crossed');
  });

  it('白金时刻：评委的票不限量、不扣票；同一位评委两票至少隔 3 秒；任意 60 秒发言里拿到 8 票过线', () => {
    const r = room();
    r.speak('pro');
    r.votes(3, [1]); // 1 号的 3 票都投完了，事件前的 3 票不算进窗口
    trigger(r, 'platinum');
    expect(r.s.ev!.cur!.plat!.need).toBe(8);
    settleIn(r);
    expect(r.judge(1).votes).toBe(0);
    expect(r.vote(1).ok).toBe(true); // 手里 0 票也能投
    expect(r.judge(1).votes).toBe(0);
    expect(r.vote(1).reason).toBe('too-fast');
    r.wait(3 * S);
    expect(r.vote(1).ok).toBe(true);
    // 60 秒发言里只拿到 7 票：不过线；总票数早超过 11 也不过线
    for (let i = 0; i < 9; i++) {
      r.wait(10 * S);
      r.vote(2);
    }
    expect(r.s.voteCount).toBe(3 + 2 + 9);
    expect(r.s.phase).toBe('PLAY');
    expect(windowCount(r.s)).toBeLessThan(8);
    // 窗口里第 8 票：过线；引信 = 本题全部票数；评委手里还是事件前的票
    expect(windowCount(r.s)).toBe(7);
    r.vote(3);
    expect(r.s.phase).toBe('BONUS');
    expect(r.s.totalCells).toBe(3 + 2 + 9 + 1);
    expect(r.judge(1).votes).toBe(0);
    expect(r.judge(2).votes).toBe(3);
    expect(r.judge(3).votes).toBe(3);
    expect(r.s.ev!.cur!.end).toBe('crossed');
  });

  it('白金时刻：窗口按发言时间算（没人发言时票挤在同一刻）；减票不退白金时刻里的票', () => {
    const r = room();
    r.speak('pro');
    trigger(r, 'platinum');
    settleIn(r);
    r.speak('none');
    for (const seat of [1, 2, 3, 4, 5, 6]) r.vote(seat);
    r.wait(100 * S); // 没人发言，窗口不动
    r.do({ type: 'reduceVote', seat: 6 });
    expect(r.judge(6).votes).toBe(3); // 没扣过，也不退
    expect(windowCount(r.s)).toBe(5);
    r.vote(6);
    r.vote(7);
    r.wait(3 * S);
    r.vote(1);
    expect(r.s.phase).toBe('BONUS');
  });

  it('白金时刻：只在离过线还差 3 票以上时抽得到', () => {
    const r = room({ cards: ['platinum'] });
    r.speak('pro');
    r.votes(9);
    expect(r.try({ type: 'triggerEvent' }).reason).toBe('no-card');
  });

  it('评委回满：所有评委回满；有评委用过票才抽得到', () => {
    const r = room({ cards: ['refill'] });
    r.speak('pro');
    expect(r.try({ type: 'triggerEvent' }).reason).toBe('no-card');
    r.votes(5);
    trigger(r, 'refill');
    expect(r.s.judges.every((j) => j.votes === 3)).toBe(true);
    settleIn(r);
    expect(r.s.ev!.cur!.end).toBe('applied');
  });

  it('双倍票：接下来 30 秒发言里每票算两张（闯关 +2 票，奖励时间 +2 格），然后恢复', () => {
    const r = room();
    r.speak('pro');
    trigger(r, 'double');
    r.votes(1); // 揭晓时就生效
    expect(r.s.voteCount).toBe(2);
    settleIn(r);
    r.wait(29 * S);
    r.votes(1);
    expect(r.s.voteCount).toBe(4);
    r.wait(1 * S);
    expect(r.events('evEnd').at(-1)).toMatchObject({ card: 'double', why: 'expired' });
    r.votes(1);
    expect(r.s.voteCount).toBe(5);

    const b = room();
    b.speak('pro');
    b.votes(11);
    trigger(b, 'double');
    settleIn(b);
    b.votes(1);
    expect(b.s.totalCells).toBe(13);
    // 减票：多算的那张一起减
    b.do({ type: 'reduceVote', seat: b.log.filter((e) => e.type === 'vote').at(-1)!.seat as number });
    expect(b.s.totalCells).toBe(11);
  });

  it('急救包：剩余时间少的一方 +60 秒；少的一方不到 3 分钟才抽得到；倒地的一方被救活', () => {
    const r = room({ cards: ['aid'] });
    r.speak('pro');
    expect(r.try({ type: 'triggerEvent' }).reason).toBe('no-card');
    r.do({ type: 'setRemaining', side: 'con', ms: 0 });
    trigger(r, 'aid');
    expect(r.rem('con')).toBe(60 * S);
    expect(r.events('revive')).toHaveLength(1); // 急救包把倒地的反方救活
    expect(r.s.graceElapsed).toBeNull();
  });

  it('门槛下调：过线 −2；离过线差 3 票以上才抽得到', () => {
    const r = room({ cards: ['lower'] });
    r.speak('pro');
    r.votes(9);
    expect(r.try({ type: 'triggerEvent' }).reason).toBe('no-card');
    const s = room({ cards: ['lower'] });
    s.speak('pro');
    s.votes(7);
    trigger(s, 'lower');
    expect(currentThreshold(s.s)).toBe(9);
    s.votes(2);
    expect(s.s.phase).toBe('BONUS');
  });

  it('限时挑战：45 秒发言里拿到 4 票 → 过线 −2；没拿到 → 过线 +2；期间过线算成功', () => {
    const ok = room();
    ok.speak('pro');
    trigger(ok, 'challenge');
    settleIn(ok);
    ok.votes(3);
    ok.wait(40 * S);
    ok.votes(1);
    expect(ok.events('evEnd').at(-1)).toMatchObject({ card: 'challenge', why: 'success' });
    expect(currentThreshold(ok.s)).toBe(9);

    const bad = room();
    bad.speak('pro');
    trigger(bad, 'challenge');
    settleIn(bad);
    bad.votes(3);
    bad.wait(45 * S);
    expect(bad.events('evEnd').at(-1)).toMatchObject({ card: 'challenge', why: 'fail' });
    expect(currentThreshold(bad.s)).toBe(13);
    expect(eventView(bad.s)?.stage).toBe('ended');

    const x = room();
    x.speak('pro');
    x.votes(9);
    trigger(x, 'challenge');
    x.votes(2);
    expect(x.s.phase).toBe('BONUS');
    expect(x.s.ev!.cur!.end).toBe('success');
  });

  it('引信冻结：奖励时间里按 E 才有；接下来 10 秒发言里引信不烧，剩余时间回复照常', () => {
    const r = room({ cards: ['freeze'] });
    r.speak('pro');
    expect(r.try({ type: 'triggerEvent' }).reason).toBe('no-card');
    r.votes(11);
    trigger(r, 'freeze');
    settleIn(r);
    const f0 = fuseRemaining(r.s);
    const c0 = r.rem('con');
    r.wait(10 * S);
    expect(fuseRemaining(r.s)).toBeCloseTo(f0, 6);
    expect(r.rem('con')).toBeCloseTo(c0 + 10 * S, 6);
    r.wait(2 * S);
    expect(fuseRemaining(r.s)).toBeCloseTo(f0 - 2 * S, 6);
  });
});

describe('随机事件：随机对局', () => {
  it('开了全部卡、频率 100%，随机打 90 场：每一步都满足不变量，各种卡都抽到过', () => {
    const rnd = (seed: number) => {
      let a = seed >>> 0;
      return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = Math.imul(a ^ (a >>> 15), a | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    };
    const seen = new Set<string>();
    for (let game = 0; game < 90; game++) {
      const r = rnd(game + 101);
      const pick = <T>(xs: T[]) => xs[Math.floor(r() * xs.length)];
      const room = new Room(EV({ chance: 1, after: 5, before: 40 }, { judgeCount: 3 + Math.floor(r() * 7), initialTime: 60 + Math.floor(r() * 200), targetLevels: 6 }), game);
      let vid = 0;
      for (let step = 0; step < 400 && room.s.phase !== 'WON' && room.s.phase !== 'LOST'; step++) {
        room.wait(Math.floor(r() * r() * 9000));
        const s = room.s;
        const seat = 1 + Math.floor(r() * s.params.judgeCount);
        const e = pick<Parameters<Room['try']>[0]>([
          { type: 'startMatch' },
          { type: 'startTopic' },
          { type: 'startTopic' },
          { type: 'next' },
          { type: 'setSpeaker', speaker: 'pro' },
          { type: 'setSpeaker', speaker: 'pro' },
          { type: 'setSpeaker', speaker: 'con' },
          { type: 'setSpeaker', speaker: 'con' },
          { type: 'setSpeaker', speaker: 'none' },
          { type: 'pause' },
          { type: 'resume' },
          { type: 'resume' },
          { type: 'vote', seat, voteId: `v${++vid}` },
          { type: 'vote', seat, voteId: `v${++vid}` },
          { type: 'vote', seat, voteId: `v${++vid}` },
          { type: 'proxyVote', seat, voteId: `v${++vid}` },
          { type: 'manualVote', voteId: `v${++vid}` },
          { type: 'reduceVote', seat },
          { type: 'setRemaining', side: pick(['pro', 'con'] as const), ms: pick([0, 3000, 100000]) },
          { type: 'forceClear' },
          { type: 'skip', side: pick(['pro', 'con'] as const) },
          { type: 'triggerEvent' },
          { type: 'triggerEvent' },
          { type: 'cancelEvent' },
          { type: 'undo' },
          { type: 'tick' },
        ]);
        const before = JSON.stringify(room.s);
        const res = apply(room.s, e, room.t);
        expect(JSON.stringify(room.s), '传进去的状态被改了').toBe(before);
        room.try(e);
        const x = room.s;
        const where = `第 ${game} 场第 ${step} 步 ${e.type}（${x.phase}）`;
        expect(res.state).toEqual(x);
        expect(x.pro.remaining, where).toBeGreaterThanOrEqual(0);
        expect(x.con.remaining, where).toBeGreaterThanOrEqual(0);
        for (const j of x.judges) {
          expect(j.votes, where).toBeGreaterThanOrEqual(0);
          expect(j.votes, where).toBeLessThanOrEqual(x.params.maxVotes);
        }
        if (x.phase === 'BONUS') expect(x.totalCells, where).toBeLessThanOrEqual(x.params.maxCells);
        if (x.phase === 'PLAY' && x.speaker !== 'none') expect(x[x.speaker].remaining, where).toBeGreaterThan(0);
        if (x.phase === 'PLAY' && !x.ev?.cur?.plat) expect(x.voteCount, where).toBeLessThan(currentThreshold(x));
        const c = x.ev?.cur;
        if (c?.frozen) {
          expect(c.hold, where).toBeGreaterThanOrEqual(0);
          expect(c.hold, where).toBeLessThanOrEqual(HOLD_MS);
          expect(x.phase === 'PLAY' || x.phase === 'BONUS', where).toBe(true);
        }
        if (x.phase !== 'PLAY' && x.phase !== 'BONUS') expect(!!c?.frozen, where).toBe(false);
        const d = nextDeadline(x);
        if (d !== null) expect(d, where).toBeGreaterThanOrEqual(x.now - 1e-6);
      }
      for (const em of room.log) {
        seen.add(em.type);
        if (em.type === 'evReveal') seen.add('card:' + em.card);
        if (em.type === 'evEnd') seen.add('end:' + em.why);
      }
    }
    for (const k of ['evAlarm', 'evReveal', 'evLive', 'evCancel', 'evEnd', 'evFast', 'end:expired', 'end:unlocked', 'end:crossed', 'end:success', 'end:fail']) {
      expect(seen, `没有走到 ${k}`).toContain(k);
    }
    for (const card of EVENT_CARDS) expect(seen, `没有抽到 ${card}`).toContain('card:' + card);
  }, 120_000);
});
