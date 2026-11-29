/** 观众页的演示状态（?demo=…）：截图、导览、规则页用，不连服务器。数字按默认参数（3 张、20% / 40% / 60%、最少 5 人）。 */

import { audienceNeeds, DEFAULT_PARAMS } from '../engine/index.ts';
import type { AudienceMe, AudienceView } from '../shared/protocol.ts';

const P = { ...DEFAULT_PARAMS, judgingMode: 'judges_plus_audience' as const };

function base(over: Partial<AudienceView> = {}, live: Partial<AudienceView['live']> = {}): AudienceView {
  const ready = live.ready ?? 24;
  return {
    live: { win: 'topic', seq: 3, ready, voters: 7, awarded: 1, counted: 1, on: true, needs: audienceNeeds(P, ready), online: 31, ...live },
    phase: 'PLAY',
    paused: false,
    topic: '网购差评是消费者的权利还是负担',
    level: 3,
    targetLevels: P.targetLevels,
    votes: P.audienceVotes,
    ratios: P.audienceRatios,
    minReady: P.audienceMinReady,
    scope: 'both',
    full: false,
    title: '新生杯 · 决赛',
    ...over,
  };
}

export function demoView(k: string): { view: AudienceView; me: AudienceMe; bye?: undefined } | { bye: { title: string; body: string } } {
  const me = (ready: boolean, voted: boolean): AudienceMe => ({ seq: 3, ready, voted });
  const win = (ready: number): Partial<AudienceView['live']> => ({ win: 'ready', ready, voters: 0, awarded: 0, counted: 0, on: null, needs: audienceNeeds(P, ready) });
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
    default:
      return { view: base(), me: me(true, false) };
  }
}
