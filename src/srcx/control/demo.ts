/**
 * 只在开发服务器里用：?demo=<场景> 直接摆出一个比赛中的主控台，给无头浏览器截图（它没有 localStorage 里的房间）。
 * 用的是一个只在内存里的房间：不存盘、不广播给大屏，所以不会盖掉本机真正的单机房间。
 * 场景：lobby draw play bonus last grace cleared won lost；加 &net 摆成联网（座位有在线 / 离线 / 未绑定）；&judges=3..9。
 */

import { nextDeadline, type Emitted, type Event, type State } from '../engine/index.ts';
import { dispatch, newDoc, setRoster, type RoomDoc, type Roster } from '../room/doc.ts';
import type { DispatchResult, Host, HostEvent, NetInfo } from '../transport/host.ts';
import type { Boot } from './app.tsx';
import type { RemoteCreds } from './util.ts';
import { apply } from '../engine/index.ts';

class MemoryHost implements Host {
  readonly mode: 'local' | 'remote';
  doc: RoomDoc;
  net: NetInfo | null;
  saveError: string | null = null;
  ready = true;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<(doc: RoomDoc, emitted: Emitted[]) => void>();

  constructor(doc: RoomDoc, net: NetInfo | null) {
    this.doc = doc;
    this.net = net;
    this.mode = net ? 'remote' : 'local';
    this.schedule();
  }
  onChange(cb: (doc: RoomDoc, emitted: Emitted[]) => void) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
  now() {
    return Date.now();
  }
  peek(): State {
    return apply(this.doc.state, { type: 'tick' }, Date.now()).state;
  }
  dispatch(ev: HostEvent): Promise<DispatchResult> {
    const { doc, result } = dispatch(this.doc, ev, Date.now());
    this.commit(doc, result.emitted);
    return Promise.resolve({ ok: result.ok, reason: result.reason, message: result.message, warnings: result.warnings });
  }
  setRoster(r: Roster): Promise<DispatchResult> {
    this.commit(setRoster(this.doc, r, Date.now()), []);
    return Promise.resolve({ ok: true });
  }
  takeover(): Promise<DispatchResult> {
    if (this.net) this.net = { ...this.net, canControl: true };
    this.commit(this.doc, []);
    return Promise.resolve({ ok: true });
  }
  resetSeat(seat: number): Promise<DispatchResult> {
    if (this.net) this.net = { ...this.net, seats: this.net.seats.map((s) => (s.seat === seat ? { ...s, bound: false, online: false } : s)) };
    this.commit(this.doc, []);
    return Promise.resolve({ ok: true });
  }
  dispose() {
    if (this.timer) clearTimeout(this.timer);
    this.listeners.clear();
  }
  private commit(doc: RoomDoc, emitted: Emitted[]) {
    this.doc = doc;
    this.schedule();
    this.listeners.forEach((cb) => cb(doc, emitted));
  }
  private schedule() {
    if (this.timer) clearTimeout(this.timer);
    const d = nextDeadline(this.doc.state);
    if (d === null) return;
    this.timer = setTimeout(() => {
      const { doc, result } = dispatch(this.doc, { type: 'tick' }, Math.max(Date.now(), d));
      this.commit(doc, result.emitted);
    }, Math.max(0, d - Date.now()));
  }
}

const TOPICS = [
  'AI 时代，学一门外语还有没有必要｜有必要｜没必要',
  '如果可以删除一段记忆，你会删吗｜会删｜不删',
  '城市应不应该限制网约车数量｜应该｜不应该',
  '年轻人该不该为了理想放弃稳定工作',
  '社交媒体让人更孤独还是更不孤独｜更孤独｜更不孤独',
  '博物馆该不该归还殖民时期取得的文物｜该归还｜不该归还',
  '「躺平」是一种积极的选择吗',
  '应不应该给宠物立法',
  '高考应不应该取消',
  '读书无用论在今天有没有道理',
  '人工智能创作的作品算不算艺术｜算｜不算',
  '远程办公利大于弊吗',
].join('\n');

const NAMES = ['周屿', '陈默', '苏青', '高远', '沈溪', '方舟', '何夕', '林川', '叶知秋'];

export function demoBoot(scene: string, q: URLSearchParams): Boot {
  const judges = Math.min(9, Math.max(3, Number(q.get('judges')) || 7));
  const t0 = Date.now() - 10 * 60_000;
  const made = newDoc({ params: { judgeCount: judges }, topicsText: TOPICS, seed: 20261129, now: t0, id: 'demo' });
  if (!made.ok) throw new Error(made.message);
  let doc = made.doc;
  let t = t0;
  const go = (ev: Event, dt = 0) => {
    t += dt;
    doc = dispatch(doc, ev, t).doc;
  };
  let vid = 0;
  const vote = (seat: number, dt = 0) => go({ type: 'proxyVote', seat, voteId: `d${++vid}` }, dt);
  doc = setRoster(doc, { pro: { name: '林一舟' }, con: { name: '许知夏' }, judges: NAMES.slice(0, judges).map((name) => ({ name })) }, t);

  const now = Date.now();
  if (scene !== 'lobby') {
    go({ type: 'startMatch' }, 1000);
    if (scene !== 'draw') {
      // 第 1 关：打满一题
      go({ type: 'startTopic' }, 3000);
      go({ type: 'setSpeaker', speaker: 'pro' }, 1000);
      for (let i = 0; i < 11; i++) vote((i % judges) + 1, 9000);
      go({ type: 'setSpeaker', speaker: 'con' }, 10_000);
      go({ type: 'tick' }, 60_000);
      go({ type: 'next' }, 2000);
      // 第 2 关
      go({ type: 'startTopic' }, 2000);
      go({ type: 'setSpeaker', speaker: 'pro' }, 1000);
      if (scene === 'grace') {
        go({ type: 'setRemaining', side: 'pro', ms: 2000 });
        go({ type: 'setRemaining', side: 'con', ms: 0 });
      }
      if (scene === 'play' || scene === 'grace') {
        for (let i = 0; i < 7; i++) vote((i % judges) + 1, 6000);
        go({ type: 'setSpeaker', speaker: 'con' }, 4000);
      }
      if (scene === 'bonus' || scene === 'last' || scene === 'cleared' || scene === 'won') {
        for (let i = 0; i < 12; i++) vote(i < 6 ? 1 + (i % 2) : (i % judges) + 1, 5000);
        go({ type: 'setSpeaker', speaker: 'con' }, 6000);
        vote(3, 3000);
      }
      if (scene === 'cleared' || scene === 'won') go({ type: 'tick' }, 120_000);
      if (scene === 'won') {
        doc = { ...doc, state: { ...doc.state, params: { ...doc.state.params, targetLevels: 2 } } };
        go({ type: 'next' }, 1000);
      }
      if (scene === 'lost') {
        go({ type: 'setRemaining', side: 'pro', ms: 0 });
        go({ type: 'setRemaining', side: 'con', ms: 0 });
        go({ type: 'tick' }, 6000);
      }
    }
  }
  // 把整份时间轴平移到「现在」，计时从现在接着走
  const shift = now - t;
  doc = {
    ...doc,
    state: { ...doc.state, now: doc.state.now + shift, speakerLog: doc.state.speakerLog.map((x) => ({ ...x, at: x.at + shift })) },
    log: doc.log.map((e) => ({ ...e, serverTime: e.serverTime + shift })),
  };
  if (scene === 'last') {
    // 让引信只剩 3 秒
    const s = doc.state;
    doc = { ...doc, state: { ...s, burned: s.totalCells * s.params.cellSeconds * 1000 - 3000 } };
    doc = dispatch(doc, { type: 'tick' }, now).doc;
  }

  let net: NetInfo | null = null;
  let creds: RemoteCreds | null = null;
  if (q.has('net')) {
    net = {
      roomId: 'K7Q2',
      link: 'open',
      canControl: q.get('net') !== 'ro',
      offset: 0,
      colo: 'HKG',
      seats: Array.from({ length: judges }, (_, i) => ({ seat: i + 1, bound: i < judges - 1, online: i < judges - 2 })),
      restored: false,
    };
    creds = {
      roomId: 'K7Q2',
      controlKey: 'tq8-4mz-xp2',
      screenKey: 'scr-demo',
      seats: Array.from({ length: judges }, (_, i) => ({ seat: i + 1, token: `tok${i + 1}x9` })),
      colo: 'HKG',
    };
  }
  const host = new MemoryHost(doc, net);
  return { host, creds, view: { k: 'room' }, notice: q.has('restored') ? '已从存盘恢复，处于暂停（spec §11）。确认双方时间和票数无误后按 P 继续。' : null };
}
