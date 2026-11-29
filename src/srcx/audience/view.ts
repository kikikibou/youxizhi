/**
 * 观众手机：由服务器发来的 AudienceView + 自己的 AudienceMe 算出「现在是什么状态、屏幕上写什么」。纯函数，演示和真房间共用。
 * 规则见方案第 11 节（站主 2026-11-29）：每道题开始前按「准备投票」，没按的不算进比例；每人每题 1 次。
 */

import type { AudienceScope } from '../engine/index.ts';
import type { AudienceMe, AudienceView } from '../shared/protocol.ts';

/**
 * - arm      题与题之间，还没准备：按「准备投票」（保护罩合着）
 * - armed    已准备，等这道题开始（罩子掀开，投票键还没亮）
 * - vote     本题可以投（蓝键亮）
 * - voted    本题投过了
 * - late     本题开始了，但没准备
 * - off      本题准备的人不够，没开观众票
 * - full     引信满了，投不进去
 * - wait     只续引信的场次，还没过线
 * - closed   只帮过线的场次，已经过线了
 * - done     本题的观众票都给出了
 * - ended    比赛结束
 */
export type Kind = 'arm' | 'armed' | 'vote' | 'voted' | 'late' | 'off' | 'full' | 'wait' | 'closed' | 'done' | 'ended';

export interface Status {
  kind: Kind;
  /** 大字 */
  title: string;
  /** 小字说明 */
  sub: string;
  /** 状态灯 */
  lamp: { tone: 'white' | 'blue' | 'amber' | 'green' | 'red' | 'orange' | 'off'; text: string };
  /** 罩子合着（按键 = 准备投票） */
  cover: boolean;
  /** 按键能不能按 */
  live: boolean;
  /** 按键上的字 */
  key: { cn: string; en: string };
}

export const SCOPE_TEXT: Record<AudienceScope, string> = {
  both: '和评委的一票一样：闯关时帮票数过线，过线以后每张续一格引信',
  fuse: '只续引信：过线以后（奖励时间里）每张续一格引信',
  cross: '只帮过线：闯关时（含读秒）算进票数，过线以后不再计',
};

/** me 不是这一轮的（换题了）：当成还没准备、没投 */
export function alignMe(me: AudienceMe | null, seq: number): AudienceMe {
  return me && me.seq === seq ? me : { seq, ready: false, voted: false };
}

export function status(v: AudienceView, me: AudienceMe): Status {
  const L = v.live;
  const ARM = { cn: '准备投票', en: 'ARM' };
  const VOTE = { cn: '投一票', en: 'VOTE' };
  if (v.phase === 'WON' || v.phase === 'LOST' || L.win === 'closed') {
    const won = v.phase === 'WON';
    return {
      kind: 'ended',
      title: won ? '挑战成功' : v.phase === 'LOST' ? '挑战失败' : '比赛结束',
      sub: '比赛结束了，谢谢参与投票。',
      lamp: { tone: won ? 'orange' : v.phase === 'LOST' ? 'red' : 'white', text: '结束' },
      cover: true,
      live: false,
      key: ARM,
    };
  }
  if (L.win === 'ready') {
    if (me.ready) {
      return {
        kind: 'armed',
        title: '已准备',
        sub: v.phase === 'LOBBY' ? '比赛开始、第 1 道题开始以后就能投。' : '等这道题开始就能投。听到好内容就投，每道题 1 次。',
        lamp: { tone: 'green', text: '已准备' },
        cover: false,
        live: false,
        key: VOTE,
      };
    }
    return {
      kind: 'arm',
      title: v.phase === 'LOBBY' ? '比赛快开始了' : '下一道题，参加投票吗？',
      sub: '这道题开始之前按一下「准备投票」。没按的人不算进比例，这道题也不能投。',
      lamp: { tone: 'amber', text: '可以准备' },
      cover: true,
      live: true,
      key: ARM,
    };
  }
  // 本题进行中
  if (!me.ready) {
    return {
      kind: 'late',
      title: '这道题没准备',
      sub: '这道题已经开始了。下一题开始前再按「准备投票」。',
      lamp: { tone: 'off', text: '没准备' },
      cover: true,
      live: false,
      key: ARM,
    };
  }
  if (L.on === false) {
    return {
      kind: 'off',
      title: '这道题没开观众票',
      sub: `准备投票的只有 ${L.ready} 人，不到 ${v.minReady} 人。下一题再来。`,
      lamp: { tone: 'off', text: '没开' },
      cover: false,
      live: false,
      key: VOTE,
    };
  }
  if (me.voted) {
    return {
      kind: 'voted',
      title: '已投',
      sub: '这道题你的一票已经投出去了。下一题开始前记得再按「准备投票」。',
      lamp: { tone: 'blue', text: '已投' },
      cover: false,
      live: false,
      key: { cn: '已投', en: 'SENT' },
    };
  }
  if (L.awarded >= v.votes) {
    return {
      kind: 'done',
      title: `${v.votes} 张观众票都给出了`,
      sub: '这道题的观众票已经全部到手，不用再投了。',
      lamp: { tone: 'blue', text: '已给满' },
      cover: false,
      live: false,
      key: VOTE,
    };
  }
  if (v.full) {
    return {
      kind: 'full',
      title: '引信已满',
      sub: '这道题的引信已经续到上限，现在投不进去了。',
      lamp: { tone: 'amber', text: '已满' },
      cover: false,
      live: false,
      key: VOTE,
    };
  }
  if (v.scope === 'fuse' && v.phase === 'PLAY') {
    return {
      kind: 'wait',
      title: '过线以后再投',
      sub: '这场的观众票只续引信：等评委的票过线、进入奖励时间，这个键就会亮。',
      lamp: { tone: 'white', text: '等过线' },
      cover: false,
      live: false,
      key: VOTE,
    };
  }
  if (v.scope === 'cross' && v.phase === 'BONUS') {
    return {
      kind: 'closed',
      title: '已经过线',
      sub: '这场的观众票只帮过线，这道题不用再投了。',
      lamp: { tone: 'amber', text: '已过线' },
      cover: false,
      live: false,
      key: VOTE,
    };
  }
  return {
    kind: 'vote',
    title: '听到好内容就投',
    sub: v.phase === 'BONUS' ? '奖励时间：观众票每到一张，引信续一格。这道题你有 1 票。' : '这道题你有 1 票。投的人越多，观众票越多。',
    lamp: { tone: 'blue', text: '可以投' },
    cover: false,
    live: true,
    key: VOTE,
  };
}

/** 进度条下面那行：准备几人、投了几人、下一张还差几人 */
export function progressText(v: AudienceView): string {
  const L = v.live;
  if (L.win === 'ready') {
    const needs = L.needs.length ? `；按现在的人数，第 1–${v.votes} 张分别要 ${L.needs.join(' / ')} 人投` : '';
    return L.ready < v.minReady ? `已准备 ${L.ready} 人（不到 ${v.minReady} 人这道题不开观众票）` : `已准备 ${L.ready} 人${needs}`;
  }
  if (L.on === false) return `准备了 ${L.ready} 人，不到 ${v.minReady} 人，这道题没开`;
  if (L.awarded >= v.votes) return `准备 ${L.ready} 人 · 已投 ${L.voters} 人 · ${v.votes} 张都给出了`;
  const need = L.needs[L.awarded] ?? 0;
  return `准备 ${L.ready} 人 · 已投 ${L.voters} 人 · 第 ${L.awarded + 1} 张还差 ${Math.max(0, need - L.voters)} 人`;
}
