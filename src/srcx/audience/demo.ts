/**
 * 观众页的演示状态（?demo=…）：截图、导览、规则页用，不连服务器。数字按默认参数（3 张、20% / 40% / 60%、最少 5 人）。
 * 观众选题（方案第 12.1 节）的演示：likes（题库点赞）、pick / picked / pickdone / picktie（三选一）、submit / submitted（投稿）；
 * 带 &only=1 时只开观众选题、不开观众判决（看只开选题时的样子）。
 */

import { audienceNeeds, DEFAULT_PARAMS } from '../engine/index.ts';
import type { AudienceFeat, AudienceMe, AudienceView, PickView, PoolItem, Submission } from '../shared/protocol.ts';

const P = { ...DEFAULT_PARAMS, judgingMode: 'judges_plus_audience' as const };

export const DEMO_POOL: PoolItem[] = [
  { id: 't2', text: '大学生该不该为了实习放弃暑假', pro: '该', con: '不该' },
  { id: 't3', text: '熟人社会比陌生人社会更好吗', pro: '更好', con: '不见得' },
  { id: 't4', text: 'AI 写的作业算不算抄袭', pro: '算', con: '不算' },
  { id: 't5', text: '恋爱中应不应该查看对方手机' },
  { id: 't6', text: '短视频让人更聪明还是更浮躁', pro: '更聪明', con: '更浮躁' },
  { id: 't7', text: '考研是不是在逃避就业' },
  { id: 't8', text: '外卖骑手超时，平台该不该负全责', pro: '该', con: '不该' },
  { id: 't9', text: '旅行的意义在目的地还是在路上', pro: '目的地', con: '路上' },
  { id: 'u1', text: '食堂该不该取消辣菜窗口', pro: '该', con: '不该', aud: true },
  { id: 't10', text: '好朋友之间该不该借钱' },
  { id: 't11', text: '城市年轻人该不该回老家发展', pro: '该', con: '不该' },
  { id: 't12', text: '宿舍该不该统一熄灯' },
];

export const DEMO_LIKES: Record<string, number> = { t4: 21, t6: 14, t2: 9, u1: 7, t9: 5, t5: 3, t11: 2, t10: 1 };

function base(over: Partial<AudienceView> = {}, live: Partial<AudienceView['live']> = {}, feat: Partial<AudienceFeat> = {}): AudienceView {
  const ready = live.ready ?? 24;
  const f: AudienceFeat = { judge: true, likes: false, pick: false, submit: false, ...feat };
  return {
    live: {
      win: 'topic',
      seq: 3,
      ready,
      voters: 7,
      awarded: 1,
      counted: 1,
      on: true,
      needs: audienceNeeds(P, ready),
      online: 31,
      feat: f,
      pick: null,
      pending: 0,
      ...live,
    },
    phase: 'PLAY',
    paused: false,
    topic: '网购差评是消费者的权利还是负担',
    topicAud: false,
    level: 3,
    targetLevels: P.targetLevels,
    votes: P.audienceVotes,
    ratios: P.audienceRatios,
    minReady: P.audienceMinReady,
    scope: 'both',
    full: false,
    title: '新生杯 · 决赛',
    feat: f,
    likesPer: P.likesPerPerson,
    submitsPer: P.submitsPerPerson,
    poolRev: 1,
    pick: null,
    ...over,
  };
}

function pickView(over: Partial<PickView> = {}): PickView {
  const cands = [DEMO_POOL[2], DEMO_POOL[5], DEMO_POOL[8]];
  return { round: 4, cands, counts: [11, 6, 9], voters: 26, secs: 20, left: 12_400, paused: false, closed: false, winner: null, how: null, ...over };
}

const SUBS: Submission[] = [
  { sid: 3, text: '食堂该不该取消辣菜窗口', pro: '该', con: '不该', status: 'approved', t: 0, topic: 'u1' },
  { sid: 9, text: '班级群该不该禁止发表情包', pro: '', con: '', status: 'pending', t: 0 },
];

export type Demo =
  | { view: AudienceView; me: AudienceMe; pool?: PoolItem[]; likes?: Record<string, number>; bye?: undefined }
  | { bye: { title: string; body: string } };

export function demoView(k: string, only = false): Demo {
  const me = (ready: boolean, voted: boolean, more: Partial<AudienceMe> = {}): AudienceMe => ({ seq: 3, ready, voted, ...more });
  const win = (ready: number): Partial<AudienceView['live']> => ({ win: 'ready', ready, voters: 0, awarded: 0, counted: 0, on: null, needs: audienceNeeds(P, ready) });
  // 观众选题的演示：三项都开（only = 不开观众判决）
  const tp: Partial<AudienceFeat> = { judge: !only, likes: true, pick: true, submit: true };
  const drawView = (pk: PickView | null, over: Partial<AudienceView> = {}) =>
    base({ phase: 'DRAW', topic: null, pick: pk, ...over }, { ...win(14), pick: pk ? { round: pk.round, counts: {}, voters: pk.voters } : null }, tp);
  switch (k) {
    case 'arm':
      return { view: base({ phase: 'DRAW' }, win(17)), me: me(false, false) };
    case 'armed':
      return { view: base({ phase: 'DRAW' }, win(18)), me: me(true, false) };
    case 'lobby':
      return { view: base({ phase: 'LOBBY', topic: null, level: 1 }, win(6)), me: me(false, false) };
    case 'voted':
      return { view: base({}, { voters: 10, awarded: 2, counted: 2 }), me: me(true, true) };
    case 'late':
      return { view: base(), me: me(false, false) };
    case 'off':
      return { view: base({}, { ready: 3, voters: 0, awarded: 0, counted: 0, on: false }), me: me(true, false) };
    case 'full':
      return { view: base({ phase: 'BONUS', full: true }, { voters: 12, awarded: 2, counted: 2 }), me: me(true, false) };
    case 'wait':
      return { view: base({ scope: 'fuse' }, { voters: 0, awarded: 0, counted: 0 }), me: me(true, false) };
    case 'closed':
      return { view: base({ scope: 'cross', phase: 'BONUS' }, { voters: 11, awarded: 2, counted: 2 }), me: me(true, false) };
    case 'done':
      return { view: base({ phase: 'BONUS' }, { voters: 16, awarded: 3, counted: 3 }), me: me(true, false) };
    case 'bonus':
      return { view: base({ phase: 'BONUS' }, { voters: 11, awarded: 2, counted: 2 }), me: me(true, false) };
    case 'ended':
      return { view: base({ phase: 'WON', level: 8 }, { win: 'closed', voters: 15, awarded: 3, counted: 3 }), me: me(true, true) };
    case 'bye':
      return { bye: { title: '观众链接不对', body: '请重新扫大屏上的二维码。' } };

    /* ---------------------------------------------------------------- 观众选题 */
    case 'likes':
      return { view: base({ topicAud: false }, {}, tp), me: me(true, false, { likes: ['t4', 'u1'], pick: null, subs: [] }), pool: DEMO_POOL, likes: DEMO_LIKES };
    case 'pick':
      return { view: drawView(pickView()), me: me(false, false, { likes: ['t4'], pick: null, subs: [] }), pool: DEMO_POOL, likes: DEMO_LIKES };
    case 'picked':
      return { view: drawView(pickView({ counts: [12, 6, 9], voters: 27, left: 8_200 })), me: me(true, false, { likes: ['t4'], pick: { round: 4, topic: 't4' }, subs: [] }), pool: DEMO_POOL, likes: DEMO_LIKES };
    case 'pickdone':
      return {
        view: drawView(pickView({ counts: [14, 6, 11], voters: 31, left: 0, closed: true, winner: 't4', how: 'votes' }), { topic: DEMO_POOL[2].text }),
        me: me(true, false, { likes: [], pick: { round: 4, topic: 't4' }, subs: [] }),
        pool: DEMO_POOL.filter((t) => t.id !== 't4'),
        likes: DEMO_LIKES,
      };
    case 'picktie':
      return {
        view: drawView(pickView({ counts: [10, 4, 10], voters: 24, left: 0, closed: true, winner: 'u1', how: 'tie' }), { topic: DEMO_POOL[8].text, topicAud: true }),
        me: me(true, false, { likes: [], pick: { round: 4, topic: 't7' }, subs: [] }),
        pool: DEMO_POOL.filter((t) => t.id !== 'u1'),
        likes: DEMO_LIKES,
      };
    case 'submit':
      return { view: base({}, {}, tp), me: me(true, false, { likes: [], pick: null, subs: [] }), pool: DEMO_POOL, likes: DEMO_LIKES };
    case 'submitted':
      return { view: base({}, {}, tp), me: me(true, false, { likes: [], pick: null, subs: SUBS }), pool: DEMO_POOL, likes: DEMO_LIKES };
    default:
      return { view: base(), me: me(true, false) };
  }
}
