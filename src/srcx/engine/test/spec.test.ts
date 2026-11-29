/**
 * spec v0.2 第 14 节的验收场景，一条一个测试，默认参数。
 * S21、S38、S40 涉及连接（断线重连、主控接管），属于联网阶段，这里跳过。
 */

import { describe, expect, it } from 'vitest';
import { clockText, createRoom, inGrace, isDown, nextDeadline, threshold } from '../index.ts';
import { Room } from './room.ts';

const S = 1000;

/** 进入奖励时间时正方在发言，引信 11 格（44 秒）。 */
function bonus11() {
  const r = new Room().startPlay().speak('pro');
  r.wait(10 * S);
  r.cross();
  return r;
}

/** 奖励时间里把引信加到 30 格（满格）。 */
function bonusFull() {
  const r = new Room().startPlay().speak('pro');
  r.votes(21); // 全部 21 票：第 11 票过线，后 10 票续格 → 21 格
  expect(r.s.totalCells).toBe(21);
  r.wait(20 * S); // 每位评委回 1 票
  r.votes(7); // → 28 格
  r.wait(20 * S); // 又各回 1 票
  r.votes(2); // → 30 格
  expect(r.s.totalCells).toBe(30);
  return r;
}

describe('过线和引信（§6.2–§6.4）', () => {
  it('S1 第 11 票：进入奖励时间，11 格 44 秒；正方停住、反方开始涨；发言不中断', () => {
    const r = new Room().startPlay().speak('pro');
    r.wait(10 * S);
    r.votes(10);
    expect(r.s.phase).toBe('PLAY');
    expect(r.s.voteCount).toBe(10);
    r.votes(1);
    expect(r.s.phase).toBe('BONUS');
    expect(r.s.totalCells).toBe(11);
    expect(r.fuse()).toBe(44 * S);
    expect(r.s.speaker).toBe('pro');
    const pro = r.rem('pro');
    const con = r.rem('con');
    r.wait(5 * S);
    expect(r.rem('pro')).toBe(pro);
    expect(r.rem('con')).toBe(con + 5 * S);
    expect(r.s.speaker).toBe('pro');
  });

  it('S2 票数 10 时同一时刻到 2 票：12 格 48 秒', () => {
    const r = new Room().startPlay();
    r.votes(10);
    r.vote(1);
    r.vote(2);
    expect(r.s.phase).toBe('BONUS');
    expect(r.s.totalCells).toBe(12);
    expect(r.fuse()).toBe(48 * S);
  });

  it('S3 S1 之后无人再投：正方连续发言 44 秒 → 过关，非完美；反方 +44 秒，正方不变', () => {
    const r = bonus11();
    const pro = r.rem('pro');
    const con = r.rem('con');
    r.wait(44 * S - 1);
    expect(r.s.phase).toBe('BONUS');
    r.wait(1);
    expect(r.s.phase).toBe('CLEARED');
    expect(r.s.lastClear).toEqual({ perfect: false, forced: false });
    expect(r.s.clearedCount).toBe(1);
    expect(r.rem('con')).toBe(con + 44 * S);
    expect(r.rem('pro')).toBe(pro);
  });

  it('S4 闯关时用完 3 票的评委：奖励时间发言累计 20 秒有 1 票，40 秒有 2 票', () => {
    const r = new Room().startPlay().speak('pro');
    r.votes(3, [1]);
    r.cross([2, 3, 4, 5, 6, 7]);
    expect(r.s.phase).toBe('BONUS');
    expect(r.judge(1).votes).toBe(0);
    r.wait(20 * S - 1);
    expect(r.judge(1).votes).toBe(0);
    r.wait(1);
    expect(r.judge(1).votes).toBe(1);
    r.wait(20 * S);
    expect(r.judge(1).votes).toBe(2);
  });

  it('S5 S4 中发言累计 15 秒时暂停 30 秒再继续：第 1 票在发言累计 20 秒时到', () => {
    const r = new Room().startPlay().speak('pro');
    r.votes(3, [1]);
    r.cross([2, 3, 4, 5, 6, 7]);
    r.wait(15 * S);
    r.do({ type: 'pause' });
    r.wait(30 * S);
    expect(r.judge(1).votes).toBe(0);
    r.do({ type: 'resume' });
    r.wait(5 * S - 1);
    expect(r.judge(1).votes).toBe(0);
    r.wait(1);
    expect(r.judge(1).votes).toBe(1);
  });

  it('S6 奖励时间 7 位评委各有 1 票，同时投出：+7 格 +28 秒；再发言 20 秒后各回 1 票', () => {
    const r = new Room().startPlay().speak('pro');
    r.votes(14); // 每人 2 票：第 11 票过线，后 3 票续格
    expect(r.s.phase).toBe('BONUS');
    expect(r.s.judges.every((j) => j.votes === 1)).toBe(true);
    const cells = r.s.totalCells;
    const fuse = r.fuse();
    r.votes(7);
    expect(r.s.totalCells).toBe(cells + 7);
    expect(r.fuse()).toBe(fuse + 28 * S);
    expect(r.s.judges.every((j) => j.votes === 0)).toBe(true);
    r.wait(20 * S - 1);
    expect(r.s.judges.every((j) => j.votes === 0)).toBe(true);
    r.wait(1);
    expect(r.s.judges.every((j) => j.votes === 1)).toBe(true);
  });

  it('S7 满 30 格时投票被拒绝且不扣票；烧完是完美过关，本题奖励合计 120 秒', () => {
    const r = bonusFull();
    const seat = r.s.judges.find((j) => j.votes > 0)!.seat;
    const before = r.judge(seat).votes;
    const res = r.vote(seat);
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('full');
    expect(r.judge(seat).votes).toBe(before);
    expect(r.s.totalCells).toBe(30);
    r.wait(r.fuse());
    expect(r.s.phase).toBe('CLEARED');
    expect(r.s.lastClear).toEqual({ perfect: true, forced: false });
    expect(r.s.burned).toBe(120 * S);
  });

  it('S20 引信剩 3 秒时到 1 票：剩 7 秒，最后一格告警解除', () => {
    const r = bonus11();
    const since = r.log.length;
    r.wait(41 * S);
    expect(r.fuse()).toBe(3 * S);
    expect(r.s.lastCellOn).toBe(true);
    expect(r.events('lastCell', since)).toHaveLength(1);
    r.vote(1);
    expect(r.fuse()).toBe(7 * S);
    expect(r.s.lastCellOn).toBe(false);
    expect(r.events('lastCellClear', since)).toHaveLength(1);
  });

  it('S29 满票的评委在发言累计 10 秒时投 1 票：这一票在发言累计 30 秒时回来', () => {
    const r = new Room().startPlay().speak('pro');
    r.cross([1, 2, 3, 4, 5, 6]); // 7 号座位一直满票
    expect(r.judge(7).votes).toBe(3);
    r.wait(10 * S);
    expect(r.judge(7).recharge).toBe(0); // 满票时进度不走
    r.vote(7);
    expect(r.judge(7).votes).toBe(2);
    r.wait(20 * S - 1);
    expect(r.judge(7).votes).toBe(2);
    r.wait(1);
    expect(r.judge(7).votes).toBe(3);
  });
});

describe('倒地、复活、读秒（§5）', () => {
  it('S8 反方剩 3 秒、发言 3 秒：倒地，发言方变无人；不能再设反方发言，正方可以', () => {
    const r = new Room().startPlay();
    r.do({ type: 'setRemaining', side: 'con', ms: 3 * S });
    r.speak('con');
    r.wait(3 * S);
    expect(isDown(r.s, 'con')).toBe(true);
    expect(r.s.speaker).toBe('none');
    const res = r.try({ type: 'setSpeaker', speaker: 'con' });
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('downed');
    r.speak('pro');
    expect(r.s.speaker).toBe('pro');
  });

  it('S9 反方倒地，奖励时间里正方发言 10 秒：反方 0:10、复活；下一题反方可以发言', () => {
    const r = new Room().startPlay();
    r.do({ type: 'setRemaining', side: 'con', ms: 0 });
    r.speak('pro');
    r.cross();
    const since = r.log.length;
    r.wait(10 * S);
    expect(r.rem('con')).toBe(10 * S);
    expect(clockText(r.rem('con'))).toBe('00:10');
    expect(r.events('revive', since)).toHaveLength(1);
    expect(r.events('revive', since)[0].manual).toBeUndefined();
    r.wait(r.fuse());
    expect(r.s.phase).toBe('CLEARED');
    r.do({ type: 'next' });
    r.do({ type: 'startTopic' });
    r.speak('con');
    expect(r.s.speaker).toBe('con');
  });

  it('S10 反方倒地，奖励时间里主控设反方发言 10 秒：允许；正方 +10 秒，反方仍是 0:00', () => {
    const r = new Room().startPlay();
    r.do({ type: 'setRemaining', side: 'con', ms: 0 });
    r.cross();
    const pro = r.rem('pro');
    r.speak('con');
    r.wait(10 * S);
    expect(r.rem('pro')).toBe(pro + 10 * S);
    expect(r.rem('con')).toBe(0);
    expect(clockText(r.rem('con'))).toBe('00:00');
  });

  it('S11 正方已倒地、票数 10，反方说到归零：读秒；第 3 秒过线 → 奖励时间但引信不烧，设了发言方才烧', () => {
    const r = new Room().startPlay();
    r.do({ type: 'setRemaining', side: 'pro', ms: 0 });
    r.votes(10);
    r.do({ type: 'setRemaining', side: 'con', ms: 2 * S });
    r.speak('con');
    r.wait(2 * S);
    expect(inGrace(r.s)).toBe(true);
    expect(r.s.graceElapsed).toBe(0);
    r.wait(3 * S);
    expect(r.s.phase).toBe('PLAY');
    r.vote(1);
    expect(r.s.phase).toBe('BONUS');
    expect(r.s.speaker).toBe('none');
    expect(r.s.graceElapsed).toBeNull();
    r.wait(10 * S);
    expect(r.s.burned).toBe(0);
    r.speak('pro'); // 倒地的一方在奖励时间里也可以发言
    r.wait(1 * S);
    expect(r.s.burned).toBe(1 * S);
  });

  it('S12 读秒 5 秒内没过线：失败', () => {
    const r = new Room().startPlay();
    r.do({ type: 'setRemaining', side: 'pro', ms: 0 });
    r.votes(10);
    r.do({ type: 'setRemaining', side: 'con', ms: 2 * S });
    r.speak('con');
    r.wait(2 * S);
    r.wait(5 * S - 1);
    expect(r.s.phase).toBe('PLAY');
    r.wait(1);
    expect(r.s.phase).toBe('LOST');
    expect(r.events('lost')).toHaveLength(1);
  });

  it('S23 奖励时间正方发言中引信烧完：发言方变无人；下一题进入闯关时仍是无人', () => {
    const r = bonus11();
    r.wait(r.fuse());
    expect(r.s.phase).toBe('CLEARED');
    expect(r.s.speaker).toBe('none');
    r.do({ type: 'next' });
    expect(r.s.speaker).toBe('none');
    r.do({ type: 'startTopic' });
    expect(r.s.phase).toBe('PLAY');
    expect(r.s.speaker).toBe('none');
  });

  it('S24 抽题时双方都是 0:00，主控按开始：进入闯关并立即读秒', () => {
    const r = new Room();
    r.do({ type: 'startMatch' });
    r.do({ type: 'setRemaining', side: 'pro', ms: 0 });
    r.do({ type: 'setRemaining', side: 'con', ms: 0 });
    expect(r.s.phase).toBe('DRAW');
    r.do({ type: 'startTopic' });
    expect(r.s.phase).toBe('PLAY');
    expect(inGrace(r.s)).toBe(true);
    expect(r.s.graceElapsed).toBe(0);
    expect(r.last.emitted.map((e) => e.type)).toContain('grace');
  });

  it('S25 读秒中主控把正方改成 0:30：读秒取消，回到正常闯关；事件带 manual', () => {
    const r = new Room();
    r.do({ type: 'startMatch' });
    r.do({ type: 'setRemaining', side: 'pro', ms: 0 });
    r.do({ type: 'setRemaining', side: 'con', ms: 0 });
    r.do({ type: 'startTopic' });
    r.wait(2 * S);
    expect(inGrace(r.s)).toBe(true);
    r.do({ type: 'setRemaining', side: 'pro', ms: 30 * S });
    expect(inGrace(r.s)).toBe(false);
    expect(r.s.graceElapsed).toBeNull();
    expect(r.s.phase).toBe('PLAY');
    const types = r.last.emitted.filter((e) => e.manual).map((e) => e.type);
    expect(types).toEqual(expect.arrayContaining(['setRemaining', 'revive', 'graceCancel']));
    r.wait(10 * S);
    expect(r.s.phase).toBe('PLAY'); // 不会再因为读秒失败
  });

  it('S28 剩 0.4 秒显示 00:01；归零的同一时刻显示 00:00 并倒地', () => {
    const r = new Room().startPlay();
    r.do({ type: 'setRemaining', side: 'pro', ms: 400 });
    expect(clockText(r.rem('pro'))).toBe('00:01');
    r.speak('pro');
    r.wait(399);
    expect(clockText(r.rem('pro'))).toBe('00:01');
    expect(isDown(r.s, 'pro')).toBe(false);
    r.wait(1);
    expect(clockText(r.rem('pro'))).toBe('00:00');
    expect(isDown(r.s, 'pro')).toBe(true);
    expect(r.events('down').at(-1)?.at).toBe(r.t);
  });

  it('S35 闯关中反方发言、剩 2:00，主控改成 0：反方倒地，发言方变无人，事件带 manual', () => {
    const r = new Room().startPlay();
    r.do({ type: 'setRemaining', side: 'con', ms: 120 * S });
    r.speak('con');
    r.wait(1);
    r.do({ type: 'setRemaining', side: 'con', ms: 0 });
    expect(isDown(r.s, 'con')).toBe(true);
    expect(r.s.speaker).toBe('none');
    const down = r.last.emitted.find((e) => e.type === 'down');
    expect(down?.manual).toBe(true);
    expect(r.last.emitted.find((e) => e.type === 'setRemaining')?.manual).toBe(true);
  });
});

describe('跳题和抽题（§7、§8）', () => {
  it('S13 票数 6 时正方跳题：进入抽题；票作废，时间不退，过关数不变，正方跳题权 0', () => {
    const r = new Room().startPlay().speak('pro');
    r.wait(30 * S);
    r.votes(6);
    const pro = r.rem('pro');
    const con = r.rem('con');
    r.do({ type: 'skip', side: 'pro' });
    expect(r.s.phase).toBe('DRAW');
    expect(r.s.voteCount).toBe(0);
    expect(r.s.judges.every((j) => j.votes === 3)).toBe(true);
    expect(r.rem('pro')).toBe(pro);
    expect(r.rem('con')).toBe(con);
    expect(r.s.clearedCount).toBe(0);
    expect(r.s.pro.skipsLeft).toBe(0);
    expect(r.s.speaker).toBe('none');
  });

  it('S14 正方再次跳题：拒绝', () => {
    const r = new Room().startPlay();
    r.do({ type: 'skip', side: 'pro' });
    r.do({ type: 'startTopic' });
    const res = r.try({ type: 'skip', side: 'pro' });
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('no-skips');
    expect(r.s.phase).toBe('PLAY');
  });

  it('S15 奖励时间里任一方跳题：拒绝', () => {
    const r = bonus11();
    for (const side of ['pro', 'con'] as const) {
      const res = r.try({ type: 'skip', side });
      expect(res.ok).toBe(false);
      expect(res.reason).toBe('phase');
    }
    expect(r.s.phase).toBe('BONUS');
  });

  it('S26 正方倒地、还有跳题权：可以跳题', () => {
    const r = new Room().startPlay();
    r.do({ type: 'setRemaining', side: 'pro', ms: 0 });
    expect(r.try({ type: 'skip', side: 'pro' }).ok).toBe(true);
    expect(r.s.phase).toBe('DRAW');
  });

  it('S27 被跳过的题本场不再出现', () => {
    const r = new Room().startPlay();
    const skipped = r.s.topic!.id;
    r.do({ type: 'skip', side: 'pro' });
    const seen: string[] = [r.s.topic!.id];
    for (;;) {
      const res = r.try({ type: 'redraw' });
      if (!res.ok) {
        expect(res.reason).toBe('pool-empty');
        break;
      }
      seen.push(r.s.topic!.id);
    }
    expect(seen).not.toContain(skipped);
    expect(new Set(seen).size).toBe(seen.length); // 也没有重复
    expect(seen.length).toBe(29); // 30 道题，跳过的那道之外全抽了一遍
  });
});

describe('票（§6.1）', () => {
  it('S16 同一个 voteId 重发 3 次：只计 1 票（闯关和奖励时间都一样）', () => {
    const r = new Room().startPlay();
    for (let i = 0; i < 3; i++) r.vote(1, 'same');
    expect(r.s.voteCount).toBe(1);
    expect(r.judge(1).votes).toBe(2);
    r.cross([2, 3, 4, 5, 6, 7]);
    const cells = r.s.totalCells;
    for (let i = 0; i < 3; i++) r.vote(1, 'same-bonus');
    expect(r.s.totalCells).toBe(cells + 1);
  });

  it('S17 上一题有评委用完票，进入抽题：所有评委 3 票，票数条清零，回票进度清零', () => {
    const r = new Room().startPlay().speak('pro');
    r.votes(3, [1]);
    r.cross([2, 3, 4, 5, 6, 7]);
    r.wait(30 * S); // 有人回了 1 票、进度走到一半
    expect(r.s.judges.some((j) => j.recharge > 0)).toBe(true);
    r.wait(r.fuse());
    r.do({ type: 'next' });
    expect(r.s.phase).toBe('DRAW');
    expect(r.s.judges.every((j) => j.votes === 3 && j.recharge === 0)).toBe(true);
    expect(r.s.voteCount).toBe(0);
    expect(r.s.totalCells).toBe(0);
  });
});

describe('胜负（§9）', () => {
  it('S18 已过 7 关，第 8 题引信烧完：过关过场，过关数 8；主控确认后通关', () => {
    const r = new Room();
    r.do({ type: 'startMatch' });
    for (let level = 1; level <= 8; level++) {
      r.do({ type: 'startTopic' });
      r.speak('pro');
      r.cross();
      r.wait(r.fuse());
      expect(r.s.phase).toBe('CLEARED');
      expect(r.s.clearedCount).toBe(level);
      if (level < 8) r.do({ type: 'next' });
    }
    expect(r.s.phase).toBe('CLEARED');
    r.do({ type: 'next' });
    expect(r.s.phase).toBe('WON');
  });
});

describe('暂停（§4.2）', () => {
  it('S19 暂停再恢复：发言钟、引信、回票、读秒在暂停期间全部不变', () => {
    // 闯关中的发言钟
    const a = new Room().startPlay().speak('pro');
    a.wait(5 * S);
    const pro = a.rem('pro');
    a.do({ type: 'pause' });
    expect(nextDeadline(a.s)).toBeNull();
    a.wait(60 * S);
    expect(a.rem('pro')).toBe(pro);
    a.do({ type: 'resume' });
    a.wait(1 * S);
    expect(a.rem('pro')).toBe(pro - 1 * S);

    // 奖励时间的引信、回票、回血
    const b = new Room().startPlay().speak('pro');
    b.votes(3, [1]);
    b.cross([2, 3, 4, 5, 6, 7]);
    b.wait(7 * S);
    const snap = { fuse: b.fuse(), rc: b.judge(1).recharge, con: b.rem('con'), pro: b.rem('pro') };
    b.do({ type: 'pause' });
    b.wait(60 * S);
    expect({ fuse: b.fuse(), rc: b.judge(1).recharge, con: b.rem('con'), pro: b.rem('pro') }).toEqual(snap);
    b.do({ type: 'resume' });
    b.wait(1 * S);
    expect(b.fuse()).toBe(snap.fuse - 1 * S);

    // 读秒
    const c = new Room();
    c.do({ type: 'startMatch' });
    c.do({ type: 'setRemaining', side: 'pro', ms: 0 });
    c.do({ type: 'setRemaining', side: 'con', ms: 0 });
    c.do({ type: 'startTopic' });
    c.wait(2 * S);
    c.do({ type: 'pause' });
    c.wait(60 * S);
    expect(c.s.phase).toBe('PLAY');
    expect(c.s.graceElapsed).toBe(2 * S);
    c.do({ type: 'resume' });
    c.wait(3 * S);
    expect(c.s.phase).toBe('LOST');
  });
});

describe('参数（§3）', () => {
  it('S22 建房设 judgeCount 5、回票 20 秒、每格 4 秒：警告 5 × 4 = 20 不大于回票间隔，仍可创建', () => {
    const r = createRoom({ params: { judgeCount: 5, rechargeSeconds: 20, cellSeconds: 4 }, topics: ['题'], now: 0 });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.warnings).toHaveLength(1);
      expect(r.warnings[0]).toContain('20');
    }
  });

  it('S30 建房设 maxCells 11（threshold 11）：拒绝', () => {
    const r = createRoom({ params: { maxCells: 11 }, topics: ['题'], now: 0 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('maxcells-not-above-threshold');
  });

  it('S39 抽题时主控把 judgeCount 从 7 改成 6：下一题过线票数 10', () => {
    const r = new Room();
    r.do({ type: 'startMatch' });
    r.do({ type: 'setJudgeCount', judgeCount: 6 });
    expect(threshold(r.s.params)).toBe(10);
    expect(r.s.judges).toHaveLength(6);
    r.do({ type: 'startTopic' });
    r.votes(9);
    expect(r.s.phase).toBe('PLAY');
    r.votes(1);
    expect(r.s.phase).toBe('BONUS');
    expect(r.s.totalCells).toBe(10);
  });
});

describe('主控的手动兜底（§10.1）', () => {
  it('S31 引信剩 10 秒、评委 A 刚投过票，主控对 A 减票：引信剩 6 秒，A 的票 +1', () => {
    const r = bonus11();
    r.wait(38 * S); // 引信剩 6 秒
    r.vote(1); // A 刚投过票 → 剩 10 秒
    expect(r.fuse()).toBe(10 * S);
    const votes = r.judge(1).votes;
    r.do({ type: 'reduceVote', seat: 1 });
    expect(r.fuse()).toBe(6 * S);
    expect(r.judge(1).votes).toBe(votes + 1);
  });

  it('S32 引信剩 3 秒时主控减票：拒绝', () => {
    const r = bonus11();
    r.wait(41 * S);
    expect(r.fuse()).toBe(3 * S);
    const res = r.try({ type: 'reduceVote', seat: 1 });
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('fuse-too-short');
    expect(r.fuse()).toBe(3 * S);
  });

  it('S33 闯关中票数 6，主控强制过关：过关，不经过奖励时间，非完美', () => {
    const r = new Room().startPlay();
    r.votes(6);
    r.do({ type: 'forceClear' });
    expect(r.s.phase).toBe('CLEARED');
    expect(r.s.lastClear).toEqual({ perfect: false, forced: true });
    expect(r.events('crossed')).toHaveLength(0);
    expect(r.s.clearedCount).toBe(1);
  });

  it('S34 满 30 格时主控强制过关：过关，非完美', () => {
    const r = bonusFull();
    r.do({ type: 'forceClear' });
    expect(r.s.phase).toBe('CLEARED');
    expect(r.s.lastClear).toEqual({ perfect: false, forced: true });
  });

  it('S36 跳题后、下一题还没开始时撤销：回到原题的闯关，票数和跳题权恢复，时间不变', () => {
    const r = new Room().startPlay().speak('pro');
    r.wait(20 * S);
    r.votes(6);
    const topic = r.s.topic!.id;
    const judges = r.s.judges.map((j) => j.votes);
    r.do({ type: 'skip', side: 'pro' });
    const pro = r.rem('pro');
    const con = r.rem('con');
    r.wait(15 * S); // 抽题阶段时间不走
    r.do({ type: 'undo' });
    expect(r.s.phase).toBe('PLAY');
    expect(r.s.topic!.id).toBe(topic);
    expect(r.s.voteCount).toBe(6);
    expect(r.s.judges.map((j) => j.votes)).toEqual(judges);
    expect(r.s.pro.skipsLeft).toBe(1);
    expect(r.rem('pro')).toBe(pro);
    expect(r.rem('con')).toBe(con);
  });

  it('S37 跳题后、下一题已经开始时撤销：拒绝', () => {
    const r = new Room().startPlay();
    r.votes(6);
    r.do({ type: 'skip', side: 'pro' });
    r.do({ type: 'startTopic' });
    const res = r.try({ type: 'undo' });
    expect(res.ok).toBe(false);
    expect(r.s.phase).toBe('PLAY');
    expect(r.s.pro.skipsLeft).toBe(0);
  });

  it('S41 票数 10、评委 3 有票，主控代投 3 号：等同真票，进入奖励时间，评委 3 的票 −1，事件带 manual', () => {
    const r = new Room().startPlay();
    r.votes(10, [1, 2, 4, 5, 6, 7]);
    expect(r.judge(3).votes).toBe(3);
    r.do({ type: 'proxyVote', seat: 3, voteId: r.newId() });
    expect(r.s.phase).toBe('BONUS');
    expect(r.judge(3).votes).toBe(2);
    const v = r.last.emitted.find((e) => e.type === 'vote');
    expect(v?.manual).toBe(true);
    expect(v?.seat).toBe(3);
  });

  it('S42 评委 3 已经没票，主控代投 3 号：拒绝', () => {
    const r = new Room().startPlay();
    r.votes(3, [3]);
    const res = r.try({ type: 'proxyVote', seat: 3, voteId: r.newId() });
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('no-votes');
    expect(r.s.voteCount).toBe(3);
  });
});

describe('联网阶段的场景（阶段 3 再做）', () => {
  it.skip('S21 评委端断线 30 秒后重连：收到完整快照，票数与回票进度和服务器一致', () => {});
  it.skip('S38 评委 C 离线，奖励时间里发言 20 秒：C 的回票照常累积；重连后与服务器一致', () => {});
  it.skip('S40 主控电脑失联，另一台设备用主控口令进入：获得操作权；原设备重连后只读', () => {});
});
