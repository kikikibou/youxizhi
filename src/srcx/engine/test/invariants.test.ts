/**
 * 第 14 节之外的检查：引擎是纯函数、可以复现；撤销的几种情况；
 * 以及随机打几百场，每一步都检查不变量（时间不为负、票数守恒、暂停期间不变……）。
 */

import { describe, expect, it } from 'vitest';
import {
  apply,
  createRoom,
  fuseRemaining,
  fuseTotal,
  inGrace,
  nextDeadline,
  type Event,
  type State,
} from '../index.ts';
import { Room, TOPICS } from './room.ts';

const S = 1000;

describe('纯函数（§11）', () => {
  it('apply 不改传进去的状态；同样的输入得到同样的结果', () => {
    const r = new Room().startPlay().speak('pro');
    r.votes(5);
    const before = JSON.stringify(r.s);
    const e: Event = { type: 'vote', seat: 6, voteId: 'x' };
    const a = apply(r.s, e, r.t + 1234);
    const b = apply(r.s, e, r.t + 1234);
    expect(JSON.stringify(r.s)).toBe(before);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('同样的种子抽出同样的题，不同的种子一般不同', () => {
    const order = (seed: number) => {
      const r = new Room({}, seed);
      r.do({ type: 'startMatch' });
      const ids = [r.s.topic!.id];
      for (let i = 0; i < 10; i++) {
        r.do({ type: 'redraw' });
        ids.push(r.s.topic!.id);
      }
      return ids.join(',');
    };
    expect(order(42)).toBe(order(42));
    expect(order(42)).not.toBe(order(43));
  });

  it('事件的时刻早于状态的时刻时，不会让时间倒退', () => {
    const r = new Room().startPlay().speak('pro');
    r.wait(10 * S);
    const pro = r.rem('pro');
    const res = apply(r.s, { type: 'tick' }, r.t - 5 * S);
    expect(res.state.pro.remaining).toBe(pro);
    expect(res.state.now).toBe(r.t);
  });
});

describe('撤销（§10.1）', () => {
  it('改时间的撤销按差值退回：之后流逝的时间保留', () => {
    const r = new Room().startPlay().speak('pro');
    const start = r.rem('pro');
    r.do({ type: 'setRemaining', side: 'pro', ms: start + 60 * S }); // +60 秒
    r.wait(10 * S); // 之后又说了 10 秒
    r.do({ type: 'undo' });
    expect(r.rem('pro')).toBe(start - 10 * S);
  });

  it('代投的撤销等于减掉那一票；评委自己投的票不能撤销', () => {
    const r = new Room().startPlay();
    r.do({ type: 'proxyVote', seat: 2, voteId: 'p' });
    expect(r.s.voteCount).toBe(1);
    r.vote(3); // 评委自己投的，不占撤销
    r.do({ type: 'undo' });
    expect(r.s.voteCount).toBe(1);
    expect(r.judge(2).votes).toBe(3);
    expect(r.judge(3).votes).toBe(2);
    expect(r.try({ type: 'undo' }).ok).toBe(false); // 只保证 1 步
  });

  it('复活的时刻是回血开始的那一刻，不是下一次到点处理的时刻', () => {
    const r = new Room().startPlay();
    r.do({ type: 'setRemaining', side: 'con', ms: 0 });
    r.cross();
    r.wait(1000);
    const start = r.t;
    r.speak('pro'); // 从这一刻开始给反方回血
    const res = apply(r.s, { type: 'tick' }, start + 20 * S); // 一口气推进 20 秒（中间有回票的到点）
    const revive = res.emitted.find((e) => e.type === 'revive');
    expect(revive?.at).toBe(start);
  });

  it('进入新一题后，上一题的代投不能再撤销', () => {
    const r = new Room().startPlay().speak('pro');
    r.cross();
    r.do({ type: 'proxyVote', seat: 1, voteId: 'late' });
    r.wait(r.fuse());
    r.do({ type: 'next' });
    const res = r.try({ type: 'undo' });
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('nothing-to-undo');
  });

  it('强制过关在下一题开始之前可以撤销，回到原来的奖励时间', () => {
    const r = new Room().startPlay().speak('pro');
    r.cross();
    r.wait(10 * S);
    const fuse = fuseRemaining(r.s);
    r.do({ type: 'forceClear' });
    r.do({ type: 'next' });
    expect(r.s.phase).toBe('DRAW');
    r.do({ type: 'undo' });
    expect(r.s.phase).toBe('BONUS');
    expect(r.s.clearedCount).toBe(0);
    expect(fuseRemaining(r.s)).toBe(fuse);
    expect(r.s.speaker).toBe('none');
  });

  it('重抽的撤销换回原来的题；换下来的题仍然算用过', () => {
    const r = new Room();
    r.do({ type: 'startMatch' });
    const first = r.s.topic!.id;
    r.do({ type: 'redraw' });
    const second = r.s.topic!.id;
    r.do({ type: 'undo' });
    expect(r.s.topic!.id).toBe(first);
    expect(r.s.used).toContain(second);
    expect(r.s.pool.map((t) => t.id)).not.toContain(second);
  });
});

describe('随机对局的不变量', () => {
  /** 可复现的随机数 */
  function rng(seed: number) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), a | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function check(s: State, label: string) {
    const p = s.params;
    const where = `${label}（${s.phase}）`;
    expect(s.pro.remaining, where).toBeGreaterThanOrEqual(0);
    expect(s.con.remaining, where).toBeGreaterThanOrEqual(0);
    for (const j of s.judges) {
      expect(j.votes, where).toBeGreaterThanOrEqual(0);
      expect(j.votes, where).toBeLessThanOrEqual(p.maxVotes);
      expect(j.recharge, where).toBeGreaterThanOrEqual(0);
      expect(j.recharge, where).toBeLessThan(p.rechargeSeconds * 1000 + 1e-3);
      if (j.votes === p.maxVotes) expect(j.recharge, where).toBe(0);
      if (s.phase !== 'BONUS') expect(j.recharge, where).toBe(0);
    }
    expect(s.judges).toHaveLength(p.judgeCount);
    if (s.phase === 'BONUS') {
      expect(s.totalCells, where).toBeLessThanOrEqual(p.maxCells);
      expect(s.burned, where).toBeLessThanOrEqual(fuseTotal(s) + 1e-3);
    }
    if (s.phase === 'PLAY' && s.speaker !== 'none') expect(s[s.speaker].remaining, where).toBeGreaterThan(0);
    if (s.phase !== 'PLAY' && s.phase !== 'BONUS') expect(s.speaker, where).toBe('none');
    expect(s.graceElapsed !== null, where).toBe(inGrace(s) && s.params.graceSeconds > 0);
    if (s.phase === 'PLAY') expect(s.voteCount, where).toBeLessThan(Math.floor((p.judgeCount * p.maxVotes) / 2) + 1);
    const d = nextDeadline(s);
    if (d !== null) expect(d, where).toBeGreaterThanOrEqual(s.now - 1e-6);
  }

  it('随机打 150 场，每一步都满足不变量', () => {
    const seen = new Set<string>();
    for (let game = 0; game < 150; game++) {
      const r = rng(game + 1);
      const pick = <T>(xs: T[]) => xs[Math.floor(r() * xs.length)];
      const created = createRoom({
        params: { judgeCount: 3 + Math.floor(r() * 7), initialTime: 30 + Math.floor(r() * 120), graceSeconds: pick([0, 5]) },
        topics: TOPICS,
        seed: game,
        now: 0,
      });
      if (!created.ok) throw new Error(created.message);
      let s = created.state;
      let t = 0;
      let vid = 0;
      for (let step = 0; step < 300 && s.phase !== 'WON' && s.phase !== 'LOST'; step++) {
        t += Math.floor(r() * r() * 8000);
        const seat = 1 + Math.floor(r() * s.params.judgeCount);
        const e: Event = pick<Event>([
          { type: 'startMatch' },
          { type: 'startTopic' },
          { type: 'startTopic' },
          { type: 'next' },
          { type: 'setSpeaker', speaker: 'pro' },
          { type: 'setSpeaker', speaker: 'con' },
          { type: 'setSpeaker', speaker: 'none' },
          { type: 'pause' },
          { type: 'resume' },
          { type: 'resume' },
          { type: 'vote', seat, voteId: `v${++vid}` },
          { type: 'vote', seat, voteId: `v${++vid}` },
          { type: 'vote', seat, voteId: `v${++vid}` },
          { type: 'vote', seat, voteId: `v${vid}` }, // 重发
          { type: 'proxyVote', seat, voteId: `v${++vid}` },
          { type: 'manualVote', voteId: `v${++vid}` },
          { type: 'reduceVote', seat },
          { type: 'reduceVote', seat: null },
          { type: 'setRemaining', side: pick(['pro', 'con'] as const), ms: pick([0, 3000, 45000]) },
          { type: 'forceClear' },
          { type: 'skip', side: pick(['pro', 'con'] as const) },
          { type: 'redraw' },
          { type: 'setTopic', text: '手动输入的题' },
          { type: 'setJudgeCount', judgeCount: 3 + Math.floor(r() * 7) },
          { type: 'undo' },
          { type: 'tick' },
          { type: 'tick' },
        ]);
        const before = JSON.stringify(s);
        const res = apply(s, e, t);
        expect(JSON.stringify(s), '传进去的状态被改了').toBe(before);
        check(res.state, `第 ${game} 场第 ${step} 步 ${e.type}`);
        seen.add(res.state.phase);
        for (const x of res.emitted) seen.add(x.type);
        // 暂停期间，时间往前走什么都不变
        if (res.state.paused) {
          const later = apply(res.state, { type: 'tick' }, t + 10_000).state;
          expect({ ...later, now: 0 }).toEqual({ ...res.state, now: 0 });
        }
        s = res.state;
      }
    }
    // 随机对局真的走到了各种局面，而不是一直卡在入场
    for (const x of ['PLAY', 'BONUS', 'CLEARED', 'DRAW', 'LOST', 'crossed', 'grace', 'graceCancel', 'down', 'revive', 'recharge', 'lastCell', 'skip', 'undo', 'reduce']) {
      expect(seen, `没有走到 ${x}`).toContain(x);
    }
  }, 120_000);
});
