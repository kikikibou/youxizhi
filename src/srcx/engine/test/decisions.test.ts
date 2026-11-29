/**
 * spec 没写、写引擎时碰到的 6 处（方案第 6 节第 1–6 条）。站主 2026-11-29 同意按方案里的做法，
 * 这里一条一个测试，把做法钉住。
 */

import { describe, expect, it } from 'vitest';
import { Room } from './room.ts';

const S = 1000;

/** 正方发言，评委投 11 票过线：11 格、44 秒的引信，正方继续发言（1 号评委闯关时投过票） */
function bonus11() {
  const r = new Room().startPlay().speak('pro');
  r.cross();
  expect(r.s.phase).toBe('BONUS');
  expect(r.fuse()).toBe(44 * S);
  return r;
}

describe('方案第 6 节：站主同意的做法', () => {
  it('1 引信正好剩一格时减票：允许；有人发言就立即过关（非完美）', () => {
    const r = bonus11();
    r.wait(40 * S);
    expect(r.fuse()).toBe(4 * S); // 正好一格
    r.do({ type: 'reduceVote', seat: 1 });
    expect(r.s.phase).toBe('CLEARED');
    expect(r.s.lastClear?.perfect).toBe(false);
  });

  it('1 引信正好剩一格时减票，没人发言：停在 0，主控设了发言方才过关', () => {
    const r = bonus11();
    r.wait(40 * S);
    r.speak('none');
    r.do({ type: 'reduceVote', seat: 1 });
    expect(r.fuse()).toBe(0);
    expect(r.s.phase).toBe('BONUS');
    r.wait(10 * S);
    expect(r.s.phase).toBe('BONUS');
    r.speak('con');
    expect(r.s.phase).toBe('CLEARED');
    expect(r.s.lastClear?.perfect).toBe(false);
  });

  it('2 撤销一张让比赛过了线的代投：按减票处理，引信从末尾减一格，不退回闯关', () => {
    const r = new Room().startPlay().speak('pro');
    r.votes(10, [1, 2, 4, 5, 6, 7]);
    r.do({ type: 'proxyVote', seat: 3, voteId: 'p1' });
    expect(r.s.phase).toBe('BONUS');
    const fuse = r.fuse();
    r.do({ type: 'undo' });
    expect(r.s.phase).toBe('BONUS');
    expect(r.fuse()).toBe(fuse - 4 * S);
    expect(r.judge(3).votes).toBe(3);
  });

  it('3 撤销跳题：发言方留空，由主控重新指定；跳题后新抽的题算用过、不回题库', () => {
    const r = new Room().startPlay().speak('pro');
    r.wait(5 * S);
    const first = r.s.topic!.id;
    r.do({ type: 'skip', side: 'pro' });
    const drawn = r.s.topic!.id;
    expect(drawn).not.toBe(first);
    r.do({ type: 'undo' });
    expect(r.s.phase).toBe('PLAY');
    expect(r.s.topic!.id).toBe(first);
    expect(r.s.speaker).toBe('none');
    expect(r.s.used).toContain(drawn);
    expect(r.s.pool.map((t) => t.id)).not.toContain(drawn);
  });

  it('3 撤销强制过关：发言方同样留空', () => {
    const r = new Room().startPlay().speak('con');
    r.votes(4);
    r.do({ type: 'forceClear' });
    r.do({ type: 'undo' });
    expect(r.s.phase).toBe('PLAY');
    expect(r.s.speaker).toBe('none');
  });

  it('4 评委人数改少：去掉编号最大的座位', () => {
    const r = new Room();
    r.do({ type: 'startMatch' });
    r.do({ type: 'setJudgeCount', judgeCount: 5 });
    expect(r.s.judges.map((j) => j.seat)).toEqual([1, 2, 3, 4, 5]);
  });

  it('5 除评委人数外的参数只能在入场阶段改；入场阶段改 initialTime，双方时间一起重置', () => {
    const r = new Room();
    r.do({ type: 'setParams', params: { initialTime: 300 } });
    expect(r.rem('pro')).toBe(300 * S);
    expect(r.rem('con')).toBe(300 * S);
    r.do({ type: 'startMatch' });
    const res = r.try({ type: 'setParams', params: { cellSeconds: 5 } });
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('phase');
    expect(r.s.params.cellSeconds).toBe(4);
  });

  it('6 撤销减票时，那位评委已经把退回的票又投出去了：拒绝撤销', () => {
    const r = bonus11();
    r.wait(10 * S);
    r.vote(1);
    const fuse = r.fuse();
    r.do({ type: 'reduceVote', seat: 1 });
    expect(r.fuse()).toBe(fuse - 4 * S);
    r.vote(1); // 退回的票又投出去
    const before = r.judge(1).votes;
    const res = r.try({ type: 'undo' });
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('recast');
    expect(r.judge(1).votes).toBe(before);
  });

  it('6 对照：评委还没再投时，撤销减票照常（那一格回来，评委的票再扣掉）', () => {
    const r = bonus11();
    r.wait(10 * S);
    r.vote(1);
    const fuse = r.fuse();
    const votes = r.judge(1).votes;
    r.do({ type: 'reduceVote', seat: 1 });
    r.do({ type: 'undo' });
    expect(r.fuse()).toBe(fuse);
    expect(r.judge(1).votes).toBe(votes);
  });
});
