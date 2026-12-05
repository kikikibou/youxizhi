/**
 * 嵌在规则动画里：judge.html?embed&seat=3，规则动画（/srcx/explain.html）旁边那台「评委的手机」。
 *
 * 不连服务器，也不自己跑剧本：动画每一帧用 postMessage 告诉它比赛走到了第几毫秒，
 * 状态变了（来票、换人、过线……）就发一份新的 JudgeView；画面上的一切照常由 apply(view.state, tick, now) 算出来，
 * 所以和动画舞台上的数字一致。动画里这位评委投票时发一个 tap：界面照真的流程按一下投票键（按下、回话），
 * 那一票本身已经在动画的剧本里，这里的 vote() 只是回一声「收到」。
 * 只认同源的父页面发来的消息。
 */

import type { Emitted } from '../engine/index.ts';
import type { JudgeView } from '../shared/protocol.ts';
import type { DispatchResult } from '../transport/host.ts';
import type { Handlers, Source } from './source.ts';

/** 父页面（规则动画）发来的消息 */
export type EmbedMsg =
  | { k: 'view'; view: JudgeView; events: Emitted[]; now: number }
  | { k: 'now'; now: number }
  | { k: 'tap' };

export function embedSource(h: Handlers, tap: { current: (() => boolean) | null }): Source {
  let now = 0;
  const timers: ReturnType<typeof setTimeout>[] = [];
  const on = (e: MessageEvent) => {
    if (e.origin !== location.origin || e.source !== parent) return;
    const m = e.data as EmbedMsg | null;
    if (!m || typeof m !== 'object') return;
    if (m.k === 'view') {
      now = m.now;
      h.onView(m.view, m.events);
    } else if (m.k === 'now') now = m.now;
    else if (m.k === 'tap') tap.current?.();
  };
  addEventListener('message', on);
  h.onLink('open');
  // 告诉父页面可以发状态了（iframe 比父页面晚加载完）
  if (parent !== window) parent.postMessage({ k: 'judge-ready' }, location.origin);
  return {
    now: () => now,
    vote: () => new Promise<DispatchResult>((res) => timers.push(setTimeout(() => res({ ok: true }), 350))),
    close: () => {
      removeEventListener('message', on);
      timers.forEach(clearTimeout);
    },
  };
}
