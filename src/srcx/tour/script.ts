/**
 * 全流程导览的剧本：一步一个动作，加上「发生了什么」「看哪里」。
 * 动作都是人会做的事：替主控按键（发给嵌着的主控台，和真按一样走热键），替评委点手机上的「投票」。
 * 只有「改时间」直接改（真人是按 T 打开对话框输入），省得在小画面里填表。
 */

import { inGrace, isDown, type Params, type State } from '../engine/index.ts';
import type { Host } from '../transport/host.ts';

export type View = 'screen' | 'control' | 'j1' | 'j2';

/** 导览给剧本用的手 */
export interface Drive {
  /** 替主控按键：code 是物理键（'Enter'、'KeyA'、'Digit3'、'Space'），times 是连按几下 */
  key(code: string, opts?: { shift?: boolean; times?: number; gap?: number }): Promise<void>;
  /** 连着按几个数字键（代投），gap 毫秒一个 */
  digits(seats: number[], gap?: number): Promise<void>;
  /** 替 1 号或 2 号评委点手机上的「投票」 */
  tap(judge: 1 | 2): Promise<boolean>;
  /** 主控台的房间（读状态、改时间用） */
  host(): Host;
  /** 再开一个新房间（加场用），大屏、主控台、手机都换过去 */
  newRoom(): Promise<void>;
  /** 等房间状态满足 pred（最多 ms 毫秒） */
  wait(pred: (s: State) => boolean, ms?: number): Promise<boolean>;
  /** 主控台上开着对话框（比如开赛前的确认） */
  hasDialog(): boolean;
}

/**
 * 主控开赛：按 Enter，评委没坐满时主控台会问一句，再按 Enter 确认。
 * 刚换完房间时第一下可能落空（主控台还在渲染），没等到对话框或抽题就再按一次。
 */
async function startMatch(d: Drive) {
  for (let i = 0; i < 3; i++) {
    await d.key('Enter');
    const ok = await waitUntil(() => d.hasDialog() || d.host().peek().phase !== 'LOBBY', 2500);
    if (ok) break;
  }
  if (d.hasDialog()) await d.key('Enter');
  await d.wait((s) => s.phase === 'DRAW', 5000);
}
async function waitUntil(ok: () => boolean, ms: number) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      if (ok()) return true;
    } catch {
      /* 还没好 */
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  return false;
}
/** 按 Enter 开始本题；没进闯关就再按一次 */
async function startTopic(d: Drive) {
  for (let i = 0; i < 3; i++) {
    await d.key('Enter');
    if (await d.wait((s) => s.phase === 'PLAY', 2500)) return;
  }
}

export interface Step {
  /** 分段标题（这一步开始一段新的） */
  part?: string;
  title: string;
  /** 谁在动 */
  who: '导览' | '主控' | '评委 1' | '评委 2' | '大屏';
  /** 按的键（显示成键帽） */
  keys?: string[];
  /** 这一步放大哪个画面 */
  look: View;
  say: string;
  watch?: string;
  run?: (d: Drive) => Promise<void>;
  /** 等到房间状态满足这个再往下（最多等 wait 毫秒） */
  until?: (s: State) => boolean;
  wait?: number;
  /** 自动播放时，这一步停留多久（毫秒，从动作做完、until 满足算起） */
  hold: number;
}

/** 导览用的房间：为了快一点，时间相关的参数改小了；规则本身不变 */
export const ROOM: { params: Partial<Params>; topicsText: string } = {
  params: { initialTime: 90, targetLevels: 2, cellSeconds: 2, rechargeSeconds: 10 },
  topicsText: [
    'AI 时代，学一门外语还有没有必要｜有必要｜没必要',
    '大城市的年轻人该不该回老家发展｜该回｜不该回',
    '网购差评是消费者的权利还是负担｜权利｜负担',
    '高铁上应不应该设立静音车厢｜应该设｜不必设',
    '旅行的意义在于目的地还是路上｜目的地｜路上',
    '读纸质书比读电子书更好吗｜纸质书｜电子书',
  ].join('\n'),
};

export const TITLE = '全流程导览 · 演示杯';

const phase = (p: State['phase']) => (s: State) => s.phase === p;
const setTime = (d: Drive, side: 'pro' | 'con', ms: number) => d.host().dispatch({ type: 'setRemaining', side, ms });

export const STEPS: Step[] = [
  {
    part: '准备',
    title: '建房、入座',
    who: '导览',
    look: 'screen',
    say: '本页刚建了一个真的联网房间，和正式比赛一样连房间服务器，主控台拿着操作权。两台评委手机已经扫码入座；另外 5 位评委没有手机，票由主控代投。为了快一点，参数改成：每方 1:30、2 关、引信每格 2 秒、回票 10 秒。',
    watch: '大屏是入场画面，大字是比赛名。',
    hold: 6500,
  },
  {
    part: '第 1 关',
    title: '开始比赛',
    who: '主控',
    keys: ['Enter'],
    look: 'control',
    say: '主控按 Enter 开始比赛。7 位评委只入座了 2 位，主控台先问一句：评委没坐满也可以开始，没手机的评委由主控代投。',
    run: (d) => d.key('Enter'),
    hold: 3500,
  },
  {
    title: '确认，抽题',
    who: '主控',
    keys: ['Enter'],
    look: 'screen',
    say: '再按一次 Enter 确认：比赛开始，抽出第一道题。',
    watch: '辩题屏像滚轮一样滚一下，停在抽到的题上；评委手机上也能看到题目和双方立场。',
    run: (d) => d.key('Enter'),
    until: phase('DRAW'),
    hold: 4500,
  },
  {
    title: '开始本题',
    who: '主控',
    keys: ['Enter'],
    look: 'screen',
    say: '再按 Enter：本题开始，进入闯关。',
    run: (d) => d.key('Enter'),
    until: phase('PLAY'),
    hold: 2000,
  },
  {
    title: '正方发言',
    who: '主控',
    keys: [','],
    look: 'screen',
    say: '按逗号（,）指定正方发言：正方的时间开始走。（句号 . 是反方，和常用的计时器一样。）',
    watch: '正方的计时屏亮一圈白框，反方压暗：十几米外也分得清谁在说。',
    run: (d) => d.key('Comma'),
    hold: 4000,
  },
  {
    title: '评委在手机上投票',
    who: '评委 1',
    look: 'j1',
    say: '1 号评委按下手机上的「投票」。每人 3 票，手机上的一盏票灯熄掉。',
    watch: '大屏上（下面的缩略图）：光从 1 号评委的票位沿光导跑到票数条，亮一格，响一声来票。',
    run: async (d) => void (await d.tap(1)),
    hold: 3500,
  },
  {
    title: '再来一票',
    who: '评委 2',
    look: 'j2',
    say: '2 号评委也投了一票。',
    run: async (d) => void (await d.tap(2)),
    hold: 2500,
  },
  {
    title: '主控代投',
    who: '主控',
    keys: ['3', '4', '5', '6', '7'],
    look: 'screen',
    say: '没有手机的评委，由主控按数字键代投：按几就是几号评委。',
    watch: '听来票声：一票比一票高，越接近过线越亮。',
    run: (d) => d.digits([3, 4, 5, 6, 7], 750),
    hold: 1800,
  },
  {
    title: '换反方发言',
    who: '主控',
    keys: ['Space'],
    look: 'screen',
    say: '按空格换人：正方的时间停下，反方开始走。再按一下空格又换回正方。',
    run: (d) => d.key('Space'),
    hold: 2800,
  },
  {
    title: '只差一票',
    who: '主控',
    keys: ['3', '4', '5'],
    look: 'screen',
    say: '再代投三票：10 票，离过线（11 票）只差一票。',
    watch: '最后这一票的来票声悬着没落地，等过线把它接住。',
    run: (d) => d.digits([3, 4, 5], 750),
    hold: 2500,
  },
  {
    title: '过线',
    who: '评委 2',
    look: 'screen',
    say: '2 号评委在手机上投出第 11 票：过线！票数条变成引信，进入奖励时间。',
    watch: '正在发言的反方，时间停住；不在发言的正方，时间开始往上涨、数字变成橙色，这叫剩余时间回复。引信从左往右一格一格烧，这里每格 2 秒。',
    run: async (d) => void (await d.tap(2)),
    until: phase('BONUS'),
    hold: 6000,
  },
  {
    title: '奖励时间',
    who: '大屏',
    look: 'screen',
    say: '奖励时间里，有人发言引信才烧；剩余时间回复的总是不在发言的那一方。',
    watch: '评委用掉的票在慢慢回充：票位渐渐变亮，回满一票「叮」一声亮起。下面两台手机的票灯也一样。',
    hold: 6500,
  },
  {
    title: '续引信',
    who: '评委 1',
    look: 'screen',
    say: '1 号评委在奖励时间里又投一票：引信加一格（+2 秒）。',
    run: async (d) => void (await d.tap(1)),
    hold: 3000,
  },
  {
    title: '无人发言',
    who: '主控',
    keys: ['N'],
    look: 'screen',
    say: '按 N：没人发言。引信不烧，剩余时间回复和回票也都停下。',
    run: (d) => d.key('KeyN'),
    hold: 3800,
  },
  {
    title: '接着烧',
    who: '主控',
    keys: ['Space'],
    look: 'screen',
    say: '按空格：没人在说时，空格让上一位（反方）的对方开始，也就是正方。引信接着烧，这回剩余时间回复的是反方。',
    run: (d) => d.key('Space'),
    until: (s) => s.lastCellOn || s.phase !== 'BONUS',
    wait: 70_000,
    hold: 0,
  },
  {
    title: '最后一格',
    who: '大屏',
    look: 'screen',
    say: '引信只剩最后一格：最后一格的灯闪，响两下提醒。这时再来一票就能续上。',
    until: (s) => s.phase !== 'BONUS',
    wait: 20_000,
    hold: 0,
  },
  {
    title: '过关',
    who: '大屏',
    look: 'screen',
    say: '引信烧完：过关。全部灯亮一遍（灯测试），辩题屏写「第 1 关 · 过关」。',
    watch: '一条横幅「第 1 关 · 过关」横贯操作台，光环散开。要是引信续到满 30 格再烧完，就是「完美过关」，动画更隆重（看完以后有链接）。',
    hold: 5500,
  },
  {
    part: '第 2 关',
    title: '下一题',
    who: '主控',
    keys: ['Enter'],
    look: 'screen',
    say: '主控按 Enter：抽第二道题。评委的票都回满。',
    run: (d) => d.key('Enter'),
    until: phase('DRAW'),
    hold: 3500,
  },
  {
    title: '开始本题',
    who: '主控',
    keys: ['Enter'],
    look: 'screen',
    say: '按 Enter 开始本题。',
    run: (d) => d.key('Enter'),
    until: phase('PLAY'),
    hold: 1500,
  },
  {
    title: '跳题',
    who: '主控',
    keys: ['Shift', ',', '×2'],
    look: 'control',
    say: '正方不想辩这道题：主控按 Shift+逗号 两下（反方是 Shift+句号）。第一下只是提示「再按一次确认」，第二下才跳。',
    watch: '跳题以后票作废、换一道题，正方的跳题权用掉（大屏上正方的「已用」灯亮）。',
    run: (d) => d.key('Comma', { shift: true, times: 2, gap: 1200 }),
    until: phase('DRAW'),
    hold: 3500,
  },
  {
    title: '开始新的一题',
    who: '主控',
    keys: ['Enter'],
    look: 'screen',
    say: '按 Enter 开始换上来的这道题。',
    run: (d) => d.key('Enter'),
    until: phase('PLAY'),
    hold: 1500,
  },
  {
    title: '倒地',
    who: '主控',
    keys: ['.'],
    look: 'screen',
    say: '为了快一点，导览把反方的时间改成 3 秒（主控平时按 T 改时间），再按句号让反方发言。3 秒后反方走到 00:00：倒地，发言方变成无人。',
    watch: '最后 5 秒倒数：数字变红，每过一秒跳一下，告警灯跟着闪、响一声。走到 00:00 就是倒地：「倒地」灯亮，计时屏压暗。',
    run: async (d) => {
      await setTime(d, 'con', 3000);
      await d.key('Period');
    },
    until: (s) => isDown(s, 'con'),
    hold: 3000,
  },
  {
    title: '倒地的一方不能发言',
    who: '主控',
    keys: ['.'],
    look: 'control',
    say: '再按句号：被拒绝。主控台上有一行提示，说明为什么。',
    run: (d) => d.key('Period'),
    hold: 3500,
  },
  {
    title: '正方发言，过线',
    who: '主控',
    keys: [',', '1…7', '1…4'],
    look: 'screen',
    say: '按逗号让正方发言，主控连着代投 11 票，过线。',
    run: async (d) => {
      await d.key('Comma');
      await d.digits([1, 2, 3, 4, 5, 6, 7, 1, 2, 3, 4], 380);
    },
    until: phase('BONUS'),
    hold: 600,
  },
  {
    title: '复活',
    who: '大屏',
    look: 'screen',
    say: '奖励时间里正方在说，倒地的反方剩余时间回复：从 00:00 涨起来，这就是复活。',
    watch: '反方的「复活」灯亮起，反方又可以发言了。',
    until: (s) => !isDown(s, 'con'),
    hold: 4500,
  },
  {
    title: '强制过关',
    who: '主控',
    keys: ['G', '×2'],
    look: 'screen',
    say: '主控也可以按 G 两下强制过关，不用等引信烧完。',
    run: (d) => d.key('KeyG', { times: 2, gap: 1000 }),
    until: phase('CLEARED'),
    hold: 4500,
  },
  {
    title: '通关',
    who: '主控',
    keys: ['Enter'],
    look: 'screen',
    say: '两关都过了，按 Enter：挑战成功。',
    run: (d) => d.key('Enter'),
    until: phase('WON'),
    hold: 7000,
  },
  {
    part: '加场：读秒和失败',
    title: '再开一个房间',
    who: '导览',
    look: 'screen',
    say: '再开一个新房间，看双方都没时间了会怎样。主控开赛（确认一次）、开始本题。',
    run: async (d) => {
      await d.newRoom();
      await startMatch(d);
      await new Promise((r) => setTimeout(r, 1800));
      await startTopic(d);
    },
    until: phase('PLAY'),
    hold: 1500,
  },
  {
    title: '正方倒地',
    who: '主控',
    keys: [','],
    look: 'screen',
    say: '正方的时间改成 2 秒，按逗号：2 秒后正方倒地。',
    run: async (d) => {
      await setTime(d, 'pro', 2000);
      await d.key('Comma');
    },
    until: (s) => isDown(s, 'pro'),
    hold: 1500,
  },
  {
    title: '双方倒地，读秒',
    who: '主控',
    keys: ['.'],
    look: 'screen',
    say: '反方也改成 2 秒，按句号：反方也倒地。双方都没时间了，开始 5 秒读秒；这 5 秒里过线还能救回来。',
    watch: '大屏上读秒一秒一秒走，每秒响一下。',
    run: async (d) => {
      await setTime(d, 'con', 2000);
      await d.key('Period');
    },
    until: inGrace,
    hold: 0,
  },
  {
    title: '失败',
    who: '大屏',
    look: 'screen',
    say: '读秒走完还没过线：挑战失败。',
    until: phase('LOST'),
    wait: 15_000,
    hold: 6000,
  },
];
