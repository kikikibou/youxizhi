/**
 * 由状态推导出来的量（§4.2「推导状态，不单独存储」）和显示用的小工具。全部是纯函数，只看传进来的状态。
 * 要看「某个时刻」的值，先用 advance(state, 时刻) 推进再读；引擎不读时钟。
 */

import { ms, threshold } from './params.ts';
import type { Side, Speaker, State } from './types.ts';

export const other = (side: Side): Side => (side === 'pro' ? 'con' : 'pro');

/** 倒地 = remaining == 0 */
export const isDown = (s: State, side: Side) => s[side].remaining <= 0;

/** 读秒 = 处于 PLAY 且双方都倒地 */
export const inGrace = (s: State) => s.phase === 'PLAY' && isDown(s, 'pro') && isDown(s, 'con');

/**
 * 当前这道题的过线票数。开了观众票的题在开始本题时定好（State.aud.threshold）；
 * 其他时候按当前参数只算评委（judgeCount 只能在题与题之间改）。大屏、评委端、主控台的过线标记都用它
 */
export const currentThreshold = (s: State) => s.ev?.thr ?? s.aud?.threshold ?? threshold(s.params);

/** 引信总时长（毫秒） */
export const fuseTotal = (s: State) => s.totalCells * ms(s.params.cellSeconds);

/** 引信剩余（毫秒）。不在奖励时间时是 0 */
export const fuseRemaining = (s: State) => (s.phase === 'BONUS' ? Math.max(0, fuseTotal(s) - s.burned) : 0);

/** 最后一格告警：奖励时间里剩余 ≤ 一格（§6.4）。留 1 微秒的容差，免得浮点误差让告警晚亮 */
export const lastCellWarning = (s: State) => s.phase === 'BONUS' && fuseRemaining(s) <= ms(s.params.cellSeconds) + 1e-3;

/** 时间告急（§3 lowTimeSeconds）：还没倒地、但剩余低于阈值 */
export const isLowTime = (s: State, side: Side) => s[side].remaining > 0 && s[side].remaining < ms(s.params.lowTimeSeconds);

/** 读秒还剩多少毫秒；不在读秒时是 null */
export const graceRemaining = (s: State) =>
  s.graceElapsed === null ? null : Math.max(0, ms(s.params.graceSeconds) - s.graceElapsed);

/**
 * 剩余时间的显示：一律向上取整到秒（§5.1）。剩 0.4 秒显示 00:01，只有真正归零才是 00:00。
 * 先四舍五入到微秒再取整，免得浮点误差把 1000.0000001 毫秒显示成 2 秒。分钟不封顶（上限是 §15-4 的待定项）。
 */
export function clockText(remainingMs: number): string {
  const secs = Math.ceil(Math.round(Math.max(0, remainingMs) * 1000) / 1e6);
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** 某个时刻的发言方（日志里「3 秒前的发言方」用，§12）。只保证最近 10 秒内准确。 */
export function speakerAt(s: State, at: number): Speaker {
  let sp: Speaker = 'none';
  for (const e of s.speakerLog) {
    if (e.at <= at) sp = e.speaker;
    else break;
  }
  return sp;
}
