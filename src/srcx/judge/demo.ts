/**
 * 演示模式：本页跑真正的规则引擎（createRoom / apply），假装成房间服务器给评委端发 judge 消息。
 * 房间服务器还没上线时，用它把界面的每个状态走一遍、截图。
 *
 * - judge.html?demo            自动演一遍：入场 → 抽题 → 闯关（本座位投 3 票）→ 过线 → 奖励时间（回票、续格、最后一格）→ 过关，循环。
 *                              演示里的投票按键是真的，按了就往本页的引擎里投一票。&speed=2 快放。
 * - judge.html?demo=<画面>     停在某个画面，截图用。画面名见 SCENES。
 * - &seat=<n>                  演示用几号座位（默认 3）。
 * - ?demo=ev-…                 随机事件（方案第 12.2 节）：警报、揭晓、立场互换、白金时刻（冷却圈）、双倍票、发言锁定、限时挑战。
 */

import { apply, createRoom, DEFAULT_EVENTS, EVENT_CARDS, type Emitted, type Event, type EventCard, type Speaker, type State } from '../engine/index.ts';
import { publicState, type JudgeView } from '../shared/protocol.ts';
import type { DispatchResult } from '../transport/host.ts';
import type { ByeCode, Handlers, Source } from './source.ts';
import type { Link } from './view.ts';

/** 演示用的评委名字和辩题（示例数据，运行时文字，走系统字体） */
const NAMES = ['周屿', '陈默', '苏青', '高远', '沈溪', '方舟', '何夕', '林岚', '宋叶'];
const TOPICS: [string, string, string][] = [
  ['AI 时代，学一门外语还有没有必要', '有必要', '没必要'],
  ['大城市的年轻人该不该回老家发展', '该回', '不该回'],
  ['把爱好变成工作，是幸运还是不幸', '幸运', '不幸'],
  ['应不应该给小学生布置家庭作业', '应该', '不应该'],
  ['旅行的意义在路上还是在目的地', '在路上', '在目的地'],
  ['社交媒体让人更孤独了吗', '更孤独', '没有'],
  ['熟人社会好过陌生人社会吗', '好过', '不如'],
  ['城市应该为汽车让路还是为行人让路', '为汽车', '为行人'],
  ['读经典比读新书更有用吗', '更有用', '不一定'],
];

/** 'tap' = 本座位的评委按了一下投票键（自动演示时走真的界面流程，定格画面里直接投进引擎） */
type Step = [number, Event | 'tap'];

const sp = (speaker: Speaker): Event => ({ type: 'setSpeaker', speaker });

/** 一道题的完整剧本（秒）。o(i) 是除本座位外的第 i 位评委（1–6）。 */
function mainScript(o: (i: number) => Event): Step[] {
  return [
    [3, { type: 'startMatch' }],
    [6, { type: 'startTopic' }],
    [7, sp('pro')],
    [9, o(1)],
    [10.5, o(5)],
    [12, 'tap'],
    [13, o(2)],
    [14.5, 'tap'],
    [15, o(6)],
    [15.5, sp('con')],
    [16, o(3)],
    [17.5, 'tap'],
    [18.5, o(4)],
    [19.2, o(1)],
    [20, o(5)], // 第 11 票：过线，进入奖励时间（引信 11 格 = 44 秒），反方发言中
    [24, sp('pro')],
    [27, o(2)],
    [31, sp('none')], // 主席换人：引信和回票都停
    [33, sp('con')], // 42 秒时本座位回 1 票
    [44, 'tap'],
    [48, o(6)], // 74 秒时只剩最后一格
    [75, o(3)], // 续一格，告警解除；78 秒再次最后一格，82 秒烧完过关
    [88, { type: 'next' }],
  ];
}
const LOOP = 92;

interface Scene {
  /** 定格在第几秒 */
  at: number;
  /** 改剧本：只用到第几秒为止的步骤，再加几步 */
  cut?: number;
  extra?: (o: (i: number) => Event, vid: () => string) => Step[];
  params?: Record<string, number>;
  link?: Link;
  /** 不发状态（停在「连接中」） */
  noView?: boolean;
  bye?: ByeCode;
  /** 进入画面后自动按一下投票键，服务器的回话是这个（undefined = 照常投进引擎；'never' = 一直不回） */
  tap?: DispatchResult | 'never' | 'real';
  /** 开随机事件（所有卡都能抽；剧本里用 trig 出卡） */
  ev?: boolean;
}

/* 随机事件的画面：正方 7 秒开始发言，8.5 秒主持人出卡，警报 2 秒 + 揭晓 6 秒，16.5 秒起生效 */
const trig = (card: EventCard): Event => ({ type: 'triggerEvent', card });
const evAt = (card: EventCard, at: number): Scene => ({ at, cut: 8, ev: true, extra: () => [[8.5, trig(card)]] });
/** 白金时刻：本座位先把 3 票投完（闯关阶段不回票），出卡以后照样能投，两票之间隔 3 秒 */
const platAt = (at: number): Scene => ({ at, cut: 17.5, ev: true, extra: () => [[18, trig('platinum')], [27, 'tap']] });
const EV_SCENES: Record<string, Scene> = {
  'ev-alarm': { at: 9.5, cut: 8, ev: true, extra: () => [[8.5, trig('swap')]] },
  'ev-card': evAt('swap', 12),
  'ev-swap': evAt('swap', 19),
  'ev-lock': evAt('lock', 20),
  'ev-double': evAt('double', 21),
  'ev-challenge': evAt('challenge', 22),
  'ev-platinum': platAt(28.2),
  'ev-platinum-ready': platAt(31),
};

const SCENES: Record<string, Scene> = {
  lobby: { at: 1.5 },
  draw: { at: 4.5 },
  play: { at: 11 },
  voted: { at: 15.2 },
  used: { at: 18 },
  bonus: { at: 29 },
  stalled: { at: 32 },
  charging: { at: 66 },
  last: { at: 74.6 },
  cleared: { at: 84 },
  next: { at: 90 },
  full: { at: 23, cut: 20, extra: (_o, vid) => Array.from({ length: 19 }, (): Step => [21, { type: 'manualVote', voteId: vid() }]) },
  paused: { at: 30, cut: 29, extra: () => [[29.2, { type: 'pause' }]] },
  grace: {
    at: 15.2,
    cut: 13,
    extra: () => [
      [13.5, { type: 'setRemaining', side: 'pro', ms: 0 }],
      [13.5, { type: 'setRemaining', side: 'con', ms: 0 }],
    ],
  },
  lost: {
    at: 20,
    cut: 13,
    extra: () => [
      [13.5, { type: 'setRemaining', side: 'pro', ms: 0 }],
      [13.5, { type: 'setRemaining', side: 'con', ms: 0 }],
    ],
  },
  won: {
    at: 12,
    cut: 0,
    extra: () => {
      const s: Step[] = [[1, { type: 'startMatch' }]];
      for (let k = 0; k < 8; k++) s.push([2 + k, { type: 'startTopic' }], [2.3 + k, { type: 'forceClear' }], [2.6 + k, { type: 'next' }]);
      return s;
    },
  },
  sending: { at: 11, tap: 'never' },
  sent: { at: 11, tap: 'real' },
  unknown: { at: 11, tap: { ok: false, reason: 'timeout', message: '服务器没有回应，请看一下结果再决定要不要重试' } },
  rejected: { at: 11, tap: { ok: false, reason: 'phase', message: '现在不能投票' } },
  connecting: { at: 0, noView: true, link: 'connecting' },
  reconnecting: { at: 29, link: 'reconnecting' },
  'bye-seat': { at: 0, bye: 'seat-taken' },
  'bye-reset': { at: 0, bye: 'seat-reset' },
  'bye-key': { at: 0, bye: 'bad-key' },
  'bye-room': { at: 0, bye: 'no-room' },
  'bye-link': { at: 0, bye: 'bad-request' },
  ...EV_SCENES,
};

const BYE_TEXT: Record<ByeCode, string> = {
  'seat-taken': '这个座位已经绑定了另一台设备',
  'seat-reset': '主控重置了这个座位',
  'bad-key': '座位 token 不对',
  'no-room': '房间不存在',
  'bad-request': '缺少座位参数',
};

export const DEMO_SCENES = Object.keys(SCENES);

/** tap.current 是界面的「按一下投票键」（按不了时返回 false），演示剧本里本座位的票通过它走真的界面流程。 */
export function demoSource(q: URLSearchParams, h: Handlers, tap: { current: (() => boolean) | null }): Source {
  const seat = Math.min(9, Math.max(1, Number(q.get('seat')) || 3));
  const sceneName = q.get('demo') || '';
  const scene = SCENES[sceneName] ?? null;
  const speed = Math.min(10, Math.max(0.25, Number(q.get('speed')) || 1));
  const others = [1, 2, 3, 4, 5, 6, 7].filter((s) => s !== seat).slice(0, 6);
  let seq = 0;
  const vid = () => `demo-${++seq}`;
  const o = (i: number): Event => ({ type: 'vote', seat: others[i - 1], voteId: vid() });

  let base = Date.now();
  let state: State = fresh(base, scene?.params, !!scene?.ev);
  let timers: ReturnType<typeof setTimeout>[] = [];
  let closed = false;
  const later = (ms: number, fn: () => void) => timers.push(setTimeout(() => !closed && fn(), ms));

  function fresh(at: number, params?: Record<string, number>, ev = false): State {
    const events = ev ? { events: { ...DEFAULT_EVENTS, on: true, cards: [...EVENT_CARDS] } } : {};
    const r = createRoom({ now: at, seed: 7, topics: TOPICS.map((t) => t[0]), params: { ...params, ...events, judgeCount: Math.max(7, seat) } });
    if (!r.ok) throw new Error(r.message);
    return r.state;
  }

  function push(events: Emitted[]) {
    const id = state.topic ? Number(state.topic.id.slice(1)) - 1 : -1;
    const t = TOPICS[id];
    const view: JudgeView = { seat, name: NAMES[seat - 1] ?? '', state: publicState(state), stance: t ? [t[1], t[2]] : null };
    h.onView(view, events);
  }

  function run(step: Step, at: number): Emitted[] {
    const ev: Event = step[1] === 'tap' ? { type: 'vote', seat, voteId: vid() } : step[1];
    const r = apply(state, ev, at);
    state = r.state;
    return r.emitted;
  }

  /* ---------------- 定格画面 ---------------- */
  if (scene) {
    const now = base + scene.at * 1000;
    let steps = mainScript(o);
    if (scene.cut !== undefined) steps = steps.filter((s) => s[0] <= scene.cut!);
    if (scene.extra) steps = steps.concat(scene.extra(o, vid)).sort((a, b) => a[0] - b[0]);
    for (const s of steps) if (s[0] <= scene.at) run(s, base + s[0] * 1000);

    later(0, () => {
      if (scene.bye) {
        h.onLink('closed');
        h.onBye(scene.bye, BYE_TEXT[scene.bye]);
        return;
      }
      h.onLink(scene.link ?? 'open');
      if (!scene.noView) push([]);
    });

    const reply = scene.tap;
    const vote = (voteId: string): Promise<DispatchResult> => {
      if (reply === 'never') return new Promise(() => {});
      if (reply && reply !== 'real') return new Promise((res) => later(60, () => res(reply)));
      return new Promise((res) =>
        later(150, () => {
          const r = apply(state, { type: 'vote', seat, voteId }, now);
          state = r.state;
          push(r.emitted);
          res({ ok: r.ok, reason: r.reason, message: r.message });
        }),
      );
    };
    if (reply) later(150, () => tap.current?.());
    return {
      now: () => now,
      vote,
      close: () => {
        closed = true;
        timers.forEach(clearTimeout);
      },
      demo: { label: '演示' },
    };
  }

  /* ---------------- 自动演示 ---------------- */
  let t0 = Date.now();
  const vsec = () => ((Date.now() - t0) / 1000) * speed;
  const now = () => base + vsec() * 1000;
  let steps = mainScript(o);
  let cursor = 0;

  h.onLink('connecting');
  later(600, () => {
    h.onLink('open');
    push([]);
  });

  const loop = setInterval(() => {
    if (closed) return;
    let v = vsec();
    if (v >= LOOP) {
      // 再来一遍：新开一个房间，时间接着往前走
      base += LOOP * 1000;
      t0 += (LOOP * 1000) / speed;
      v = vsec();
      state = fresh(base);
      steps = mainScript(o);
      cursor = 0;
      push([]);
    }
    const out: Emitted[] = [];
    while (cursor < steps.length && steps[cursor][0] <= v) {
      const step = steps[cursor++];
      if (step[1] === 'tap') {
        // 本座位的票走真的界面：按键按下、发送、回话。按键不能按（比如已经被手动投完了）就跳过
        later(0, () => tap.current?.());
        continue;
      }
      out.push(...run(step, base + step[0] * 1000));
    }
    if (out.length) push(out);
  }, 50);

  return {
    now,
    vote: (voteId) =>
      new Promise((res) =>
        later(220 / Math.max(1, speed / 2), () => {
          const r = apply(state, { type: 'vote', seat, voteId }, now());
          state = r.state;
          push(r.emitted);
          res({ ok: r.ok, reason: r.reason, message: r.message });
        }),
      ),
    close: () => {
      closed = true;
      clearInterval(loop);
      timers.forEach(clearTimeout);
    },
    demo: { label: speed === 1 ? '演示' : `演示 ×${speed}` },
  };
}
