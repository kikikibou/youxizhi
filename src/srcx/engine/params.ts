/** §3 参数表：默认值、过线票数、参数校验。 */

import type { Params } from './types.ts';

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
