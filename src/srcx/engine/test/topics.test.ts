/**
 * 观众选题（站主 2026-12-03，方案第 12.1 节）：
 * - 题库点赞：权重 = 1 + (k − 1) × 赞 ÷ 最多的赞（k 默认 3）；没人点赞时等概率；抽题、跳题后的抽题、重抽都按权重；
 * - 限时三选一：先抽 3 道备选，倒计时（默认 20 秒，跳题以后减半）；票最多的当选，平票在平票的几道里抽，没人投按权重抽；
 * - 观众投稿：审过的题进题库（标观众题）；「下一题用它」。
 * 赞数、票数由服务器数，引擎只按传进来的数抽。
 */

import { describe, expect, it } from 'vitest';
import { checkParams, DEFAULT_PARAMS, likeWeights, type Params, type Topic } from '../index.ts';
import { dispatch, newDoc } from '../../room/doc.ts';
import { Room, TOPICS } from './room.ts';

const S = 1000;
const PICK: Partial<Params> = { topicPick: true };
const LIKES: Partial<Params> = { topicLikes: true };

const topics = (ids: string[]): Topic[] => ids.map((id) => ({ id, text: id, speechForm: 'alternate' }));

describe('观众选题：参数', () => {
  it('三项都默认关；每人 3 赞、加成上限 3、三选一 20 秒、每人 2 条稿', () => {
    expect(DEFAULT_PARAMS).toMatchObject({
      topicLikes: false,
      likesPerPerson: 3,
      likeBoost: 3,
      topicPick: false,
      pickSeconds: 20,
      topicSubmit: false,
      submitsPerPerson: 2,
    });
  });

  it('参数校验：每人 1–10 赞、三选一 5–60 秒', () => {
    const p = { ...DEFAULT_PARAMS, topicLikes: true, topicPick: true, topicSubmit: true } as Params;
    expect(checkParams(p).ok).toBe(true);
    expect(checkParams({ ...p, likesPerPerson: 0 }).ok).toBe(false);
    expect(checkParams({ ...p, likesPerPerson: 11 }).ok).toBe(false);
    expect(checkParams({ ...p, pickSeconds: 4 }).ok).toBe(false);
    expect(checkParams({ ...p, pickSeconds: 61 }).ok).toBe(false);
    expect(checkParams({ ...p, pickSeconds: 5 }).ok).toBe(true);
    // 关着的功能不查它的数
    expect(checkParams({ ...p, topicPick: false, pickSeconds: 999 }).ok).toBe(true);
  });
});

describe('题库点赞：权重', () => {
  const p = { ...DEFAULT_PARAMS, topicLikes: true } as Params;

  it('权重 = 1 + (k − 1) × 赞 ÷ 最多的赞', () => {
    expect(likeWeights(p, topics(['a', 'b', 'c', 'd']), { a: 10, b: 5, c: 0 })).toEqual([3, 2, 1, 1]);
    expect(likeWeights({ ...p, likeBoost: 5 }, topics(['a', 'b']), { a: 4, b: 1 })).toEqual([5, 2]);
  });

  it('没人点赞、或者没开点赞：等概率', () => {
    expect(likeWeights(p, topics(['a', 'b']), {})).toEqual([1, 1]);
    expect(likeWeights(p, topics(['a', 'b']), undefined)).toEqual([1, 1]);
    expect(likeWeights({ ...p, topicLikes: false }, topics(['a', 'b']), { a: 9 })).toEqual([1, 1]);
  });

  it('没人点赞时抽出来的题和原来一模一样（同样的种子）', () => {
    for (const seed of [1, 7, 99]) {
      const a = new Room({}, seed);
      const b = new Room(LIKES, seed);
      a.do({ type: 'startMatch' });
      b.do({ type: 'startMatch', likes: {} });
      expect(b.s.topic?.id).toBe(a.s.topic?.id);
      a.do({ type: 'redraw' });
      b.do({ type: 'redraw', likes: {} });
      expect(b.s.topic?.id).toBe(a.s.topic?.id);
    }
  });

  it('赞多的抽中得多：30 道题里 t5 有赞（权重 3）→ 抽中约 3/32，没赞的约 1/32', () => {
    let hot = 0;
    let cold = 0;
    const N = 4000;
    for (let seed = 1; seed <= N; seed++) {
      const r = new Room(LIKES, seed);
      r.do({ type: 'startMatch', likes: { t5: 12, t9: 0 } });
      if (r.s.topic?.id === 't5') hot++;
      if (r.s.topic?.id === 't6') cold++;
    }
    expect(hot / N).toBeGreaterThan(0.075);
    expect(hot / N).toBeLessThan(0.115);
    expect(cold / N).toBeGreaterThan(0.018);
    expect(cold / N).toBeLessThan(0.05);
  });

  it('没开点赞：主控台（或谁）带来的赞不算', () => {
    let hot = 0;
    for (let seed = 1; seed <= 2000; seed++) {
      const r = new Room({}, seed);
      r.do({ type: 'startMatch', likes: { t5: 100 } });
      if (r.s.topic?.id === 't5') hot++;
    }
    expect(hot / 2000).toBeLessThan(0.055);
  });

  it('跳题以后的抽题、过关后的下一题、重抽都按权重（只有一道有权重时它最常出）', () => {
    const count = { skip: 0, next: 0, redraw: 0 };
    const N = 1500;
    const likes = { t3: 50 };
    for (let seed = 1; seed <= N; seed++) {
      const r = new Room({ ...LIKES, likeBoost: 20 }, seed);
      r.do({ type: 'startMatch' });
      const first = r.s.topic!.id;
      if (first === 't3') continue;
      r.do({ type: 'redraw', likes });
      if (r.s.topic?.id === 't3') count.redraw++;
    }
    for (let seed = 1; seed <= N; seed++) {
      const r = new Room({ ...LIKES, likeBoost: 20 }, seed);
      r.startPlay();
      if (r.s.topic?.id === 't3') continue;
      r.speak('pro');
      r.do({ type: 'skip', side: 'pro', likes });
      if (r.s.topic?.id === 't3') count.skip++;
    }
    for (let seed = 1; seed <= N; seed++) {
      const r = new Room({ ...LIKES, likeBoost: 20 }, seed);
      r.startPlay();
      if (r.s.topic?.id === 't3') continue;
      r.do({ type: 'forceClear' });
      r.do({ type: 'next', likes });
      if (r.s.topic?.id === 't3') count.next++;
    }
    // 权重 20 / (20 + 28) ≈ 0.42；等概率才 0.034
    for (const k of ['skip', 'next', 'redraw'] as const) expect(count[k] / N).toBeGreaterThan(0.3);
  });
});

describe('限时三选一', () => {
  function startPick(more: Partial<Params> = {}, seed = 7) {
    const r = new Room({ ...PICK, ...more }, seed);
    r.do({ type: 'startMatch' });
    return r;
  }

  it('抽题时先抽 3 道备选，题还没定，备选还在题库里；20 秒到点截止', () => {
    const r = startPick();
    const pk = r.s.pick!;
    expect(pk.cands).toHaveLength(3);
    expect(new Set(pk.cands.map((t) => t.id)).size).toBe(3);
    expect(pk).toMatchObject({ round: 1, secs: 20, left: 20 * S, closed: false, winner: null });
    expect(r.s.topic).toBeNull();
    expect(r.s.pool).toHaveLength(TOPICS.length);
    expect(r.events('pickStart')[0]).toMatchObject({ round: 1, seconds: 20 });
    // 还在选，不能开始
    expect(r.try({ type: 'startTopic' })).toMatchObject({ ok: false, reason: 'picking' });
    r.wait(19.9 * S);
    expect(r.s.pick!.closed).toBe(false);
    r.wait(0.2 * S);
    expect(r.s.pick!.closed).toBe(true);
    expect(r.events('pickClosed')).toHaveLength(1);
  });

  it('票最多的当选：拿出题库、记为用过，然后能开始本题（备选清掉）', () => {
    const r = startPick();
    const [a, b, c] = r.s.pick!.cands.map((t) => t.id);
    r.wait(20 * S);
    r.do({ type: 'pickTopic', tally: { [a]: 3, [b]: 9, [c]: 1 } });
    expect(r.s.topic?.id).toBe(b);
    expect(r.s.pick).toMatchObject({ winner: b, how: 'votes', among: [b], tally: [3, 9, 1] });
    expect(r.s.pool.some((t) => t.id === b)).toBe(false);
    expect(r.s.pool.some((t) => t.id === a)).toBe(true);
    expect(r.s.used).toContain(b);
    expect(r.events('pickResult')[0]).toMatchObject({ topicId: b, how: 'votes' });
    expect(r.events('draw').at(-1)).toMatchObject({ topicId: b, pick: 'votes' });
    r.do({ type: 'startTopic' });
    expect(r.s.pick).toBeNull();
    expect(r.s.phase).toBe('PLAY');
  });

  it('主持人提前截止（Enter）：还没到点也能定', () => {
    const r = startPick();
    const [a] = r.s.pick!.cands.map((t) => t.id);
    r.wait(5 * S);
    r.do({ type: 'pickTopic', tally: { [a]: 1 } });
    expect(r.s.topic?.id).toBe(a);
    expect(r.try({ type: 'pickTopic', tally: { [a]: 1 } }).ok).toBe(false);
  });

  it('平票：在平票的几道里抽；同样的种子结果一样', () => {
    const winners = new Set<string>();
    for (let seed = 1; seed <= 60; seed++) {
      const r = startPick({}, seed);
      const [a, b, c] = r.s.pick!.cands.map((t) => t.id);
      r.do({ type: 'pickTopic', tally: { [a]: 4, [b]: 4, [c]: 2 } });
      expect([a, b]).toContain(r.s.topic!.id);
      expect(r.s.pick).toMatchObject({ how: 'tie', among: [a, b] });
      winners.add(r.s.topic!.id === a ? 'a' : 'b');
      const again = startPick({}, seed);
      again.do({ type: 'pickTopic', tally: { [a]: 4, [b]: 4, [c]: 2 } });
      expect(again.s.topic!.id).toBe(r.s.topic!.id);
    }
    expect(winners.size).toBe(2);
  });

  it('没人投：在备选里按权重抽（three 道都可能）', () => {
    const r = startPick();
    const ids = r.s.pick!.cands.map((t) => t.id);
    r.wait(20 * S);
    r.do({ type: 'pickTopic', tally: {} });
    expect(ids).toContain(r.s.topic!.id);
    expect(r.s.pick).toMatchObject({ how: 'random', among: ids });
  });

  it('开了点赞：备选按赞加权抽', () => {
    let hit = 0;
    const N = 800;
    for (let seed = 1; seed <= N; seed++) {
      const r = new Room({ ...PICK, ...LIKES, likeBoost: 10 }, seed);
      r.do({ type: 'startMatch', likes: { t2: 7 } });
      if (r.s.pick!.cands.some((t) => t.id === 't2')) hit++;
    }
    // 不加权约 3/30 = 0.1；权重 10 时第一张就有 10/39 ≈ 0.26
    expect(hit / N).toBeGreaterThan(0.4);
  });

  it('跳题以后的那一轮倒计时减半', () => {
    const r = startPick();
    r.do({ type: 'pickTopic', tally: {} });
    r.do({ type: 'startTopic' });
    r.speak('pro');
    r.do({ type: 'skip', side: 'pro' });
    expect(r.s.pick).toMatchObject({ round: 2, secs: 10, left: 10 * S });
    r.wait(10 * S);
    expect(r.s.pick!.closed).toBe(true);
  });

  it('R 换一组备选：新的一轮，尽量不重复，倒计时重来；撤销换回原来那一轮', () => {
    const r = startPick();
    const before = r.s.pick!;
    r.wait(8 * S);
    r.do({ type: 'redraw' });
    const after = r.s.pick!;
    expect(after.round).toBe(2);
    expect(after.left).toBe(20 * S);
    expect(after.cands.filter((t) => before.cands.some((x) => x.id === t.id))).toHaveLength(0);
    r.do({ type: 'undo' });
    expect(r.s.pick!.round).toBe(1);
    expect(r.s.pick!.cands.map((t) => t.id)).toEqual(before.cands.map((t) => t.id));
  });

  it('选出来以后按 R：再开一轮（选出来的那道已经用过，不回题库）', () => {
    const r = startPick();
    r.do({ type: 'pickTopic', tally: {} });
    const won = r.s.topic!.id;
    r.do({ type: 'redraw' });
    expect(r.s.topic).toBeNull();
    expect(r.s.pick).toMatchObject({ round: 2, closed: false });
    expect(r.s.pool.some((t) => t.id === won)).toBe(false);
  });

  it('暂停时倒计时不走', () => {
    const r = startPick();
    r.wait(5 * S);
    r.do({ type: 'pause' });
    r.wait(60 * S);
    expect(r.s.pick!.closed).toBe(false);
    expect(r.s.pick!.left).toBeCloseTo(15 * S);
    r.do({ type: 'resume' });
    r.wait(15 * S);
    expect(r.s.pick!.closed).toBe(true);
  });

  it('手动输入题目会取消这一轮；撤销换回来', () => {
    const r = startPick();
    r.do({ type: 'setTopic', text: '主持人自己出的题' });
    expect(r.s.pick).toBeNull();
    expect(r.s.topic?.text).toBe('主持人自己出的题');
    r.do({ type: 'undo' });
    expect(r.s.pick?.round).toBe(1);
    expect(r.s.topic).toBeNull();
  });

  it('题库只剩 1 道：不开三选一，直接抽', () => {
    const r = new Room(PICK);
    r.do({ type: 'setPool', topics: ['唯一一道'] });
    r.do({ type: 'startMatch' });
    expect(r.s.pick).toBeNull();
    expect(r.s.topic?.text).toBe('唯一一道');
  });

  it('题库剩 2 道：两选一', () => {
    const r = new Room(PICK);
    r.do({ type: 'setPool', topics: ['甲', '乙'] });
    r.do({ type: 'startMatch' });
    expect(r.s.pick!.cands).toHaveLength(2);
  });

  it('撤销跳题：回到上一题，这一轮备选清掉', () => {
    const r = startPick();
    r.do({ type: 'pickTopic', tally: {} });
    const t = r.s.topic!.id;
    r.do({ type: 'startTopic' });
    r.speak('pro');
    r.do({ type: 'skip', side: 'pro' });
    expect(r.s.pick).not.toBeNull();
    r.do({ type: 'undo' });
    expect(r.s.phase).toBe('PLAY');
    expect(r.s.topic?.id).toBe(t);
    expect(r.s.pick).toBeNull();
  });
});

describe('观众投稿', () => {
  it('审过的题进题库，标观众题，编号 u1、u2……', () => {
    const r = new Room();
    r.startPlay();
    const n = r.s.pool.length;
    r.do({ type: 'addTopic', text: '  观众出的题  ', audience: true });
    expect(r.s.pool).toHaveLength(n + 1);
    expect(r.s.pool.at(-1)).toMatchObject({ id: 'u1', text: '观众出的题', audience: true });
    expect(r.events('topicAdded')[0]).toMatchObject({ topicId: 'u1', audience: true });
    expect(r.try({ type: 'addTopic', text: '   ' }).ok).toBe(false);
  });

  it('下一题用它：下一次抽题直接是它（开了三选一也不开那一轮）', () => {
    const r = new Room(PICK);
    r.do({ type: 'startMatch' });
    r.do({ type: 'pickTopic', tally: {} });
    r.do({ type: 'startTopic' });
    r.do({ type: 'addTopic', text: '下一道就是我', audience: true, next: true });
    expect(r.s.forceNext).toBe('u1');
    r.do({ type: 'forceClear' });
    r.do({ type: 'next' });
    expect(r.s.pick).toBeNull();
    expect(r.s.topic).toMatchObject({ id: 'u1', audience: true });
    expect(r.events('draw').at(-1)).toMatchObject({ topicId: 'u1', audience: true, forced: true });
    expect(r.s.forceNext).toBeNull();
  });

  it('抽题阶段按「下一题用它」：马上换上（取消三选一），撤销换回去', () => {
    const r = new Room(PICK);
    r.do({ type: 'startMatch' });
    const round = r.s.pick!.round;
    r.do({ type: 'addTopic', text: '马上用', audience: true, next: true });
    expect(r.s.topic).toMatchObject({ id: 'u1', text: '马上用' });
    expect(r.s.pick).toBeNull();
    r.do({ type: 'undo' });
    expect(r.s.topic).toBeNull();
    expect(r.s.pick!.round).toBe(round);
  });

  it('比赛结束后不收', () => {
    const r = new Room({ targetLevels: 1 });
    r.startPlay();
    r.do({ type: 'forceClear' });
    r.do({ type: 'next' });
    expect(r.s.phase).toBe('WON');
    expect(r.try({ type: 'addTopic', text: '晚了' }).ok).toBe(false);
  });

  it('立场字记在房间文档里（按引擎编的号）', () => {
    const d = newDoc({ topicsText: '甲\n乙', seed: 3, now: 0, id: 'R' });
    if (!d.ok) throw new Error(d.message);
    const { doc, result } = dispatch(d.doc, { type: 'addTopic', text: '丙', audience: true, stance: ['要', '不要'] }, 1);
    expect(result.ok).toBe(true);
    expect(doc.stances.u1).toEqual(['要', '不要']);
  });
});
