/**
 * 赛制介绍里的小动画：按剧本把事件喂给真的规则引擎（src/srcx/engine），字幕从引擎的状态和它发出的事件里来。
 * 这个文件不碰 DOM，Node 里也能跑（核对字幕和引擎行为用）。
 *
 * 演示时间（毫秒）从 0 开始；剧本里每一步在某个演示时刻做一件事。播放时演示时间按倍速往前走，
 * 每一帧先把到点的步骤喂给引擎（apply），再把状态推进到当前时刻（advance）。
 */

import { advance, apply, createRoom, type Applied, type Emitted, type Event, type Params, type State } from '../../engine/index.ts';

/** 字幕前面那颗灯的颜色，和大屏一样一种颜色一种意思 */
export type Tone = 'off' | 'white' | 'blue' | 'amber' | 'heal' | 'green' | 'red' | 'orange';

export interface Step {
  /** 演示时刻（毫秒） */
  at: number;
  /** 这一步喂给引擎的事件 */
  ev?: Event;
  /** 这一步故意做一件引擎会拒绝的事（演示「不能这样」）。没被拒绝就是剧本写错了 */
  reject?: boolean;
  /** 字幕：可以按引擎处理完以后的状态和结果来写 */
  say?: string | ((s: State, r: Applied | null) => string | null);
  tone?: Tone;
  /** 从这一步起的播放倍速（快进） */
  speed?: number;
}

/** 引擎事件的字幕：拿到事件、处理完的状态，和这一轮里这种事件是第几次（从 1 起）。返回 null 不出字幕 */
export type OnEvent = (e: Emitted, s: State, n: number) => string | null;

export interface Scene {
  id: string;
  /** 标题（中文刻字） */
  title: string;
  params: Partial<Params>;
  topics: string[];
  /** 演示时刻 0 先做的事（建房以后），不出字幕 */
  setup: Event[];
  steps: Step[];
  /** 演示一共多长（毫秒），到了就停在最后一帧，过一会儿从头再来 */
  end: number;
  /** 这一场的整体倍速 */
  speed?: number;
  /** 引擎事件的字幕（盖过默认的；写 null 就不出） */
  on?: Record<string, OnEvent | null>;
  /** 大屏上的跳题灯这一场要不要显示 */
  showSkip?: boolean;
  /** 页面上的一句说明：演示改了哪些数 */
  note: string;
}

export interface Caption {
  at: number;
  text: string;
  tone: Tone;
}

const SIDE: Record<string, string> = { pro: '正方', con: '反方' };

/** 默认的事件字幕。场景里可以改写或关掉 */
const DEFAULT_ON: Record<string, { tone: Tone; say: OnEvent }> = {
  crossed: { tone: 'amber', say: (e) => `过线！票数条变成 ${e.totalCells} 格引信，进入奖励时间` },
  lastCell: { tone: 'red', say: () => '最后一格：引信只剩一格，变红告警' },
  lastCellClear: { tone: 'amber', say: () => '续上了：最后一格的告警解除' },
  cleared: { tone: 'orange', say: (e, s) => (e.perfect ? `引信续满 ${s.params.maxCells} 格，再自然烧完：完美过关` : '引信烧完：过关') },
  down: { tone: 'red', say: (e) => `${SIDE[e.side as string]}倒地：时间走到 00:00，发言方自动变成「无人」` },
  revive: { tone: 'green', say: (e) => `${SIDE[e.side as string]}复活：剩余时间从 00:00 涨回来了` },
  grace: { tone: 'red', say: (e) => `双方都倒地：开始 ${e.seconds} 秒读秒` },
  lost: { tone: 'red', say: () => '读秒走完还没过线：挑战失败' },
  skip: { tone: 'white', say: (e) => `${SIDE[e.side as string]}跳题：这道题作废，已投的票清零，换一道新题` },
  recharge: { tone: 'blue', say: () => null },
};

export class Sim {
  readonly scene: Scene;
  s!: State;
  /** 演示时间（毫秒） */
  t = 0;
  /** 下一步的下标 */
  private i = 0;
  /** 这一轮里每种事件出现了几次 */
  private seen: Record<string, number> = {};
  /** 最近的字幕 */
  caption: Caption = { at: 0, text: '', tone: 'off' };
  /** 当前倍速 */
  speed = 1;
  /** 最近一次复活 / 来票 / 过线的演示时刻（给画面做短暂的灯效） */
  fx: { revive: Record<string, number>; vote: Record<number, number>; crossed: number; cell: number } = { revive: {}, vote: {}, crossed: -1e9, cell: -1e9 };
  /** 剧本写错的地方（该拒绝的没拒绝、不该拒绝的被拒绝了）。核对用 */
  problems: string[] = [];
  /** 这一轮所有字幕（核对用） */
  log: Caption[] = [];

  constructor(scene: Scene) {
    this.scene = scene;
    this.reset();
  }

  reset() {
    const r = createRoom({ params: this.scene.params, topics: this.scene.topics, seed: 3, now: 0 });
    if (!r.ok) throw new Error(`${this.scene.id}：${r.message}`);
    this.s = r.state;
    for (const ev of this.scene.setup) {
      const a = apply(this.s, ev, 0);
      if (!a.ok) this.problems.push(`${this.scene.id} 准备阶段 ${ev.type} 被拒绝：${a.message}`);
      this.s = a.state;
    }
    this.t = 0;
    this.i = 0;
    this.seen = {};
    this.speed = this.scene.speed ?? 1;
    this.fx = { revive: {}, vote: {}, crossed: -1e9, cell: -1e9 };
    this.caption = { at: 0, text: '', tone: 'off' };
    this.log = [];
  }

  get done() {
    return this.t >= this.scene.end;
  }

  /** 演示时间推进到 to（不超过 end）。途中到点的步骤按顺序喂给引擎。 */
  step(to: number) {
    const end = Math.min(to, this.scene.end);
    const steps = this.scene.steps;
    while (this.i < steps.length && steps[this.i].at <= end) {
      const st = steps[this.i++];
      let r: Applied | null = null;
      if (st.ev) {
        r = apply(this.s, st.ev, st.at);
        this.s = r.state;
        if (st.reject && r.ok) this.problems.push(`${this.scene.id} @${st.at} ${st.ev.type} 应该被拒绝，引擎却接受了`);
        if (!st.reject && !r.ok) this.problems.push(`${this.scene.id} @${st.at} ${st.ev.type} 被拒绝：${r.message}`);
      } else {
        r = advance(this.s, st.at);
        this.s = r.state;
      }
      // 这一步自己的字幕先出，引擎事件的字幕（比如过线）跟在后面、盖过它
      if (st.speed) this.speed = st.speed;
      const text = typeof st.say === 'function' ? st.say(this.s, r) : st.say;
      if (text) this.say(st.at, text, st.tone ?? 'white');
      this.events(r.emitted);
    }
    const a = advance(this.s, end);
    this.s = a.state;
    this.events(a.emitted);
    this.t = end;
  }

  private say(at: number, text: string, tone: Tone) {
    this.caption = { at, text, tone };
    this.log.push(this.caption);
  }

  private events(list: Emitted[]) {
    for (const e of list) {
      const n = (this.seen[e.type] = (this.seen[e.type] ?? 0) + 1);
      if (e.type === 'revive') this.fx.revive[e.side as string] = e.at;
      if (e.type === 'vote') {
        this.fx.vote[e.seat as number] = e.at;
        this.fx.cell = e.at;
      }
      if (e.type === 'crossed') this.fx.crossed = e.at;
      const custom = this.scene.on?.[e.type];
      const def = DEFAULT_ON[e.type];
      if (custom === null) continue;
      const text = custom ? custom(e, this.s, n) : def ? def.say(e, this.s, n) : null;
      if (text) this.say(e.at, text, def?.tone ?? 'white');
    }
  }
}
