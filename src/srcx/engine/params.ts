/** §3 参数表：默认值、过线票数、参数校验。 */

import type { EventCard, EventParams, Likes, Params, Topic } from './types.ts';

/** 全部事件卡（方案第 12.2 节），按主控台上列出来的顺序 */
export const EVENT_CARDS: readonly EventCard[] = ['swap', 'lock', 'raise', 'melee', 'platinum', 'refill', 'double', 'aid', 'lower', 'challenge', 'freeze'];

/**
 * 随机事件的默认值（站主 2026-12-03，方案第 12.2 节）：默认关；每道题 30%；★ 的卡默认启用。
 * 发言锁定 2 票、门槛比例、短兵相接 15 秒、白金时刻 60 秒是站主定的；其他秒数、票数和 45–150 秒的时刻范围是我补的默认值，建房时都能改。
 */
export const DEFAULT_EVENTS: EventParams = {
  on: false,
  chance: 0.3,
  after: 45,
  before: 150,
  cards: ['swap', 'lock', 'raise', 'refill', 'double', 'challenge'],
  lockVotes: 2,
  lockMinSeconds: 90,
  meleeSeconds: 15,
  platWindow: 60,
  platGap: 3,
  doubleSeconds: 30,
  challengeSeconds: 45,
  challengeVotes: 4,
  challengeDelta: 2,
  aidSeconds: 60,
  aidBelow: 180,
  lowerDelta: 2,
  freezeSeconds: 10,
};

/** 一份参数里的随机事件设置（旧房间没有这一项 = 没开；缺的字段按默认值补） */
export const eventParams = (p: Params): EventParams => (p.events ? { ...DEFAULT_EVENTS, ...p.events } : { ...DEFAULT_EVENTS, on: false });

/** 默认参数。标【默认】的都可以在建房时改。 */
export const DEFAULT_PARAMS: Params = {
  initialTime: 12 * 60,
  targetLevels: 8,
  judgeCount: 7,
  maxVotes: 3,
  cellSeconds: 4,
  rechargeSeconds: 20,
  maxCells: 30,
  healRate: 1.0,
  skipsPerSide: 1,
  graceSeconds: 5,
  lowTimeSeconds: 30,
  judgePanel: 'named',
  judgingMode: 'judges_only',
  // 观众投票（站主 2026-11-29：默认 3 张，准备的观众里投了 20% / 40% / 60% 各得一张；准备的人少于 5 个不开；默认和评委票一样算）
  audienceVotes: 3,
  audienceRatios: [0.2, 0.4, 0.6],
  audienceMinReady: 5,
  audienceScope: 'both',
  // 观众选题（站主 2026-12-03，方案第 12.1 节）：都默认关；每人 3 赞、热门加成上限 3、三选一 20 秒、每人 2 条稿是我补的默认值
  topicLikes: false,
  likesPerPerson: 3,
  likeBoost: 3,
  topicPick: false,
  pickSeconds: 20,
  topicSubmit: false,
  submitsPerPerson: 2,
  events: DEFAULT_EVENTS,
};

/** 过线票数：floor(judgeCount × maxVotes / 2) + 1（§3【已定】）。只算评委；开了观众票的题见 topicThreshold */
export const threshold = (p: Params) => Math.floor((p.judgeCount * p.maxVotes) / 2) + 1;

/** 开了观众投票（judges_plus_audience） */
export const audienceMode = (p: Params) => p.judgingMode === 'judges_plus_audience';

/**
 * 一道题的过线票数。站主 2026-11-29：观众票和评委票「一起算过半」——
 * floor((judgeCount × maxVotes + audienceVotes) / 2) + 1。
 * 只在这道题开了观众票、而且观众票能帮过线（both / cross）时这样算；
 * 观众票只续引信（fuse）或者本题没开（人数不够），过线还是只算评委（这两种是按站主的回答推出来的，方案第 11 节）。
 */
export function topicThreshold(p: Params, audienceOn: boolean): number {
  if (!audienceOn || !audienceMode(p) || p.audienceScope === 'fuse') return threshold(p);
  return Math.floor((p.judgeCount * p.maxVotes + p.audienceVotes) / 2) + 1;
}

/** 开了任何一项观众功能（判决、点赞、三选一、投稿）：要有观众页和观众二维码 */
export const audienceAny = (p: Params) => audienceMode(p) || !!p.topicLikes || !!p.topicPick || !!p.topicSubmit;

/**
 * 抽题权重（方案第 12.1 节）：1 + (k − 1) × 这道的赞 ÷ 最多的赞，k = likeBoost。
 * 没开点赞、没人点赞时都是 1（等概率）。「最多的赞」只在传进来的这几道里比。
 */
export function likeWeights(p: Params, topics: Topic[], likes?: Likes | null): number[] {
  const n = (t: Topic) => Math.max(0, Math.floor(Number(likes?.[t.id]) || 0));
  if (!p.topicLikes || !likes) return topics.map(() => 1);
  const max = Math.max(0, ...topics.map(n));
  if (max <= 0) return topics.map(() => 1);
  const k = Math.max(1, p.likeBoost);
  return topics.map((t) => 1 + ((k - 1) * n(t)) / max);
}

/** 准备好 ready 个人时，第 k 张观众票（下标 k − 1）要几个人投：max(1, ⌈比例 × ready⌉) */
export function audienceNeeds(p: Params, ready: number): number[] {
  return p.audienceRatios.slice(0, p.audienceVotes).map((r) => Math.max(1, Math.ceil(r * ready - 1e-9)));
}

/** 观众票在这个阶段算不算（作用范围）：both 两个阶段都算，cross 只在闯关阶段，fuse 只在奖励时间 */
export function audienceCountsIn(p: Params, phase: 'PLAY' | 'BONUS'): boolean {
  return p.audienceScope === 'both' || (p.audienceScope === 'cross' ? phase === 'PLAY' : phase === 'BONUS');
}

export const ms = (seconds: number) => seconds * 1000;

export type Check = { ok: true; warnings: string[] } | { ok: false; reason: string; message: string };

/**
 * 建房和改参数时的校验（§3）。
 * - 拒绝：maxCells > threshold 不成立。
 * - 警告：judgeCount × cellSeconds > rechargeSeconds 不成立（仍然允许）。
 * 另外挡掉明显不成立的数值（人数超出 3–9、负数之类），免得引擎算出怪状态。
 */
export function checkParams(p: Params): Check {
  const intIn = (v: number, lo: number, hi: number) => Number.isInteger(v) && v >= lo && v <= hi;
  const bad = (message: string): Check => ({ ok: false, reason: 'bad-params', message });

  if (!intIn(p.judgeCount, 3, 9)) return bad('评委人数要在 3–9 之间');
  if (!intIn(p.maxVotes, 1, 99)) return bad('每位评委的票数要是正整数');
  if (!intIn(p.targetLevels, 1, 999)) return bad('目标题数要是正整数');
  if (!intIn(p.maxCells, 1, 999)) return bad('引信格数上限要是正整数');
  if (!intIn(p.skipsPerSide, 0, 99)) return bad('跳题次数不能是负数');
  if (!(p.initialTime >= 0)) return bad('初始时间不能是负数');
  if (!(p.cellSeconds > 0)) return bad('每格秒数要大于 0');
  if (!(p.rechargeSeconds > 0)) return bad('回票间隔要大于 0');
  if (!(p.healRate >= 0)) return bad('时间回复倍率不能是负数');
  if (!(p.graceSeconds >= 0)) return bad('读秒不能是负数');
  if (!(p.lowTimeSeconds >= 0)) return bad('告急阈值不能是负数');

  if (audienceMode(p)) {
    if (!intIn(p.audienceVotes, 1, 9)) return bad('观众票张数要在 1–9 之间');
    const rs = p.audienceRatios;
    if (!Array.isArray(rs) || rs.length !== p.audienceVotes) return bad('观众票的比例要每张填一个');
    for (let i = 0; i < rs.length; i++) {
      if (!(typeof rs[i] === 'number' && rs[i] > 0 && rs[i] <= 1)) return bad(`第 ${i + 1} 张观众票的比例要在 0–100% 之间（不能是 0）`);
      if (i > 0 && rs[i] < rs[i - 1]) return bad(`观众票的比例要一张比一张高（或一样）：第 ${i + 1} 张比第 ${i} 张低了`);
    }
    if (!intIn(p.audienceMinReady, 1, 10000)) return bad('开观众票的最少人数要是正整数');
    if (p.audienceScope !== 'both' && p.audienceScope !== 'fuse' && p.audienceScope !== 'cross') return bad('观众票的作用范围不对');
  }

  if (p.topicLikes) {
    if (!intIn(p.likesPerPerson, 1, 10)) return bad('每人能点赞的题数要在 1–10 之间');
    if (!(typeof p.likeBoost === 'number' && p.likeBoost >= 1 && p.likeBoost <= 20)) return bad('热门加成上限要在 1–20 倍之间');
  }
  if (p.topicPick && !(typeof p.pickSeconds === 'number' && p.pickSeconds >= 5 && p.pickSeconds <= 60)) return bad('三选一的倒计时要在 5–60 秒之间');
  if (p.topicSubmit && !intIn(p.submitsPerPerson, 1, 20)) return bad('每人能投稿的条数要在 1–20 之间');

  if (p.events?.on) {
    const e = eventParams(p);
    const num = (v: number, lo: number, hi: number) => typeof v === 'number' && v >= lo && v <= hi;
    if (!num(e.chance, 0, 1)) return bad('随机事件的频率要在 0–100% 之间');
    if (!num(e.after, 0, 3600) || !num(e.before, e.after, 3600)) return bad('随机事件的时刻范围不对：后一个数要不小于前一个');
    if (!Array.isArray(e.cards) || e.cards.some((c) => !EVENT_CARDS.includes(c))) return bad('事件卡的设置不对');
    if (!intIn(e.lockVotes, 1, 30) || !num(e.lockMinSeconds, 0, 3600)) return bad('发言锁定的票数要在 1–30 之间');
    if (!num(e.meleeSeconds, 1, 600)) return bad('短兵相接的正常计时要在 1–600 秒之间');
    if (!num(e.platWindow, 5, 600) || !num(e.platGap, 0, 60)) return bad('白金时刻的窗口要在 5–600 秒之间，评委间隔 0–60 秒');
    if (!num(e.doubleSeconds, 1, 600)) return bad('双倍票的时长要在 1–600 秒之间');
    if (!num(e.challengeSeconds, 1, 600) || !intIn(e.challengeVotes, 1, 30) || !intIn(e.challengeDelta, 0, 30)) return bad('限时挑战的设置不对');
    if (!num(e.aidSeconds, 1, 3600) || !num(e.aidBelow, 0, 36000)) return bad('急救包的设置不对');
    if (!intIn(e.lowerDelta, 1, 30)) return bad('门槛下调的票数要在 1–30 之间');
    if (!num(e.freezeSeconds, 1, 600)) return bad('引信冻结的时长要在 1–600 秒之间');
  }

  const t = topicThreshold(p, true);
  if (!(p.maxCells > t)) {
    return { ok: false, reason: 'maxcells-not-above-threshold', message: `引信格数上限（${p.maxCells}）必须大于过线票数（${t}）` };
  }

  const warnings: string[] = [];
  if (!(p.judgeCount * p.cellSeconds > p.rechargeSeconds)) {
    warnings.push(
      `${p.judgeCount} 位评委 × 每格 ${p.cellSeconds} 秒 = ${p.judgeCount * p.cellSeconds} 秒，不大于回票间隔 ${p.rechargeSeconds} 秒：` +
        '全场同时投票之后，引信可能在大家回到票之前烧完',
    );
  }
  return { ok: true, warnings };
}
