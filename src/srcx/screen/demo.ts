/**
 * 演示驱动：本页自己跑真的规则引擎（不需要主控台），给大屏喂和单机模式一模一样的 Feed。
 *
 * - ?demo              按剧本从入场一直演到通关，再演一场失败，循环。?speed=2 快放。
 * - ?demo=<场景>       跳到一个有代表性的瞬间并定格（截图用）。?t=<毫秒> 在这个瞬间前后挪；加 &run 从这一刻接着往下走。
 *
 * 场景的状态都是把真的事件按时刻喂进 newDoc / dispatch（规则引擎）得到的，没有手写的状态。
 */

import { nextDeadline, type Emitted, type Event, type Params, type Side, type Speaker, type State } from '../engine/index.ts';
import { dispatch, newDoc, type RoomDoc, type Roster } from '../room/doc.ts';
import type { Feed } from '../transport/host.ts';
import { portrait } from './demo-portraits.ts';
import type { Model } from './model.ts';
import type { Source } from './source.ts';

/** 定格场景的时间原点（固定，同一个网址永远画出同一帧） */
const T0 = Date.UTC(2026, 10, 29, 11, 0, 0);
const KEEP = 120_000;

const TOPICS: [string, string, string][] = [
  ['AI 时代，学一门外语还有没有必要', '有必要', '没必要'],
  ['如果可以删除一段记忆，你会删掉最痛苦的那一段吗', '会删', '不删'],
  ['大城市的年轻人该不该回老家发展', '该回', '不该回'],
  ['朋友圈应不应该设置三天可见', '应该', '不应该'],
  ['孩子的兴趣班应该由孩子自己选吗', '自己选', '家长选'],
  ['旅行的意义在于目的地还是路上', '目的地', '路上'],
  ['网购差评是消费者的权利还是负担', '权利', '负担'],
  ['高铁上应不应该设立静音车厢', '应该设', '不必设'],
  ['成年人还需要每年过生日吗', '需要', '不需要'],
  ['城市里应该多建公园还是多建停车场', '公园', '停车场'],
  ['读纸质书比读电子书更好吗', '纸质书', '电子书'],
  ['职场中应该把同事当朋友吗', '当朋友', '不当'],
];
const plain = TOPICS.map((t) => t[0]).join('\n');
const withStance = TOPICS.map((t) => t.join('｜')).join('\n');
const mixed = TOPICS.map((t, i) => (i % 2 ? t[0] : t.join('｜'))).join('\n');

const JUDGE_NAMES = ['周屿', '陈默', '苏青', '高远', '沈溪', '方舟', '何夕', '韩露', '江左'];

function roster(n: number, photos: boolean): Roster {
  return {
    pro: { name: '林一舟', photo: photos ? portrait('pro') : undefined },
    con: { name: '许知夏', photo: photos ? portrait('con') : undefined },
    judges: Array.from({ length: n }, (_, i) => ({ name: JUDGE_NAMES[i] ?? `评委 ${i + 1}`, photo: photos ? portrait('j' + i) : undefined })),
  };
}

/* ------------------------------------------------------------------ 剧本 */

interface Ctx {
  vid: number;
  rot: number;
}
type Dyn = (s: State, c: Ctx) => Event | null;
interface Step {
  t: number;
  ev: Event | Dyn;
}

/** 代投一票：指定座位有票就用它，否则轮着找一位还有票的评委；都没票了就投手动票 */
function vote(seat?: number): Dyn {
  return (s, c) => {
    c.vid++;
    let j = seat ? s.judges.find((x) => x.seat === seat && x.votes > 0) : undefined;
    if (!j) {
      const n = s.judges.length;
      for (let k = 0; k < n; k++) {
        const x = s.judges[(c.rot + k) % n];
        if (x.votes > 0) {
          j = x;
          c.rot = (c.rot + k + 1) % n;
          break;
        }
      }
    }
    return j ? { type: 'proxyVote', seat: j.seat, voteId: `demo-${c.vid}` } : { type: 'manualVote', voteId: `demo-${c.vid}` };
  };
}

class Script {
  steps: Step[] = [];
  t = 0;
  wait(ms: number) {
    this.t += ms;
    return this;
  }
  do(ev: Event | Dyn) {
    this.steps.push({ t: this.t, ev });
    return this;
  }
  speak(sp: Speaker) {
    return this.do({ type: 'setSpeaker', speaker: sp });
  }
  /** n 票，每隔 gap 毫秒一票（最后一票之后不等） */
  votes(n: number, gap: number, seats: number[] = []) {
    for (let k = 0; k < n; k++) {
      if (k) this.wait(gap);
      this.do(vote(seats[k]));
    }
    return this;
  }
  set(side: Side, ms: number) {
    return this.do({ type: 'setRemaining', side, ms });
  }
  /** 开赛 → 抽题 → 开始本题 → 正方发言 */
  open() {
    return this.do({ type: 'startMatch' }).wait(1500).do({ type: 'startTopic' }).wait(1000).speak('pro').wait(1500);
  }
  /** 主控强制过关几道题（快速把关卡推到后面） */
  skipAhead(n: number) {
    for (let k = 0; k < n; k++) this.do({ type: 'startTopic' }).wait(200).do({ type: 'forceClear' }).wait(200).do({ type: 'next' }).wait(200);
    return this;
  }
}

type Focus = number | { type: string; plus: number; side?: Side };

interface SceneDef {
  params?: Partial<Params>;
  topics?: string;
  photos?: boolean;
  script: (s: Script) => Focus;
}

/* ------------------------------------------------------------------ 一间本页的房间（和主控台的 LocalHost 一样处理事件） */

class Room {
  doc: RoomDoc;
  events: Emitted[] = [];
  ctx: Ctx = { vid: 0, rot: 0 };
  constructor(
    def: SceneDef,
    readonly base: number,
  ) {
    const r = newDoc({ params: def.params, topicsText: def.topics ?? plain, seed: 11, now: base, id: 'DEMO' });
    if (!r.ok) throw new Error(r.message);
    this.doc = { ...r.doc, roster: roster(r.doc.state.params.judgeCount, def.photos ?? true) };
  }
  run(ev: Event, at: number): Emitted[] {
    const { doc, result } = dispatch(this.doc, ev, at);
    this.doc = doc;
    for (const e of result.emitted) this.events.push(e);
    return result.emitted;
  }
  step(s: Step): Emitted[] {
    const ev = typeof s.ev === 'function' ? s.ev(this.doc.state, this.ctx) : s.ev;
    return ev ? this.run(ev, this.base + s.t) : [];
  }
  feed(now: number, events: Emitted[], full: boolean): Feed {
    const d = this.doc;
    return {
      roomId: 'DEMO',
      state: d.state,
      roster: d.roster,
      stances: d.stances,
      events: full ? this.events.filter((e) => e.at >= now - KEEP && e.at <= now) : events,
      full,
      offset: 0,
    };
  }
}

/* ------------------------------------------------------------------ 场景 */

const S = (fn: (s: Script) => Focus, more: Omit<SceneDef, 'script'> = {}): SceneDef => ({ ...more, script: fn });

export const SCENES: Record<string, SceneDef> = {
  lobby: S(() => 3000),
  draw: S((s) => {
    s.wait(1000).do({ type: 'startMatch' });
    return { type: 'draw', plus: 1200 };
  }),
  play: S((s) => {
    s.open().votes(6, 2400, [1, 3, 2, 5, 4, 6]);
    return s.t + 1700;
  }),
  'speaker-con': S((s) => {
    s.open().votes(3, 2400, [1, 3, 2]).wait(2000).speak('con').wait(1200).votes(3, 2500, [5, 4, 6]);
    return s.t + 1600;
  }),
  vote: S((s) => {
    s.open().votes(7, 2200, [1, 3, 2, 5, 4, 6, 3]);
    return { type: 'vote', plus: 160 };
  }),
  crossed: S((s) => {
    s.open().votes(11, 1800);
    return { type: 'crossed', plus: 450 };
  }),
  bonus: S((s) => {
    s.open().votes(11, 1800).wait(9600);
    return s.t;
  }),
  lastcell: S((s) => {
    s.open().votes(11, 1800);
    return { type: 'lastCell', plus: 230 };
  }),
  extend: S((s) => {
    s.open().votes(11, 1800).wait(12000).do(vote());
    return { type: 'vote', plus: 150 };
  }),
  heal: S((s) => {
    s.open().votes(11, 1800).wait(3000).speak('con');
    return { type: 'crossed', plus: 7040 };
  }),
  down: S((s) => {
    s.do({ type: 'startMatch' }).wait(1500).do({ type: 'startTopic' }).set('con', 6000).wait(1000).speak('con').wait(800).votes(4, 1200);
    return { type: 'down', plus: 270 };
  }),
  revive: S((s) => {
    s.do({ type: 'startMatch' }).wait(1500).do({ type: 'startTopic' }).set('con', 4000).wait(1000).speak('con');
    s.wait(4500).speak('pro').wait(500).votes(10, 1500).wait(1200).speak('none').wait(800).do(vote()).wait(2500).speak('pro');
    return { type: 'speaker', plus: 220 }; // 正方开口的这一刻反方开始被回血，复活
  }),
  grace: S((s) => {
    s.do({ type: 'startMatch' }).wait(1500).do({ type: 'startTopic' }).set('pro', 3000).set('con', 2500).wait(1000).speak('pro');
    s.wait(600).votes(4, 900).wait(1000).speak('con').wait(1200).votes(2, 800);
    return { type: 'grace', plus: 2100 };
  }),
  lowtime: S((s) => {
    s.do({ type: 'startMatch' }).wait(1500).do({ type: 'startTopic' }).set('pro', 40000).wait(1000).speak('pro').wait(1500).votes(5, 2000);
    return 2500 + 18150;
  }),
  skip: S((s) => {
    s.open().votes(5, 2000).wait(1500).do({ type: 'skip', side: 'con' });
    return { type: 'skip', plus: 520 };
  }),
  cleared: S((s) => {
    s.open().votes(11, 1800);
    return { type: 'cleared', plus: 360 };
  }),
  perfect: S((s) => {
    s.open().votes(11, 1600).wait(1500).votes(19, 1500);
    return { type: 'cleared', plus: 1650 };
  }),
  won: S((s) => {
    s.do({ type: 'startMatch' }).wait(500).skipAhead(7).do({ type: 'startTopic' }).wait(500).speak('pro').wait(800).votes(11, 1500).wait(47000).do({ type: 'next' });
    return { type: 'won', plus: 1500 };
  }),
  lost: S((s) => {
    s.do({ type: 'startMatch' }).wait(1500).do({ type: 'startTopic' }).set('pro', 3000).set('con', 2500).wait(1000).speak('pro');
    s.wait(600).votes(4, 900).wait(1000).speak('con').wait(1200).votes(2, 800);
    return { type: 'lost', plus: 900 };
  }),
  paused: S((s) => {
    s.open().votes(5, 2000).wait(1500).do({ type: 'pause' });
    return { type: 'pause', plus: 2500 };
  }),
  judges3: S(
    (s) => {
      s.open().votes(4, 2000, [1, 1, 1, 2]);
      return { type: 'vote', plus: 1500 };
    },
    { params: { judgeCount: 3 } },
  ),
  judges9: S(
    (s) => {
      s.open().votes(14, 1200, [1, 1, 1, 2, 2, 2, 3, 3, 4, 5, 6, 7, 8, 9]).wait(12000);
      return s.t;
    },
    { params: { judgeCount: 9 } },
  ),
  anonymous: S(
    (s) => {
      s.open().votes(7, 1800, [2, 2, 2, 1, 4, 5, 6]);
      return s.t + 1200;
    },
    { params: { judgePanel: 'anonymous' } },
  ),
  hidden: S(
    (s) => {
      s.do({ type: 'startMatch' }).wait(500).skipAhead(2).do({ type: 'startTopic' }).wait(500).speak('pro').wait(1000).votes(6, 2000);
      return s.t + 1000;
    },
    { params: { judgePanel: 'hidden' } },
  ),
  stance: S(
    (s) => {
      s.wait(500).do({ type: 'startMatch' });
      return { type: 'draw', plus: 1100 };
    },
    { topics: withStance },
  ),
  nophoto: S(
    (s) => {
      s.open().votes(3, 2000);
      return s.t + 900;
    },
    { photos: false },
  ),
};

function sortedSteps(def: SceneDef): { steps: Step[]; focus: Focus } {
  const sc = new Script();
  const focus = def.script(sc);
  const steps = sc.steps.slice().sort((a, b) => a.t - b.t);
  return { steps, focus };
}

/** 把场景跑到定格的那一刻 */
export function buildScene(def: SceneDef, tOff: number): { room: Room; now: number } {
  const { steps, focus } = sortedSteps(def);
  let at: number;
  if (typeof focus === 'number') at = T0 + focus;
  else {
    // 先整段跑一遍，找到要定格的那个事件
    const probe = new Room(def, T0);
    for (const s of steps) probe.step(s);
    const last = steps.length ? T0 + steps[steps.length - 1].t : T0;
    probe.run({ type: 'tick' }, Math.max(last, T0) + 200_000);
    const hits = probe.events.filter((e) => e.type === focus.type && (!focus.side || e.side === focus.side));
    const e = hits[hits.length - 1];
    at = (e ? e.at : last) + focus.plus;
  }
  at += tOff;
  const room = new Room(def, T0);
  for (const s of steps) if (T0 + s.t <= at) room.step(s);
  room.run({ type: 'tick' }, at);
  return { room, now: at };
}

/* ------------------------------------------------------------------ 连续演示（?demo） */

const ACT_A: SceneDef = {
  params: { targetLevels: 2, cellSeconds: 2 },
  topics: mixed,
  script: (s) => {
    s.wait(4000).do({ type: 'startMatch' }).wait(3000).do({ type: 'startTopic' }).wait(1000).speak('pro');
    s.wait(1000).votes(5, 1400).wait(1400).speak('con').wait(1000).votes(5, 1400).wait(1400).do(vote()); // 第 11 票：过线
    s.wait(6000).speak('pro').wait(3000).do(vote()).wait(1000).do(vote()); // 续两格
    s.wait(14500).do(vote()); // 最后一格时又到一票
    s.wait(7500).do({ type: 'next' }); // 过关过场之后下一题
    s.wait(3000).do({ type: 'startTopic' }).wait(1000).speak('con').wait(2000).do({ type: 'pause' }).wait(3000).do({ type: 'resume' });
    s.wait(2000).do({ type: 'skip', side: 'con' }); // 反方跳题
    s.wait(3000).do({ type: 'startTopic' }).set('con', 7000).wait(1000).speak('con'); // 反方 7 秒后倒地
    s.wait(8000).speak('pro').wait(1000).votes(10, 1300).wait(1300).speak('none').wait(500).do(vote()); // 无人发言时过线
    s.wait(2000).speak('pro'); // 正方开口：反方被回血复活
    s.wait(500).votes(19, 1500); // 续满 30 格
    s.wait(36000).do({ type: 'next' }); // 完美过关之后 → 通关
    s.wait(9000);
    return s.t;
  },
};

const ACT_B: SceneDef = {
  topics: plain,
  script: (s) => {
    s.wait(1500).do({ type: 'startMatch' }).wait(1500).do({ type: 'startTopic' }).set('pro', 34000).set('con', 5000).wait(1000).speak('pro');
    s.wait(1500).votes(6, 3000);
    s.wait(19500).speak('con'); // 正方倒地之后反方发言
    s.wait(6000).do(vote()).wait(1500).do(vote()); // 读秒里来了两票，不够
    s.wait(12000);
    return s.t;
  },
};

class Runner {
  room!: Room;
  steps: Step[] = [];
  next = 0;
  end = 0;
  act = 0;
  constructor(
    private model: Model,
    private acts: SceneDef[],
  ) {}

  start(def: SceneDef, base: number) {
    const { steps, focus } = sortedSteps(def);
    this.room = new Room(def, base);
    this.steps = steps;
    this.next = 0;
    this.end = base + (typeof focus === 'number' ? focus : 0);
    this.model.onFeed(this.room.feed(base, [], true));
  }

  /** 从一个现成的房间接着往下走（?demo=<场景>&run） */
  resume(room: Room) {
    this.room = room;
    this.steps = [];
    this.next = 0;
    this.end = Infinity;
  }

  pump(now: number) {
    const out: Emitted[] = [];
    const R = this.room;
    while (this.next < this.steps.length && R.base + this.steps[this.next].t <= now) out.push(...R.step(this.steps[this.next++]));
    // 到点喂 tick（主控台的 LocalHost 也是这样做的）
    for (let g = 0; g < 50; g++) {
      const d = nextDeadline(R.doc.state);
      if (d === null || d > now) break;
      const before = R.doc.state.now;
      const em = R.run({ type: 'tick' }, now);
      out.push(...em);
      if (R.doc.state.now === before && !em.length) break;
    }
    if (out.length) this.model.onFeed(R.feed(now, out, false));
    if (now > this.end && this.acts.length) {
      this.act = (this.act + 1) % this.acts.length;
      this.start(this.acts[this.act], now);
    }
  }
}

export function startDemo(model: Model, q: URLSearchParams): Source {
  const name = q.get('demo') || '';
  const tOff = Number(q.get('t')) || 0;
  const speed = Math.max(0.1, Number(q.get('speed')) || 1);
  const def = SCENES[name];
  if (def) {
    const { room, now } = buildScene(def, tOff);
    model.onFeed(room.feed(now, [], true));
    if (q.has('run')) {
      const wall0 = Date.now();
      const r = new Runner(model, []);
      r.resume(room);
      const clock = () => now + (Date.now() - wall0) * speed;
      return { mode: 'demo', now: clock, pump: (t) => r.pump(t), stop: () => {} };
    }
    return { mode: 'demo', now: () => now, frozen: true, stop: () => {} };
  }
  // 连续演示
  const wall0 = Date.now();
  const clock = () => wall0 + (Date.now() - wall0) * speed;
  const r = new Runner(model, [ACT_A, ACT_B]);
  r.start(ACT_A, wall0);
  return { mode: 'demo', now: clock, pump: (t) => r.pump(t), stop: () => {} };
}
