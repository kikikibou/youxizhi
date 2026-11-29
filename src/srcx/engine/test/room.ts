/** 测试用的小房间：按时间顺序喂事件，时间推进时按 nextDeadline 逐个 tick（模拟服务器的定时器）。 */

import {
  apply,
  createRoom,
  fuseRemaining,
  nextDeadline,
  type Applied,
  type Emitted,
  type Event,
  type JudgeState,
  type Params,
  type Side,
  type Speaker,
  type State,
} from '../index.ts';

export const TOPICS = Array.from({ length: 30 }, (_, i) => `测试辩题 ${i + 1}`);

export class Room {
  s: State;
  /** 当前时刻（毫秒） */
  t = 0;
  /** 引擎发出的所有事件 */
  log: Emitted[] = [];
  last!: Applied;
  private vid = 0;

  constructor(params?: Partial<Params>, seed = 7) {
    const r = createRoom({ params, topics: TOPICS, seed, now: 0 });
    if (!r.ok) throw new Error(r.message);
    this.s = r.state;
  }

  /** 处理一个事件，不管成败。 */
  try(e: Event): Applied {
    const r = apply(this.s, e, this.t);
    this.s = r.state;
    this.log.push(...r.emitted);
    this.last = r;
    return r;
  }

  /** 处理一个事件，必须成功。 */
  do(e: Event): Applied {
    const r = this.try(e);
    if (!r.ok) throw new Error(`${e.type} 被拒绝：${r.message}`);
    return r;
  }

  /** 时间往前走 ms 毫秒。途中按 nextDeadline 到点 tick，和服务器的做法一样。 */
  wait(ms: number) {
    const end = this.t + ms;
    for (let i = 0; i < 10_000; i++) {
      const d = nextDeadline(this.s);
      if (d === null || d > end) break;
      this.t = Math.max(this.t, d);
      this.try({ type: 'tick' });
    }
    this.t = end;
    this.try({ type: 'tick' });
  }

  /** 开赛并开始第一题（DRAW → PLAY）。 */
  startPlay() {
    this.do({ type: 'startMatch' });
    this.do({ type: 'startTopic' });
    return this;
  }

  speak(sp: Speaker) {
    this.do({ type: 'setSpeaker', speaker: sp });
    return this;
  }

  /** 某个座位投一票（评委自己投）。 */
  vote(seat: number, voteId = this.newId()) {
    return this.try({ type: 'vote', seat, voteId });
  }

  /** 在同一时刻投 n 票，按座位顺序轮流（只用给定的座位）。 */
  votes(n: number, seats = this.s.judges.map((j) => j.seat)) {
    let cast = 0;
    for (let guard = 0; cast < n && guard < 1000; guard++) {
      const seat = seats[guard % seats.length];
      if (this.judge(seat).votes <= 0) continue;
      this.do({ type: 'vote', seat, voteId: this.newId() });
      cast++;
    }
    if (cast < n) throw new Error(`只投出了 ${cast} 票`);
    return this;
  }

  /** 一直投到过线进入奖励时间。 */
  cross(seats?: number[]) {
    const need = Math.floor((this.s.params.judgeCount * this.s.params.maxVotes) / 2) + 1 - this.s.voteCount;
    return this.votes(need, seats);
  }

  newId() {
    this.vid += 1;
    return `v${this.vid}`;
  }

  judge(seat: number): JudgeState {
    const j = this.s.judges.find((x) => x.seat === seat);
    if (!j) throw new Error(`没有 ${seat} 号座位`);
    return j;
  }

  rem(side: Side) {
    return this.s[side].remaining;
  }

  fuse() {
    return fuseRemaining(this.s);
  }

  /** 从现在起发出的事件里，某种类型的 */
  events(type: string, since = 0) {
    return this.log.slice(since).filter((e) => e.type === type);
  }
}
