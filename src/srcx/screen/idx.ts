/**
 * 引擎发出的事件 → 动效要用的时刻表。
 * 大屏所有的动效都从「事件发生了多久」算出来，所以同一份事件、同一个时刻永远画出同一帧（定格截图也对）。
 * 只在事件列表变了的时候重算（收到主控台的更新，或本机推算出了还没收到的到点事件）。
 */

import type { Emitted, Side } from '../engine/index.ts';
import { ARR } from './layout.ts';

const NEG = -Infinity;

export interface VoteEv {
  key: string;
  at: number;
  seat: number | null;
  /** 点亮哪一格（0 起） */
  cell: number;
  phase: 'PLAY' | 'BONUS';
  /** 这一票让票数过线 */
  crossing: boolean;
  /** 观众票（第几张；不是观众票是 0）：光从观众模块出发 */
  aud: number;
}

interface SideMark {
  at: number;
  manual: boolean;
}

export class Idx {
  /* ---- 当前这道题（最近一次 draw 之后） ---- */
  drawAt = NEG;
  startAt = NEG;
  crossedAt = NEG;
  crossedCells = 0;
  clearedAt = NEG;
  perfect = false;
  forced = false;
  /** 闯关阶段每一格的票到达的时刻 */
  voteArr: number[] = [];
  /** 奖励时间里续上的每一格到达的时刻 */
  fuseArr: number[] = [];
  /** 每位评委最近一票、最近一次回票 */
  judgeVoteAt: number[] = [];
  rechargeAt: number[] = [];
  lastCellAt = NEG;
  lastCellClearAt = NEG;
  /** 第 k 张观众票到的时刻（下标 = 第几张） */
  audAt: number[] = [];

  /* ---- 全场 ---- */
  matchStartAt = NEG;
  /** 上一道题过关的时刻（新题开始后「过关」灯从这里熄） */
  prevClearedAt = NEG;
  wonAt = NEG;
  lostAt = NEG;
  graceAt = NEG;
  graceCancelAt = NEG;
  pauseAt = NEG;
  resumeAt = NEG;
  speakerAt = NEG;
  down: Record<Side, SideMark> = { pro: { at: NEG, manual: false }, con: { at: NEG, manual: false } };
  revive: Record<Side, SideMark> = { pro: { at: NEG, manual: false }, con: { at: NEG, manual: false } };
  skip: Record<Side, number> = { pro: NEG, con: NEG };
  skipAt = NEG;
  skipSide: Side | null = null;
  /** 跳题那一刻票数条亮着几格（让它们从右往左熄掉） */
  skipDrain = 0;
  /** 最近的票（光路用） */
  votes: VoteEv[] = [];
  /** 顿帧：[时刻, 毫秒] */
  holds: [number, number][] = [];
  /** 最近一个事件的时刻 */
  latest = NEG;

  constructor(
    events: readonly Emitted[],
    readonly maxCells: number,
    readonly judgeCount: number,
  ) {
    this.resetTopic();
    let running = 0; // 闯关阶段的票数（跳题时用）
    let n = 0;
    for (const e of events) {
      n++;
      const at = e.at;
      this.latest = Math.max(this.latest, at);
      const side = e.side as Side | undefined;
      switch (e.type) {
        case 'matchStart':
          this.matchStartAt = at;
          break;
        case 'draw':
          this.resetTopic();
          this.drawAt = at;
          running = 0;
          break;
        case 'topicStart':
          this.startAt = at;
          break;
        case 'vote': {
          const seat = (e.seat as number | null) ?? null;
          const phase = e.phase === 'BONUS' ? 'BONUS' : 'PLAY';
          const cell = (phase === 'PLAY' ? (e.voteCount as number) : (e.totalCells as number)) - 1;
          if (phase === 'PLAY') {
            this.voteArr[cell] = at + ARR;
            if (e.x2 && cell > 0) this.voteArr[cell - 1] = at + ARR; // 随机事件「双倍票」：一票亮两格
            running = cell + 1;
          } else {
            this.fuseArr[cell] = at + ARR;
            if (e.x2 && cell > 0) this.fuseArr[cell - 1] = at + ARR;
          }
          if (seat !== null) this.judgeVoteAt[seat] = at;
          const aud = Number(e.audience) || 0;
          if (aud) this.audAt[aud] = at;
          this.votes.push({ key: `${at}|${seat}|${cell}|${n}`, at, seat, cell, phase, crossing: false, aud });
          this.holds.push([at + ARR, 60]);
          break;
        }
        case 'reduce':
          if (e.phase === 'PLAY') running = Math.max(0, running - 1);
          break;
        case 'crossed': {
          this.crossedAt = at;
          this.crossedCells = (e.totalCells as number) ?? 0;
          const v = this.votes[this.votes.length - 1];
          if (v && v.at === at) {
            v.crossing = true;
            const h = this.holds[this.holds.length - 1];
            if (h) h[1] = 100;
          }
          break;
        }
        case 'cleared':
          this.clearedAt = at;
          this.prevClearedAt = at;
          this.perfect = !!e.perfect;
          this.forced = !!e.forced;
          this.holds.push([at, 80]);
          break;
        case 'won':
          this.wonAt = at;
          this.holds.push([at, 100]);
          break;
        case 'lost':
          this.lostAt = at;
          this.holds.push([at, 100]);
          break;
        case 'grace':
          this.graceAt = at;
          break;
        case 'graceCancel':
          this.graceCancelAt = at;
          break;
        case 'pause':
          this.pauseAt = at;
          break;
        case 'resume':
          this.resumeAt = at;
          break;
        case 'speaker':
          this.speakerAt = at;
          break;
        case 'down':
          if (side) {
            this.down[side] = { at, manual: !!e.manual };
            if (!e.manual) this.holds.push([at, 60]);
          }
          break;
        case 'revive':
          if (side) this.revive[side] = { at, manual: !!e.manual };
          break;
        case 'skip':
          if (side) {
            this.skip[side] = at;
            this.skipAt = at;
            this.skipSide = side;
            this.skipDrain = running;
            this.holds.push([at, 60]);
          }
          break;
        case 'lastCell':
          this.lastCellAt = at;
          break;
        case 'lastCellClear':
          this.lastCellClearAt = at;
          break;
        case 'recharge': {
          const seat = e.seat as number;
          this.rechargeAt[seat] = at;
          break;
        }
      }
    }
    if (this.votes.length > 24) this.votes = this.votes.slice(-24);
    if (this.holds.length > 16) this.holds = this.holds.slice(-16);
  }

  private resetTopic() {
    this.drawAt = NEG;
    this.startAt = NEG;
    this.crossedAt = NEG;
    this.crossedCells = 0;
    this.clearedAt = NEG;
    this.perfect = false;
    this.forced = false;
    this.voteArr = new Array(this.maxCells + 2).fill(NEG);
    this.fuseArr = new Array(this.maxCells + 2).fill(NEG);
    this.judgeVoteAt = new Array(this.judgeCount + 2).fill(NEG);
    this.rechargeAt = new Array(this.judgeCount + 2).fill(NEG);
    this.lastCellAt = NEG;
    this.lastCellClearAt = NEG;
    this.audAt = [];
  }

  /** 顿帧累计：从 now 往回，最近的顿帧吃掉了多少毫秒（只给环境动效用：火头闪烁、交输光导、光点） */
  holdOffset(now: number): number {
    let x = 0;
    for (const [h, d] of this.holds) {
      const a = now - h;
      if (a > 0 && a < 1500) x += Math.min(a, d);
    }
    return x;
  }

  /** 过线后整排从蓝换成琥珀：第 i 格换色的时刻 */
  wave(i: number): number {
    return this.crossedAt + ARR + 170 + i * 55;
  }
  /** 换色到最后一格 */
  waveEnd(): number {
    return this.wave(Math.max(0, this.crossedCells - 1)) + 20;
  }
}
