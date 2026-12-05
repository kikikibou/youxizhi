/**
 * 评委端的数据从哪来：
 * - 正式：judge.html?room=<房间号>&seat=<座位>&token=<座位 token> → 连房间服务器（Conn，卡住时刷新页面）；
 * - 演示：judge.html?demo 或 ?demo=<画面> → 本页跑规则引擎，假装是服务器（demo.ts）。
 * 两种来源对界面一样：发来 hello / judge / bye 消息，报连接状态，接受投票。
 */

import type { Emitted } from '../engine/index.ts';
import type { JudgeView } from '../shared/protocol.ts';
import { Conn, deviceId } from '../transport/remote.ts';
import { NetStats } from '../transport/report.ts';
import type { DispatchResult } from '../transport/host.ts';
import type { Link } from './view.ts';

export type ByeCode = 'no-room' | 'bad-key' | 'seat-taken' | 'seat-reset' | 'bad-request';

export interface Handlers {
  onView(view: JudgeView, events: Emitted[]): void;
  onLink(link: Link): void;
  onBye(code: ByeCode, message: string): void;
}

export interface Source {
  /** 服务器的「现在」（毫秒） */
  now(): number;
  /** 投一票。voteId 由调用方生成；同一个 voteId 重发不会重复计（spec §6.1） */
  vote(voteId: string): Promise<DispatchResult>;
  close(): void;
  /** 演示模式才有：页面上贴一张「演示」标签 */
  demo?: { label: string };
}

export interface Seat {
  room: string;
  seat: number;
  token: string;
}

/** 从网址读座位信息。缺了任何一样就是 null（链接抄坏了）。 */
export function seatFromUrl(q: URLSearchParams): Seat | null {
  const room = (q.get('room') ?? '').trim();
  const token = (q.get('token') ?? '').trim();
  const seat = Number(q.get('seat'));
  if (!room || !token || !Number.isInteger(seat) || seat < 1) return null;
  return { room, seat, token };
}

/**
 * 这个座位用的设备编号（spec §10.2：座位由第一台打开的设备绑定）。
 *
 * 评委从微信换到手机浏览器（页面上的「复制链接」，或者微信菜单里的「在浏览器打开」）时，
 * 微信和浏览器的本机存储是分开的，浏览器会被当成另一台设备、被拒之门外。
 * 所以把编号写进本页网址（&d=）：从这个网址打开的浏览器沿用同一个编号，算同一台设备。
 * 主控发出去的原始座位链接里没有 d，链接外泄时仍然是第一台打开的设备绑定。
 * 站主 2026-11-29 同意（方案第 6 节第 7 条）。
 */
export function seatDevice(at: Seat, q: URLSearchParams): string {
  const key = `srcx:seat-device:${at.room}:${at.seat}`;
  const fromUrl = (q.get('d') ?? '').trim();
  let id = /^[A-Za-z0-9_-]{4,40}$/.test(fromUrl) ? fromUrl : '';
  try {
    if (!id) id = localStorage.getItem(key) ?? '';
  } catch {
    /* 存不了就算了 */
  }
  if (!id) id = deviceId();
  try {
    localStorage.setItem(key, id);
  } catch {
    /* 同上 */
  }
  if (fromUrl !== id) {
    q.set('d', id);
    try {
      history.replaceState(history.state, '', `${location.pathname}?${q}${location.hash}`);
    } catch {
      /* 改不了网址也能用，只是换浏览器时要主控重置座位 */
    }
  }
  return id;
}

export function remoteSource(at: Seat, h: Handlers, device: string): Source {
  const conn = new Conn({
    stats: new NetStats('judge', at.room),
    // 座位按设备编号绑定（spec §10.2），见 seatDevice
    path: () => {
      const q = new URLSearchParams({ role: 'judge', seat: String(at.seat), token: at.token, device });
      return `/api/rooms/${encodeURIComponent(at.room)}/ws?${q}`;
    },
    reloadWhenStuck: true,
    onLink: (l) => h.onLink(l),
    onMessage: (m) => {
      if (m.t === 'judge') h.onView(m.view, m.events);
      // busy / no-audience 只发给观众，评委收不到；万一收到按「连接参数不对」处理
      else if (m.t === 'bye') h.onBye(m.code === 'busy' || m.code === 'no-audience' ? 'bad-request' : m.code, m.message);
    },
  });
  return {
    now: () => Date.now() + conn.offset,
    vote: (voteId) => conn.request((id) => ({ t: 'vote', id, voteId })),
    close: () => conn.close(),
  };
}
