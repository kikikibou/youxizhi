/**
 * 大屏的数据从哪来，按网址选：
 * - ?demo / ?demo=<场景>        → 本页自己跑规则引擎的演示（不需要主控台）
 * - ?room=<房间号>&key=<大屏口令> → 联网房间（subscribeRemote）
 * - 都没有                        → 单机：同一台电脑上的主控台窗口（subscribeLocal）
 *
 * 「现在」一律是 Date.now() + feed.offset（服务器时间；单机是 0）。演示用自己的虚拟时钟。
 */

import { subscribeLocal } from '../transport/local.ts';
import { subscribeRemote } from '../transport/remote.ts';
import { startDemo } from './demo.ts';
import type { Model } from './model.ts';

export interface Source {
  mode: 'demo' | 'remote' | 'local';
  /** 这一帧的「现在」（服务器时间轴上的毫秒） */
  now(): number;
  /** 每帧调一次（演示用它推进剧本） */
  pump?(now: number): void;
  /** 演示定格时不需要逐帧重画 */
  frozen?: boolean;
  stop(): void;
}

export function openSource(model: Model, q: URLSearchParams): Source {
  if (q.has('demo')) return startDemo(model, q);

  const room = q.get('room');
  const key = q.get('key');
  if (room && key) {
    model.setLink('connecting');
    model.roomId = room;
    const stop = subscribeRemote(
      room,
      key,
      (feed) => model.onFeed(feed),
      (link, message) => model.setLink(link, message ?? ''),
    );
    return { mode: 'remote', now: () => Date.now() + model.offset, stop };
  }

  const stop = subscribeLocal((feed) => model.onFeed(feed));
  return { mode: 'local', now: () => Date.now() + model.offset, stop };
}
