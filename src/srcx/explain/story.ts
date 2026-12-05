/**
 * 规则动画里的「故事」：一局按剧本走的比赛，交给真的规则引擎（src/srcx/engine）去算。
 * 画面上的时间、票数、引信、回票、倒地、复活、读秒都从引擎状态里读，所以和规则一致。
 *
 * 时间单位：剧本里用「比赛时间」（秒），引擎里是毫秒。每一步把自己的播放时间映射到比赛时间（可以快进），见 steps.ts。
 * 每一帧都从头算到当前时刻（几十次 apply，很便宜），不留中间状态：倒回、跳步都对。
 */

import { advance, apply, createRoom, type Emitted, type Event, type Params, type State } from '../engine/index.ts';

export interface StoryDef {
  id: string;
  params?: Partial<Params>;
  topics: string[];
  seed?: number;
  /** 比赛时间 0 做的事（建房以后） */
  setup: Event[];
}

/** 剧本里的一件事：比赛时间（秒）+ 事件 */
export interface Beat {
  g: number;
  ev: Event;
}

export class Story {
  private d: StoryDef;
  private beats: Beat[] = [];
  /** 从头跑到 end 的完整事件表（引擎发出的，带时刻），给特效和音效用 */
  events: Emitted[] = [];
  /** 被引擎拒绝的剧本事件（核对用：除了故意演示「不行」的，应该没有） */
  rejected: { g: number; type: string; message: string }[] = [];
  private base!: State;
  private vid = 0;

  constructor(def: StoryDef) {
    this.d = def;
  }

  get id() {
    return this.d.id;
  }

  /** 题号（t1、t2……）→ 题目 */
  topicText(id: unknown): string {
    const m = /^t(\d+)$/.exec(String(id));
    return m ? (this.d.topics[Number(m[1]) - 1] ?? '') : '';
  }

  /** 加一件事。投票不用写 voteId（自动编号） */
  add(g: number, ev: Event) {
    if (ev.type === 'vote' && !ev.voteId) ev = { ...ev, voteId: `${this.d.id}-${++this.vid}` };
    this.beats.push({ g, ev });
  }

  /** 剧本写完以后调一次：排好顺序，跑一遍完整的，记下所有引擎事件 */
  seal(end: number) {
    this.beats.sort((a, b) => a.g - b.g);
    const r = createRoom({ params: this.d.params, topics: this.d.topics, seed: this.d.seed ?? 5, now: 0 });
    if (!r.ok) throw new Error(`${this.d.id}：${r.message}`);
    let s = r.state;
    const out: Emitted[] = [];
    for (const ev of this.d.setup) {
      const a = apply(s, ev, 0);
      if (!a.ok) this.rejected.push({ g: 0, type: ev.type, message: a.message ?? '' });
      s = a.state;
      out.push(...a.emitted);
    }
    this.base = s;
    for (const b of this.beats) {
      const a = apply(s, b.ev, b.g * 1000);
      if (!a.ok) this.rejected.push({ g: b.g, type: b.ev.type, message: a.message ?? '' });
      s = a.state;
      out.push(...a.emitted);
    }
    const a = advance(s, end * 1000);
    out.push(...a.emitted);
    this.events = out;
  }

  /** 比赛时间 g（秒）时的状态 */
  at(g: number): State {
    const ms = g * 1000;
    let s = this.base;
    for (const b of this.beats) {
      if (b.g * 1000 > ms) break;
      s = apply(s, b.ev, b.g * 1000).state;
    }
    return advance(s, ms).state;
  }

  /**
   * 比赛时间 g 以前（含）最后一件剧本事刚发生完的状态（不往后推时间），和那是第几件。
   * 给评委手机用：手机自己从这里推到「现在」（和真的评委端一样），k 变了才重发状态。
   */
  beatAt(g: number): { state: State; k: number } {
    const ms = g * 1000;
    let s = this.base;
    let k = 0;
    for (const b of this.beats) {
      if (b.g * 1000 > ms) break;
      s = apply(s, b.ev, b.g * 1000).state;
      k++;
    }
    return { state: s, k };
  }

  /** g 秒以前（含）发生的引擎事件 */
  until(g: number): Emitted[] {
    const ms = g * 1000 + 1e-6;
    return this.events.filter((e) => e.at <= ms);
  }

  /** (g0, g1] 之间要「到达」的投票（剧本里的），给画面画飞行中的光点 */
  votesBetween(g0: number, g1: number): { g: number; seat: number }[] {
    const out: { g: number; seat: number }[] = [];
    for (const b of this.beats) if (b.ev.type === 'vote' && b.g > g0 && b.g <= g1) out.push({ g: b.g, seat: b.ev.seat });
    return out;
  }
}
