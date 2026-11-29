/**
 * 单机模式（spec §11）：规则引擎跑在主控台页面里，同一台电脑上的大屏窗口通过 BroadcastChannel 收状态。
 * 主控台每处理一个事件就存盘（localStorage）并广播；到点由主控台按 nextDeadline 定时喂 tick。
 * 同一台电脑，两个窗口用的是同一个时钟，不需要校准。
 */

import { apply, nextDeadline, type Applied, type Emitted, type State } from '../engine/index.ts';
import { dispatch, recentEvents, setRoster, type RoomDoc, type Roster } from '../room/doc.ts';
import type { DispatchResult, Feed, Host, HostEvent } from './host.ts';

export type { Feed } from './host.ts';

/** 网址带 ?ns=xxx 时（比如模拟器里的 ns=sim）单机房间另存一份、另开一条广播，不碰平常用的那一份 */
const NS = (() => {
  try {
    const n = new URLSearchParams(location.search).get('ns') ?? '';
    return /^[a-z0-9-]{1,16}$/.test(n) ? n : '';
  } catch {
    return '';
  }
})();
const CHANNEL = NS ? `srcx-local:${NS}` : 'srcx-local';
const STORE = NS ? `srcx:local:doc:${NS}` : 'srcx:local:doc';
/** 大屏要放动效的事件：最近这么多毫秒 */
export const RECENT_MS = 120_000;

type Msg = { t: 'hello' } | { t: 'feed'; feed: Feed };

function channel(): BroadcastChannel | null {
  try {
    return new BroadcastChannel(CHANNEL);
  } catch {
    return null;
  }
}

export function loadDoc(): RoomDoc | null {
  try {
    const raw = localStorage.getItem(STORE);
    return raw ? (JSON.parse(raw) as RoomDoc) : null;
  } catch {
    return null;
  }
}

function saveDoc(doc: RoomDoc): string | null {
  try {
    localStorage.setItem(STORE, JSON.stringify(doc));
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

export function clearDoc() {
  try {
    localStorage.removeItem(STORE);
  } catch {
    /* 存不了就算了 */
  }
}

/** 从存盘恢复时：spec §11「恢复时一律处于暂停状态」——在上次存盘的时刻补一个暂停，断掉的这段时间不算。 */
function pauseIfRunning(doc: RoomDoc): RoomDoc {
  const s = doc.state;
  if (!s.paused && (s.phase === 'PLAY' || s.phase === 'BONUS')) return dispatch(doc, { type: 'pause' }, s.now).doc;
  return doc;
}

const toResult = (r: Applied): DispatchResult => ({ ok: r.ok, reason: r.reason, message: r.message, warnings: r.warnings });

/** 主控台这一端（单机模式）。 */
export class LocalHost implements Host {
  readonly mode = 'local' as const;
  readonly net = null;
  doc: RoomDoc;
  saveError: string | null = null;
  /** 这份文档是从存盘恢复的（主控台要提示「已恢复，处于暂停」） */
  restored: boolean;
  private bc = channel();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<(doc: RoomDoc, emitted: Emitted[]) => void>();

  constructor(doc: RoomDoc, restored: boolean) {
    this.restored = restored;
    this.doc = restored ? pauseIfRunning(doc) : doc;
    if (this.bc) {
      this.bc.onmessage = (e: MessageEvent<Msg>) => {
        if (e.data?.t === 'hello') this.broadcast([], true);
      };
    }
    this.persistAndBroadcast([], true);
    this.schedule();
  }

  onChange(cb: (doc: RoomDoc, emitted: Emitted[]) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  now() {
    return Date.now();
  }

  /** 处理一个意图（主控台的操作）。时刻用本机时钟。 */
  dispatch(event: HostEvent): Promise<DispatchResult> {
    const { doc, result } = dispatch(this.doc, event, Date.now());
    this.commit(doc, result.emitted, false);
    return Promise.resolve(toResult(result));
  }

  setRoster(roster: Roster): Promise<DispatchResult> {
    this.commit(setRoster(this.doc, roster, Date.now()), [], false);
    return Promise.resolve({ ok: true });
  }

  /** 换一份文档（新建房间、导入快照）。restored = true 时按「从存盘恢复」处理（补暂停）。 */
  replace(doc: RoomDoc, restored: boolean) {
    this.restored = restored;
    this.commit(restored ? pauseIfRunning(doc) : doc, [], true);
  }

  /** 当前时刻的状态（只用来显示，不改文档）。 */
  peek(): State {
    return apply(this.doc.state, { type: 'tick' }, Date.now()).state;
  }

  dispose() {
    if (this.timer) clearTimeout(this.timer);
    this.bc?.close();
    this.listeners.clear();
  }

  private commit(doc: RoomDoc, emitted: Emitted[], full: boolean) {
    this.doc = doc;
    this.persistAndBroadcast(emitted, full);
    this.schedule();
    this.listeners.forEach((cb) => cb(this.doc, emitted));
  }

  /** 到点喂 tick（spec §11 nextDeadline）。 */
  private schedule() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const d = nextDeadline(this.doc.state);
    if (d === null) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      const before = this.doc.state.phase;
      const { doc, result } = dispatch(this.doc, { type: 'tick' }, Math.max(Date.now(), d));
      if (result.emitted.length || doc.state.phase !== before) this.commit(doc, result.emitted, false);
      else {
        this.doc = doc;
        this.schedule();
      }
    }, Math.max(0, d - Date.now()));
  }

  private persistAndBroadcast(events: Emitted[], full: boolean) {
    this.saveError = saveDoc(this.doc);
    this.broadcast(events, full);
  }

  private broadcast(events: Emitted[], full: boolean) {
    if (!this.bc) return;
    const d = this.doc;
    const feed: Feed = {
      roomId: d.id,
      state: d.state,
      roster: d.roster,
      stances: d.stances,
      events: full ? recentEvents(d, Date.now() - RECENT_MS) : events,
      full,
      offset: 0,
    };
    this.bc.postMessage({ t: 'feed', feed } satisfies Msg);
  }
}

/**
 * 大屏这一端（单机模式）：订阅主控台的广播。打开时先问一次（hello），主控台回一份完整的；
 * 主控台还没开时，先从 localStorage 读上次存的状态顶着。
 */
export function subscribeLocal(onFeed: (feed: Feed) => void): () => void {
  const bc = channel();
  const stored = loadDoc();
  if (stored) {
    onFeed({
      roomId: stored.id,
      state: stored.state,
      roster: stored.roster,
      stances: stored.stances,
      events: recentEvents(stored, Date.now() - RECENT_MS),
      full: true,
      offset: 0,
    });
  }
  if (!bc) return () => {};
  bc.onmessage = (e: MessageEvent<Msg>) => {
    if (e.data?.t === 'feed') onFeed(e.data.feed);
  };
  bc.postMessage({ t: 'hello' } satisfies Msg);
  return () => bc.close();
}
