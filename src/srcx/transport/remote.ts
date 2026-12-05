/**
 * 联网模式的客户端：连房间服务器（srcx-server，Cloudflare Worker + Durable Object）。
 * - Conn：一条会自己重连的 WebSocket（心跳、时钟校准、回前台立刻检查、卡在「连接中」就重来）。
 * - RemoteHost：主控台用，实现 Host 接口，和单机模式的 LocalHost 一样用。
 * - subscribeRemote：大屏用，和 subscribeLocal 一样给 Feed。
 * 评委端直接用 Conn（见 src/srcx/judge/）。
 */

import { apply, type Emitted, type State } from '../engine/index.ts';
import type { LogEntry, RoomDoc, Roster, Stances } from '../room/doc.ts';
import type { AudienceLive, ClientMsg, CreateRoomRequest, CreateRoomResponse, ServerMsg, SeatStatus } from '../shared/protocol.ts';
import type { DispatchResult, Feed, Host, HostEvent, NetInfo } from './host.ts';
import { apiBase } from './api.ts';
import { NetStats } from './report.ts';

/* ================================================================== 服务器地址 */

const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');

/** API 地址（规则见 transport/api.ts） */
export { apiBase };

const wsBase = () => apiBase().replace(/^http/, 'ws');

/** 这台设备的编号（座位绑定用，spec §10.2：座位由第一台打开的设备绑定）。 */
let memDevice: string | null = null;
export function deviceId(): string {
  const KEY = 'srcx:device';
  if (memDevice) return memDevice;
  try {
    let id = localStorage.getItem(KEY);
    if (!id) {
      id = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
      localStorage.setItem(KEY, id);
    }
    return (memDevice = id);
  } catch {
    // 存不了（隐私模式之类）：这一页里固定用同一个，不然每次重连都像换了一台设备
    return (memDevice = 'nostorage-' + Math.random().toString(36).slice(2, 10));
  }
}

export async function createRemoteRoom(req: CreateRoomRequest): Promise<CreateRoomResponse> {
  try {
    const res = await fetch(`${apiBase()}/api/rooms`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(req),
    });
    return (await res.json()) as CreateRoomResponse;
  } catch (e) {
    return { ok: false, message: `连不上房间服务器：${e instanceof Error ? e.message : String(e)}` };
  }
}

/** 各端的链接。base = 页面所在的目录（测试链接和正式站的路径不一样，所以从当前页面推）。 */
export function pageUrl(page: 'index.html' | 'screen.html' | 'control.html' | 'judge.html' | 'audience.html', query: Record<string, string | number>): string {
  const u = new URL(page === 'index.html' ? './' : `./${page}`, location.href);
  u.search = '';
  for (const [k, v] of Object.entries(query)) u.searchParams.set(k, String(v));
  if (params.get('api')) u.searchParams.set('api', params.get('api')!);
  if (params.get('ns')) u.searchParams.set('ns', params.get('ns')!);
  return u.toString();
}

/* ================================================================== 一条会自己重连的连接 */

export type LinkState = NetInfo['link'];

export interface ConnOptions {
  /** 不含 ws 基址的路径和参数，比如 /api/rooms/ABC/ws?role=screen&key=…（每次连接都重新取，可以随状态变） */
  path: string | (() => string);
  onMessage: (m: ServerMsg) => void;
  onLink?: (link: LinkState) => void;
  /** iOS 有一个已知问题：从后台回来后，新的 WebSocket 一直卡在「连接中」，只有刷新页面才好。评委端开着这个 */
  reloadWhenStuck?: boolean;
  /** 时钟校准的结果变了（大屏要用新的 offset 算「现在」） */
  onOffset?: (offset: number) => void;
  /** 公测：这条连接的质量汇总发给服务器的日志（transport/report.ts） */
  stats?: NetStats;
}

export class Conn {
  link: LinkState = 'connecting';
  /** 服务器时间 − 本机时间（毫秒） */
  offset = 0;
  private ws: WebSocket | null = null;
  private closed = false;
  private retry = 0;
  private stuck = 0;
  private lastPong = 0;
  private samples: { rtt: number; off: number }[] = [];
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private seq = 0;
  private waiting = new Map<number, (r: DispatchResult) => void>();

  constructor(private opt: ConnOptions) {
    this.open();
    this.pingTimer = setInterval(() => this.heartbeat(), 5000);
    document.addEventListener('visibilitychange', this.onVisible);
    window.addEventListener('online', this.onVisible);
  }

  /** 发一条需要回话的消息（intent / vote / …），等服务器的 result。连接断着时直接失败，不排队（免得重连后重复执行）。 */
  request(build: (id: number) => ClientMsg): Promise<DispatchResult> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      // 根本没发出去：一定没有生效，可以放心重新操作
      return Promise.resolve({ ok: false, reason: 'not-sent', message: '没有发出去：和服务器的连接断着，正在重连' });
    }
    const id = ++this.seq;
    return new Promise((resolve) => {
      this.waiting.set(id, resolve);
      this.send(build(id));
      setTimeout(() => {
        if (this.waiting.delete(id)) resolve({ ok: false, reason: 'timeout', message: '服务器没有回应，请看一下结果再决定要不要重试' });
      }, 8000);
    });
  }

  send(m: ClientMsg) {
    try {
      this.ws?.send(JSON.stringify(m));
    } catch {
      /* 断了会走 onclose */
    }
  }

  close() {
    this.closed = true;
    this.opt.stats?.stop();
    if (this.pingTimer) clearInterval(this.pingTimer);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    document.removeEventListener('visibilitychange', this.onVisible);
    window.removeEventListener('online', this.onVisible);
    try {
      this.ws?.close(1000, 'bye');
    } catch {
      /* ignore */
    }
  }

  private setLink(l: LinkState) {
    if (this.link === l) return;
    this.link = l;
    this.opt.onLink?.(l);
  }

  private open() {
    if (this.closed) return;
    let ws: WebSocket;
    try {
      const path = typeof this.opt.path === 'function' ? this.opt.path() : this.opt.path;
      ws = new WebSocket(wsBase() + path);
    } catch {
      this.later();
      return;
    }
    this.ws = ws;
    const born = Date.now();
    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.retry = 0;
      this.stuck = 0;
      this.lastPong = Date.now();
      this.setLink('open');
      this.opt.stats?.up();
      this.ping();
    };
    ws.onmessage = (e) => {
      if (this.ws !== ws) return;
      let m: ServerMsg;
      try {
        m = JSON.parse(e.data as string);
      } catch {
        return;
      }
      // 收到任何消息都说明连接活着（心跳和回前台的检查都看它）
      this.lastPong = Date.now();
      if (m.t === 'pong') return this.onPong(m.c, m.s);
      if (m.t === 'result') {
        const cb = this.waiting.get(m.id);
        if (cb) {
          this.waiting.delete(m.id);
          cb({ ok: m.ok, reason: m.reason, message: m.message, warnings: m.warnings });
        }
        return;
      }
      if (m.t === 'bye') {
        this.closed = true;
        this.setLink('closed');
      }
      this.opt.onMessage(m);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (!this.closed) this.opt.stats?.down();
      // 已经发出去、还没等到回话就断了：可能生效了，也可能没有
      for (const [, cb] of this.waiting) cb({ ok: false, reason: 'offline', message: '和服务器的连接断了，不确定这次操作有没有生效' });
      this.waiting.clear();
      if (!this.closed) this.later();
    };
    ws.onerror = () => {
      /* onclose 会接着来 */
    };
    // 卡在「连接中」8 秒：放弃重来；连续卡 3 次，评委端直接刷新页面（状态都在服务器上，刷新不丢东西）
    setTimeout(() => {
      if (this.ws !== ws || ws.readyState !== WebSocket.CONNECTING) return;
      this.stuck++;
      this.opt.stats?.stuckOnce();
      ws.onclose = null;
      try {
        ws.close();
      } catch {
        /* ignore */
      }
      this.ws = null;
      if (this.opt.reloadWhenStuck && this.stuck >= 3 && Date.now() - born < 60_000) location.reload();
      else this.later();
    }, 8000);
  }

  private later() {
    if (this.closed || this.retryTimer) return;
    this.setLink('reconnecting');
    const wait = Math.min(5000, 400 * 2 ** this.retry++);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.open();
    }, wait);
  }

  private onVisible = () => {
    if (document.hidden || this.closed) return;
    if (!this.ws || this.ws.readyState === WebSocket.CLOSED || this.ws.readyState === WebSocket.CLOSING) {
      // 关到一半（CLOSING）的连接在手机上可能一直关不完、也不来 onclose：不等它，直接开新的
      this.reconnectNow();
    } else if (this.ws.readyState === WebSocket.OPEN) {
      // 回到前台：要一份完整的，补上后台时漏掉的。
      // 锁屏以后连接可能「看着还开着、其实已经断了」（国内实测：安卓微信锁屏 20 秒以上常见）。
      // 3 秒内没有任何回音就当它死了，马上重连，不等 heartbeat 的 12 秒
      const ws = this.ws;
      const before = this.lastPong;
      this.ping();
      this.send({ t: 'sync' });
      setTimeout(() => {
        if (this.ws === ws && ws.readyState === WebSocket.OPEN && this.lastPong === before && !document.hidden) this.reconnectNow();
      }, 3000);
    }
  };

  /** 丢掉现在这条连接（不管它处在什么状态），马上开一条新的 */
  private reconnectNow() {
    if (this.closed) return;
    const old = this.ws;
    if (old) {
      if (old.readyState === WebSocket.OPEN) this.opt.stats?.down();
      old.onopen = old.onmessage = old.onclose = old.onerror = null;
      try {
        old.close();
      } catch {
        /* ignore */
      }
      for (const [, cb] of this.waiting) cb({ ok: false, reason: 'offline', message: '和服务器的连接断了，不确定这次操作有没有生效' });
      this.waiting.clear();
    }
    this.ws = null;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.retry = 0;
    this.setLink('reconnecting');
    this.open();
  }

  private ping() {
    this.send({ t: 'ping', c: Date.now() });
  }

  private heartbeat() {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    // 12 秒没有 pong（心跳 5 秒一次，国内实测最慢的往返约 3 秒）：这条连接多半已经死了，马上重连
    if (Date.now() - this.lastPong > 12_000) {
      this.reconnectNow();
      return;
    }
    this.ping();
  }

  /** 时钟校准：取最近 8 次里往返最短的那次（它的估算最准）。 */
  private onPong(c: number, s: number) {
    const now = Date.now();
    this.lastPong = now;
    const rtt = now - c;
    // 页面在后台时计时器被拖慢，那时的往返不准，不算
    if (!document.hidden) this.opt.stats?.rtt(rtt);
    this.samples.push({ rtt, off: s + rtt / 2 - now });
    if (this.samples.length > 8) this.samples.shift();
    const next = this.samples.reduce((a, b) => (b.rtt < a.rtt ? b : a)).off;
    const changed = Math.abs(next - this.offset) > 2;
    this.offset = next;
    if (changed) this.opt.onOffset?.(next);
  }
}

/* ================================================================== 主控台（联网） */

const emptyRoster: Roster = { pro: { name: '正方' }, con: { name: '反方' }, judges: [] };

export class RemoteHost implements Host {
  readonly mode = 'remote' as const;
  doc: RoomDoc;
  net: NetInfo;
  saveError: string | null = null;
  private conn: Conn;
  private listeners = new Set<(doc: RoomDoc, emitted: Emitted[]) => void>();

  /**
   * takeover = true：这是一次「输入口令进入」（新建、加入、换电脑），连上就接管操作权（spec §10.1、S40）。
   * 之后的自动重连、刷新页面恢复都不再抢：原来的设备重连后是只读的，要操作得手动「接管」。
   */
  constructor(roomId: string, controlKey: string, opts: { takeover?: boolean } = {}) {
    let take = !!opts.takeover;
    this.doc = { v: 1, id: roomId, createdAt: Date.now(), state: null as unknown as State, roster: emptyRoster, stances: {}, log: [], seq: 0 };
    this.net = { roomId, link: 'connecting', canControl: false, offset: 0, colo: '', seats: [], restored: false };
    this.conn = new Conn({
      stats: new NetStats('control', roomId),
      path: () => {
        const q = new URLSearchParams({ role: 'control', key: controlKey, device: deviceId(), take: take ? '1' : '0' });
        return `/api/rooms/${encodeURIComponent(roomId)}/ws?${q}`;
      },
      onMessage: (m) => {
        if (m.t === 'hello') take = false;
        this.onMessage(m);
      },
      onLink: (link) => {
        this.net = { ...this.net, link };
        this.emit([]);
      },
    });
  }

  /** 状态到了没有（连上并收到第一份完整状态之前，doc.state 是空的） */
  get ready() {
    return !!this.doc.state;
  }

  onChange(cb: (doc: RoomDoc, emitted: Emitted[]) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  now() {
    return Date.now() + this.conn.offset;
  }

  peek(): State {
    return apply(this.doc.state, { type: 'tick' }, this.now()).state;
  }

  dispatch(event: HostEvent): Promise<DispatchResult> {
    return this.conn.request((id) => ({ t: 'intent', id, event }));
  }

  setRoster(roster: Roster): Promise<DispatchResult> {
    return this.conn.request((id) => ({ t: 'roster', id, roster }));
  }

  /** 用口令接管操作权（原来的主控降为只读，spec §10.1） */
  takeover(): Promise<DispatchResult> {
    return this.conn.request((id) => ({ t: 'takeover', id }));
  }

  /** 重置座位，让另一台手机重新绑定 */
  resetSeat(seat: number): Promise<DispatchResult> {
    return this.conn.request((id) => ({ t: 'resetSeat', id, seat }));
  }

  /** 审一条观众投稿（方案第 12.1 节）：approve 进题库；next 进题库并且下一题用它；reject 不通过 */
  moderate(sid: number, act: 'approve' | 'next' | 'reject'): Promise<DispatchResult> {
    return this.conn.request((id) => ({ t: 'sub', id, sid, act }));
  }

  dispose() {
    this.conn.close();
    this.listeners.clear();
  }

  private emit(emitted: Emitted[]) {
    this.listeners.forEach((cb) => cb(this.doc, emitted));
  }

  private onMessage(m: ServerMsg) {
    const d = this.doc;
    switch (m.t) {
      case 'hello':
        this.net = { ...this.net, colo: m.colo, canControl: !!m.canControl, restored: !!m.restored, offset: this.conn.offset, screenKey: m.screenKey };
        this.emit([]);
        break;
      case 'feed':
        this.doc = {
          ...d,
          state: m.state,
          roster: m.roster ?? d.roster,
          stances: m.stances ?? d.stances,
        };
        this.net = { ...this.net, offset: this.conn.offset };
        this.emit(m.full ? [] : m.events);
        break;
      case 'log': {
        const log: LogEntry[] = m.full ? m.entries : d.log.concat(m.entries);
        this.doc = { ...this.doc, log, seq: log.length ? log[log.length - 1].seq : 0 };
        this.emit([]);
        break;
      }
      case 'seats':
        this.net = { ...this.net, seats: m.seats };
        this.emit([]);
        break;
      case 'control':
        this.net = { ...this.net, canControl: m.canControl };
        this.emit([]);
        break;
      case 'aud':
        this.net = { ...this.net, aud: m.live };
        this.emit([]);
        break;
      case 'likes':
        this.net = { ...this.net, likes: m.likes };
        this.emit([]);
        break;
      case 'subs':
        this.net = { ...this.net, subs: m.items };
        this.emit([]);
        break;
      case 'bye':
        this.net = { ...this.net, link: 'closed' };
        this.saveError = m.message;
        this.emit([]);
        break;
    }
  }
}

/* ================================================================== 大屏（联网） */

/** 大屏订阅一个联网房间。和 subscribeLocal 一样给 Feed；onStatus 报连接状态和错误。 */
export function subscribeRemote(
  roomId: string,
  screenKey: string,
  onFeed: (feed: Feed) => void,
  onStatus?: (link: LinkState, message?: string) => void,
): () => void {
  let roster: Roster = emptyRoster;
  let stances: Stances = {};
  let last: State | null = null;
  let aud: AudienceLive | null = null;
  const q = new URLSearchParams({ role: 'screen', key: screenKey });
  const conn: Conn = new Conn({
    stats: new NetStats('screen', roomId),
    path: `/api/rooms/${encodeURIComponent(roomId)}/ws?${q}`,
    onLink: (l) => onStatus?.(l),
    // 校准结果变了：用同一份状态再发一次（没有新事件），让大屏换上新的 offset
    onOffset: (offset) => {
      if (last) onFeed({ roomId, state: last, roster, stances, events: [], full: false, offset, aud });
    },
    onMessage: (m) => {
      if (m.t === 'feed') {
        roster = m.roster ?? roster;
        stances = m.stances ?? stances;
        last = m.state;
        onFeed({ roomId, state: m.state, roster, stances, events: m.events, full: m.full, offset: conn.offset, aud });
      } else if (m.t === 'aud') {
        // 观众实况：同一份状态再发一次（没有新事件），带上新的实况
        aud = m.live;
        if (last) onFeed({ roomId, state: last, roster, stances, events: [], full: false, offset: conn.offset, aud });
      } else if (m.t === 'bye') {
        onStatus?.('closed', m.message);
      }
    },
  });
  return () => conn.close();
}

export type { SeatStatus };
