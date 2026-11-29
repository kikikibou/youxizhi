/**
 * 赛制介绍里每一节的小动画剧本。时间都是演示时间（毫秒）；为了几秒钟演完，参数改小了（每一场的 note 写着改了什么）。
 * 字幕里的数字尽量从引擎的状态里读，不手写。核对：node <脚本> 跑一遍每一场，看字幕和引擎事件对不对得上（见 sim.ts）。
 */

import { threshold, type Event, type Speaker, type State } from '../../engine/index.ts';
import type { Scene, Step, Tone } from './sim.ts';

const TOPICS = ['网购差评是消费者的权利还是负担', '高铁上应不应该设立静音车厢', '旅行的意义在于目的地还是路上', '读纸质书比读电子书更好吗'];

const START: Event[] = [{ type: 'startMatch' }, { type: 'startTopic' }];

const sp = (at: number, speaker: Speaker, say?: string, tone: Tone = 'white'): Step => ({ at, ev: { type: 'setSpeaker', speaker }, say, tone });

/** 一串评委投票：seats 按顺序，从 at 开始每隔 gap 一票。say 不给就显示「票数 x / 过线」 */
function votes(id: string, at: number, gap: number, seats: number[], say?: (s: State) => string | null): Step[] {
  return seats.map((seat, k) => ({
    at: at + k * gap,
    ev: { type: 'vote', seat, voteId: `${id}-${k}` },
    tone: 'blue' as Tone,
    say: (s: State) => (say ? say(s) : s.phase === 'PLAY' ? `评委投票：票数 ${s.voteCount} / ${threshold(s.params)}` : null),
  }));
}

/** 奖励时间里来票的字幕：引信几格 */
const fuseSay = (s: State) => (s.phase === 'BONUS' ? `来一票：引信末尾 +1 格，现在 ${s.totalCells} 格` : null);

export const SCENES: Record<string, Scene> = {
  /* ---------------- 03 时间：有人说话才走 ---------------- */
  clock: {
    id: 'clock',
    title: '只有发言方的时间在走',
    note: '演示：每方 20 秒',
    params: { initialTime: 20 },
    topics: TOPICS,
    setup: START,
    steps: [
      { at: 0, say: '本题开始：还没人发言，两边的钟都停着', tone: 'off' },
      sp(1500, 'pro', '正方发言：只有正方的时间在走'),
      sp(5000, 'con', '换反方：正方停住，反方的时间在走'),
      sp(8500, 'none', '无人发言：两边的钟都停住', 'off'),
      sp(10500, 'pro', '正方再说：从刚才停下的地方接着走'),
    ],
    end: 13200,
  },

  /* ---------------- 04 投票和过线 ---------------- */
  votes: {
    id: 'votes',
    title: '投票和过线',
    note: '演示：7 位评委，每人 3 票，过线 11 票',
    params: { initialTime: 20 },
    topics: TOPICS,
    setup: START,
    steps: [
      sp(0, 'pro', '正方发言：评委听到好内容就投票'),
      ...votes('v', 1200, 650, [1, 2, 3, 1, 4, 5, 1, 6, 7, 2, 3], (s) => {
        if (s.phase !== 'PLAY') return null;
        const j1 = s.judges[0];
        if (j1.votes === 0 && j1.cast === 3 && s.voteCount === 7) return `1 号评委的 3 票用完了：这道题闯关时不能再投（票数 ${s.voteCount} / ${threshold(s.params)}）`;
        return `评委投票：票数 ${s.voteCount} / ${threshold(s.params)}`;
      }),
    ],
    on: { crossed: (e) => `过线！第 ${e.totalCells} 票到了：票数条变成 ${e.totalCells} 格引信，进入奖励时间` },
    end: 10600,
  },

  /* ---------------- 05 奖励时间 ---------------- */
  bonus: {
    id: 'bonus',
    title: '奖励时间',
    note: '演示：每格 1 秒，回票间隔 4 秒',
    params: { initialTime: 20, cellSeconds: 1, rechargeSeconds: 4 },
    topics: TOPICS,
    // 开场已经 10 票（第 1–7 号各一票，1–3 号再各一票）
    setup: [...START, ...[1, 2, 3, 4, 5, 6, 7, 1, 2, 3].map((seat, k): Event => ({ type: 'vote', seat, voteId: `pre-${k}` }))],
    steps: [
      sp(0, 'pro', '正方在说，已经 10 票，只差 1 票'),
      { at: 1200, ev: { type: 'vote', seat: 4, voteId: 'b-1' }, tone: 'blue' },
      { at: 3000, say: '正方在说：正方的时间不动，反方的剩余时间回复（橙色）', tone: 'heal' },
      sp(7000, 'none', '无人发言：引信停住，剩余时间回复和回票也停', 'off'),
      sp(8600, 'con', '反方接着说：引信接着烧，这回是正方在回复', 'heal'),
      { at: 10000, ev: { type: 'vote', seat: 5, voteId: 'b-2' }, tone: 'blue', say: fuseSay },
    ],
    on: {
      crossed: (e) => `过线！票数条变成 ${e.totalCells} 格引信：有人在说，引信就从左往右烧`,
      recharge: (e, s, n) => (n === 1 ? `评委的票回来了：发言累计 ${s.params.rechargeSeconds} 秒回 1 票` : null),
      lastCell: () => '最后一格：只剩一格，变红告警；再来一票就能续上',
    },
    end: 16800,
    speed: 1.25,
  },

  /* ---------------- 06 完美过关 ---------------- */
  perfect: {
    id: 'perfect',
    title: '完美过关',
    note: '演示：每格 1 秒，回票间隔 2 秒，后半段快进',
    params: { initialTime: 30, cellSeconds: 1, rechargeSeconds: 2 },
    topics: TOPICS,
    setup: START,
    steps: [
      sp(0, 'pro', '正方在说，评委一票接一票'),
      ...votes('p1', 300, 90, [1, 2, 3, 4, 5, 6, 7, 1, 2, 3, 4]),
      ...votes('p2', 1700, 90, [5, 6, 7, 1, 2, 3, 4, 5, 6, 7], fuseSay),
      ...votes('p3', 3400, 90, [1, 2, 3, 4, 5, 6, 7], fuseSay),
      ...votes('p4', 5400, 90, [1, 2], (s) => (s.totalCells >= s.params.maxCells ? `引信满 ${s.params.maxCells} 格了：不再收票` : fuseSay(s))),
      { at: 6300, ev: { type: 'vote', seat: 3, voteId: 'p5' }, reject: true, tone: 'amber', say: (_s, r) => `再投一票：被拒绝（${r?.message ?? ''}），票不扣` },
      { at: 7400, speed: 4, say: '快进 ×4：等它一格一格烧完', tone: 'amber' },
    ],
    on: {
      crossed: (e) => `过线：${e.totalCells} 格引信。奖励时间里接着投，一票一格`,
      recharge: (e, s, n) => (n === 1 ? `评委的票回来了（发言累计 ${s.params.rechargeSeconds} 秒回 1 票），接着投` : null),
    },
    end: 33200,
  },

  /* ---------------- 07 倒地和复活 ---------------- */
  down: {
    id: 'down',
    title: '倒地和复活',
    note: '演示：每方 8 秒',
    params: { initialTime: 8 },
    topics: TOPICS,
    setup: START,
    steps: [
      sp(0, 'con', '反方发言：反方的时间在走'),
      { at: 3100, say: '最后 5 秒：发言方的数字变红倒数', tone: 'red' },
      { at: 9600, ev: { type: 'setSpeaker', speaker: 'con' }, reject: true, tone: 'red', say: (_s, r) => `想让反方再说：被拒绝（${r?.message ?? ''}）` },
      sp(11200, 'pro', '正方接着一个人说，评委继续投票'),
      ...votes('d', 11800, 110, [1, 2, 3, 4, 5, 6, 7, 1, 2, 3, 4], () => null),
    ],
    on: {
      crossed: null,
      revive: () => '过线进入奖励时间：正方在说，反方的剩余时间从 00:00 涨回来——复活',
    },
    end: 16000,
    speed: 1.15,
  },

  /* ---------------- 07 读秒和失败 ---------------- */
  grace: {
    id: 'grace',
    title: '读秒和失败',
    note: '演示：每方 4 秒，读秒 5 秒',
    params: { initialTime: 4 },
    topics: TOPICS,
    setup: START,
    steps: [
      sp(0, 'pro', '正方发言'),
      ...votes('g1', 900, 900, [1, 2, 3]),
      sp(5000, 'con', '正方倒地了，反方一个人说'),
      ...votes('g2', 6000, 1000, [4, 5]),
      ...votes('g3', 10200, 1100, [6, 7], (s) => `读秒里评委还能投：票数 ${s.voteCount} / ${threshold(s.params)}，过线就能救回来`),
    ],
    on: {
      grace: (e) => `双方都倒地：开始 ${e.seconds} 秒读秒`,
    },
    end: 16000,
    speed: 1.25,
  },

  /* ---------------- 08 跳题 ---------------- */
  skip: {
    id: 'skip',
    title: '跳题',
    note: '演示：每方 20 秒',
    params: { initialTime: 20 },
    topics: TOPICS,
    setup: START,
    showSkip: true,
    steps: [
      sp(0, 'pro', '正方发言'),
      ...votes('s', 700, 700, [1, 2, 3, 4]),
      sp(3600, 'con', '换反方发言'),
      { at: 4800, ev: { type: 'skip', side: 'con' } },
      { at: 7000, ev: { type: 'startTopic' }, say: '开始新的一题：已经用掉的时间不退，评委的票回满', tone: 'white' },
      sp(8200, 'pro', '正方发言：重新从 0 票开始'),
    ],
    end: 10500,
  },
};
