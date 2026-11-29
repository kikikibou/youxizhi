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
};

/** 过线票数：floor(judgeCount × maxVotes / 2) + 1（§3【已定】） */
export const threshold = (p: Params) => Math.floor((p.judgeCount * p.maxVotes) / 2) + 1;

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

  const t = threshold(p);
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
