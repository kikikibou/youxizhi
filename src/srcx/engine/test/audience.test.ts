/**
 * 观众投票（站主 2026-11-29，方案第 11 节）：
 * - 作用范围可选：both 和评委票一样、fuse 只续引信、cross 只帮过线；
 * - 过线「一起算过半」：floor((21 + 3) / 2) + 1 = 13（本题开了观众票、而且观众票能帮过线时）；
 * - 每人每题 1 次；默认 3 张，准备的人里投了 20% / 40% / 60%；准备的人少于 5 个这道题不开。
 * 服务器数人头，引擎再核一遍（张数一张接一张，人数够比例）。
 */

import { describe, expect, it } from 'vitest';
import { audienceNeeds, checkParams, currentThreshold, DEFAULT_PARAMS, threshold, topicThreshold, type AudienceScope, type Params } from '../index.ts';
import { Room } from './room.ts';

const S = 1000;
const AUD = (scope: AudienceScope = 'both', more: Partial<Params> = {}): Partial<Params> => ({ judgingMode: 'judges_plus_audience', audienceScope: scope, ...more });

/** 开赛，准备了 ready 个人，开始第一题 */
function start(scope: AudienceScope = 'both', ready = 20, more: Partial<Params> = {}) {
  const r = new Room(AUD(scope, more));
  r.do({ type: 'startMatch' });
  r.do({ type: 'startTopic', audienceReady: ready });
  return r;
}

/** 第 k 张观众票（投了的人数正好够） */
function award(r: Room, k: number) {
  const a = r.s.aud!;
  const voters = audienceNeeds(r.s.params, a.ready)[k - 1];
  return r.try({ type: 'audienceVote', k, voters, ready: a.ready });
}

describe('观众投票：参数和过线票数', () => {
  it('默认 3 张，20% / 40% / 60%，最少 5 人，和评委票一样算；默认不开（只有评委）', () => {
    expect(DEFAULT_PARAMS.judgingMode).toBe('judges_only');
    expect(DEFAULT_PARAMS.audienceVotes).toBe(3);
    expect(DEFAULT_PARAMS.audienceRatios).toEqual([0.2, 0.4, 0.6]);
    expect(DEFAULT_PARAMS.audienceMinReady).toBe(5);
    expect(DEFAULT_PARAMS.audienceScope).toBe('both');
  });

  it('一起算过半：7 × 3 + 3 = 24 → 13 票；只续引信或本题没开 → 还是 11', () => {
    const p = { ...DEFAULT_PARAMS, ...AUD('both') } as Params;
    expect(threshold(p)).toBe(11);
    expect(topicThreshold(p, true)).toBe(13);
    expect(topicThreshold({ ...p, audienceScope: 'cross' }, true)).toBe(13);
    expect(topicThreshold({ ...p, audienceScope: 'fuse' }, true)).toBe(11);
    expect(topicThreshold(p, false)).toBe(11);
    expect(topicThreshold({ ...p, judgingMode: 'judges_only' }, true)).toBe(11);
  });

  it('要几个人：max(1, ⌈比例 × 准备人数⌉)', () => {
    const p = { ...DEFAULT_PARAMS, ...AUD() } as Params;
    expect(audienceNeeds(p, 20)).toEqual([4, 8, 12]);
    expect(audienceNeeds(p, 7)).toEqual([2, 3, 5]);
    expect(audienceNeeds(p, 5)).toEqual([1, 2, 3]);
    expect(audienceNeeds(p, 10)).toEqual([2, 4, 6]); // 0.6 × 10 = 6，不会因为浮点误差变 7
    expect(audienceNeeds(p, 1)).toEqual([1, 1, 1]);
  });

  it('参数校验：比例要每张一个、在 0–100% 之间、不递减', () => {
    const p = { ...DEFAULT_PARAMS, ...AUD() } as Params;
    expect(checkParams(p).ok).toBe(true);
    expect(checkParams({ ...p, audienceRatios: [0.2, 0.4] }).ok).toBe(false);
    expect(checkParams({ ...p, audienceRatios: [0.4, 0.2, 0.6] }).ok).toBe(false);
    expect(checkParams({ ...p, audienceRatios: [0, 0.2, 0.6] }).ok).toBe(false);
    expect(checkParams({ ...p, audienceRatios: [0.2, 0.4, 1.2] }).ok).toBe(false);
    expect(checkParams({ ...p, audienceRatios: [0.3, 0.3, 1] }).ok).toBe(true);
    expect(checkParams({ ...p, audienceVotes: 0, audienceRatios: [] }).ok).toBe(false);
    expect(checkParams({ ...p, audienceMinReady: 0 }).ok).toBe(false);
    // 引信上限必须大于（含观众票的）过线票数
    expect(checkParams({ ...p, maxCells: 13 }).ok).toBe(false);
    expect(checkParams({ ...p, maxCells: 13, audienceScope: 'fuse' }).ok).toBe(true);
  });
});

describe('观众投票：开始本题', () => {
  it('准备够 5 人：本题开观众票，过线 13；记一条 audience 事件', () => {
    const r = start('both', 20);
    expect(r.s.aud).toMatchObject({ seq: 1, on: true, ready: 20, awarded: 0, counted: 0, threshold: 13 });
    expect(currentThreshold(r.s)).toBe(13);
    expect(r.events('audience')[0]).toMatchObject({ on: true, ready: 20, threshold: 13 });
  });

  it('准备的人少于 5 个：本题不开，过线还是 11，观众票被拒绝', () => {
    const r = start('both', 4);
    expect(r.s.aud).toMatchObject({ on: false, ready: 4, threshold: 11 });
    expect(currentThreshold(r.s)).toBe(11);
    r.speak('pro');
    expect(r.try({ type: 'audienceVote', k: 1, voters: 4, ready: 4 }).ok).toBe(false);
  });

  it('没开观众模式：没有 aud，主控台带来的人数也不算', () => {
    const r = new Room();
    r.do({ type: 'startMatch' });
    r.do({ type: 'startTopic', audienceReady: 50 });
    expect(r.s.aud).toBeNull();
    expect(currentThreshold(r.s)).toBe(11);
    expect(r.try({ type: 'audienceVote', k: 1, voters: 10, ready: 50 }).ok).toBe(false);
  });

  it('每道题重新算：下一题 seq + 1，准备人数按下一题的', () => {
    const r = start('both', 20).speak('pro');
    r.votes(13); // 13 票过线：评委投 13 票
    expect(r.s.phase).toBe('BONUS');
    r.wait(200 * S);
    expect(r.s.phase).toBe('CLEARED');
    r.do({ type: 'next' });
    expect(r.s.aud).toBeNull();
    expect(currentThreshold(r.s)).toBe(11);
    r.do({ type: 'startTopic', audienceReady: 3 });
    expect(r.s.aud).toMatchObject({ seq: 2, on: false, ready: 3 });
  });
});

describe('观众投票：和评委票一样（both）', () => {
  it('闯关阶段：每张 +1 票；评委 10 票 + 观众 3 张 = 13 → 过线', () => {
    const r = start('both', 20).speak('pro');
    r.votes(10);
    for (const k of [1, 2]) expect(award(r, k).ok).toBe(true);
    expect(r.s.voteCount).toBe(12);
    expect(r.s.phase).toBe('PLAY');
    expect(award(r, 3).ok).toBe(true);
    expect(r.s.phase).toBe('BONUS');
    expect(r.s.totalCells).toBe(13);
    const v = r.events('vote').filter((e) => e.audience);
    expect(v.map((e) => e.audience)).toEqual([1, 2, 3]);
    expect(v[0]).toMatchObject({ seat: null, voters: 4, ready: 20, phase: 'PLAY' });
    expect(r.s.aud).toMatchObject({ awarded: 3, counted: 3 });
  });

  it('奖励时间：每张续一格引信', () => {
    const r = start('both', 20).speak('pro');
    r.votes(13);
    expect(r.s.phase).toBe('BONUS');
    expect(award(r, 1).ok).toBe(true);
    expect(r.s.totalCells).toBe(14);
  });

  it('张数一张接一张：跳张、重复、人数不够都拒绝，不改状态', () => {
    const r = start('both', 20).speak('pro');
    expect(r.try({ type: 'audienceVote', k: 2, voters: 8, ready: 20 }).ok).toBe(false);
    expect(r.try({ type: 'audienceVote', k: 1, voters: 3, ready: 20 }).ok).toBe(false); // 要 4 人
    expect(r.try({ type: 'audienceVote', k: 1, voters: 4, ready: 19 }).ok).toBe(false); // 分母对不上
    expect(r.s.voteCount).toBe(0);
    expect(award(r, 1).ok).toBe(true);
    expect(award(r, 1).ok).toBe(false);
    expect(r.s.voteCount).toBe(1);
    expect(r.try({ type: 'audienceVote', k: 4, voters: 20, ready: 20 }).ok).toBe(false); // 只有 3 张
  });

  it('读秒里也算：凑够 13 票救回来', () => {
    const r = start('both', 20, { initialTime: 10 });
    r.votes(12);
    r.speak('pro');
    r.wait(10 * S);
    r.speak('con');
    r.wait(10 * S);
    expect(r.s.graceElapsed).not.toBeNull();
    expect(award(r, 1).ok).toBe(true);
    expect(r.s.phase).toBe('BONUS');
  });

  it('引信满了：这张算给出了，但不计入，也不再补', () => {
    const r = start('both', 20, { maxCells: 14 }).speak('pro');
    r.votes(13);
    r.votes(1);
    expect(r.s.totalCells).toBe(14);
    expect(award(r, 1).ok).toBe(true);
    expect(r.s.totalCells).toBe(14);
    expect(r.s.aud).toMatchObject({ awarded: 1, counted: 0 });
    expect(r.events('audienceFull')).toHaveLength(1);
    // 下一张接着第 2 张，不会回头补第 1 张
    expect(r.try({ type: 'audienceVote', k: 1, voters: 4, ready: 20 }).ok).toBe(false);
  });

  it('观众票不进撤销，也不能减', () => {
    const r = start('both', 20).speak('pro');
    r.do({ type: 'proxyVote', seat: 1, voteId: 'p1' });
    award(r, 1);
    expect(r.s.undo).toMatchObject({ kind: 'proxyVote', seat: 1 });
    expect(r.try({ type: 'reduceVote', seat: null }).ok).toBe(false); // 没有手动票可减
    expect(r.s.voteCount).toBe(2);
  });
});

describe('观众投票：只帮过线（cross）', () => {
  it('闯关阶段算；过线以后再来的被拒绝', () => {
    const r = start('cross', 20).speak('pro');
    r.votes(11);
    expect(award(r, 1).ok).toBe(true);
    expect(award(r, 2).ok).toBe(true);
    expect(r.s.voteCount).toBe(13);
    expect(r.s.phase).toBe('BONUS');
    const before = r.s.totalCells;
    expect(award(r, 3).ok).toBe(false);
    expect(r.s.totalCells).toBe(before);
  });
});

describe('观众投票：只续引信（fuse）', () => {
  it('过线还是 11；闯关阶段不算，奖励时间每张续一格', () => {
    const r = start('fuse', 20).speak('pro');
    expect(currentThreshold(r.s)).toBe(11);
    expect(award(r, 1).ok).toBe(false);
    expect(r.s.voteCount).toBe(0);
    r.votes(11);
    expect(r.s.phase).toBe('BONUS');
    expect(award(r, 1).ok).toBe(true);
    expect(r.s.totalCells).toBe(12);
  });
});

describe('观众投票：跳题', () => {
  it('跳题作废本题的观众票；撤销跳题连观众票一起恢复', () => {
    const r = start('both', 20).speak('pro');
    award(r, 1);
    award(r, 2);
    r.speak('none');
    r.do({ type: 'skip', side: 'pro' });
    expect(r.s.phase).toBe('DRAW');
    expect(r.s.aud).toBeNull();
    r.do({ type: 'undo' });
    expect(r.s.phase).toBe('PLAY');
    expect(r.s.aud).toMatchObject({ seq: 1, awarded: 2, counted: 2, threshold: 13 });
    expect(r.s.voteCount).toBe(2);
  });

  it('跳题后的新题是新的一道：seq + 1，按新的准备人数', () => {
    const r = start('both', 20).speak('pro');
    award(r, 1);
    r.speak('none');
    r.do({ type: 'skip', side: 'pro' });
    r.do({ type: 'startTopic', audienceReady: 6 });
    expect(r.s.aud).toMatchObject({ seq: 2, on: true, ready: 6, awarded: 0 });
  });
});
