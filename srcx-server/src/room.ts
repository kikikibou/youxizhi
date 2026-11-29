/**
 * 一个房间 = 一个 Durable Object（spec §11：服务器说了算）。
 *
 * - 状态：规则引擎的状态 + 名单 + 立场字（RoomDoc），加上口令、座位绑定、谁拿着操作权。存在 storage 的 'core' 里，每个事件后落盘。
 * - 日志（spec §12）：只追加，存在 SQLite 的 log 表里，不放内存。
 * - 计时：一个 alarm，设在引擎的 nextDeadline；到点喂 tick（spec §11 到点触发）。
 * - 连接：WebSocket Hibernation。主控台（凭主控口令）、大屏（凭大屏口令）、评委（凭座位 token，第一台手机绑定）。
 * - 重启：部署新版本后第一次唤醒时，正在走的比赛补一个暂停，并提示主控（spec §11）。休眠唤醒不算重启。
 */

import { DurableObject } from 'cloudflare:workers';
import { nextDeadline, type Emitted, type Event } from '../../src/srcx/engine/index.ts';
import { dispatch, newDoc, setRoster, type LogEntry, type RoomDoc, type Roster } from '../../src/srcx/room/doc.ts';
import {
  publicState,
  type ClientMsg,
  type CreateRoomRequest,
  type CreateRoomResponse,
  type JudgeView,
  type Role,
  type SeatStatus,
  type ServerMsg,
} from '../../src/srcx/shared/protocol.ts';
import type { HostEvent } from '../../src/srcx/transport/host.ts';
import type { Env } from './index.ts';

const MAX_SEATS = 9;
/** 大屏放动效用的事件：最近这么多毫秒 */
const RECENT_MS = 120_000;
const MAX_MESSAGE = 400_000;

interface Seat {
  seat: number;
  token: string;
  /** 绑定的设备；null = 还没有手机打开过（或者被主控重置了） */
  device: string | null;
}

interface Core {
  /** 引擎状态、名单、立场字。log 一直是空的，日志在 SQLite 里 */
  doc: RoomDoc;
  controlKey: string;
  screenKey: string;
  seats: Seat[];
  /** 拿着操作权的设备 */
  writer: string | null;
  /** 上次运行时的版本号（BUILD_ID），变了说明重启过 */
  build: string;
  colo: string;
  /** 服务器重启后恢复、补了暂停，还没被主控继续 */
  restored: boolean;
  /** 每个 voteId 当时的结果：评委重发同一票时原样回给它（spec §6.1），只留最近 1000 条 */
  votes?: Record<string, { ok: boolean; reason?: string; message?: string }>;
}

interface Att {
  role: Role;
  device: string;
  seat?: number;
}

const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const random = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => ALPHA[b % ALPHA.length]).join('');

export class Room extends DurableObject<Env> {
  private core: Core | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS log (seq INTEGER PRIMARY KEY, t INTEGER, type TEXT, payload TEXT)');
      this.core = (await ctx.storage.get<Core>('core')) ?? null;
      if (this.core) await this.checkRestart();
    });
  }

  private get build() {
    return this.env.BUILD_ID ?? 'dev';
  }

  /** 部署了新版本（版本号变了）：正在走的比赛在上次落盘的时刻补一个暂停（spec §11「恢复时一律处于暂停状态」）。 */
  private async checkRestart() {
    const c = this.core!;
    if (c.build === this.build) return;
    c.build = this.build;
    const s = c.doc.state;
    if (!s.paused && (s.phase === 'PLAY' || s.phase === 'BONUS')) {
      const { doc } = dispatch(c.doc, { type: 'pause' }, s.now);
      this.writeLog(doc);
      c.doc = { ...doc, log: [] };
      c.restored = true;
    }
    await this.ctx.storage.put('core', c);
  }

  /* ================================================================== HTTP：建房、连接 */

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/init' && req.method === 'POST') return this.init(url.searchParams.get('id')!, await req.text());
    if (req.headers.get('Upgrade') === 'websocket') return this.openSocket(url);
    return new Response('没有这个页面', { status: 404 });
  }

  private async init(roomId: string, body: string): Promise<Response> {
    if (this.core) return new Response('exists', { status: 409 });
    let req: CreateRoomRequest;
    try {
      req = JSON.parse(body || '{}');
    } catch {
      return Response.json({ ok: false, message: '请求格式不对' } satisfies CreateRoomResponse, { status: 400 });
    }
    const now = Date.now();
    const seed = crypto.getRandomValues(new Uint32Array(1))[0];
    const r = newDoc({ params: req.params, topicsText: req.topicsText, seed, now, id: roomId });
    if (!r.ok) return Response.json({ ok: false, message: r.message } satisfies CreateRoomResponse, { status: 400 });
    const core: Core = {
      doc: r.doc,
      controlKey: random(8),
      screenKey: random(10),
      seats: Array.from({ length: MAX_SEATS }, (_, i) => ({ seat: i + 1, token: random(12), device: null })),
      writer: null,
      build: this.build,
      colo: await whereAmI(),
      restored: false,
    };
    this.writeLog(core.doc);
    core.doc = { ...core.doc, log: [] };
    this.core = core;
    await this.ctx.storage.put('core', core);
    const n = core.doc.state.params.judgeCount;
    return Response.json({
      ok: true,
      roomId,
      controlKey: core.controlKey,
      screenKey: core.screenKey,
      seats: core.seats.slice(0, n).map(({ seat, token }) => ({ seat, token })),
      warnings: r.warnings,
      colo: core.colo,
    } satisfies CreateRoomResponse);
  }

  private openSocket(url: URL): Response {
    const pair = new WebSocketPair();
    const [client, ws] = Object.values(pair);
    const q = url.searchParams;
    const role = q.get('role') as Role;
    const device = (q.get('device') ?? '').slice(0, 40) || 'anon';
    const c = this.core;

    const refuse = (code: Extract<ServerMsg, { t: 'bye' }>['code'], message: string) => {
      ws.accept();
      ws.send(JSON.stringify({ t: 'bye', code, message } satisfies ServerMsg));
      ws.close(4000, code);
      return new Response(null, { status: 101, webSocket: client });
    };

    if (!c) return refuse('no-room', '房间不存在：房间号不对，或者房间已经关闭');

    let att: Att;
    if (role === 'control') {
      if (q.get('key') !== c.controlKey) return refuse('bad-key', '主控口令不对');
      // 输入口令进入（take=1）就接管；自动重连和刷新恢复只在没人拿着、或者本来就是自己时才拿（spec §10.1、S40）
      if (q.get('take') === '1' || c.writer === null || c.writer === device) c.writer = device;
      att = { role, device };
    } else if (role === 'screen') {
      if (q.get('key') !== c.screenKey && q.get('key') !== c.controlKey) return refuse('bad-key', '大屏口令不对');
      att = { role, device };
    } else if (role === 'judge') {
      const n = Number(q.get('seat'));
      const seat = c.seats.find((s) => s.seat === n);
      if (!seat || q.get('token') !== seat.token) return refuse('bad-key', '座位链接不对，请找主控要正确的链接');
      if (n > c.doc.state.params.judgeCount) return refuse('bad-request', `本场只有 ${c.doc.state.params.judgeCount} 位评委，没有 ${n} 号座位`);
      // spec §10.2：座位由第一台打开的设备绑定
      if (seat.device && seat.device !== device) {
        return refuse('seat-taken', `${n} 号座位已经在另一台手机上打开了。如果要换手机，请主控重置这个座位`);
      }
      seat.device = device;
      att = { role, device, seat: n };
    } else {
      return refuse('bad-request', '连接参数不对');
    }

    this.ctx.acceptWebSocket(ws, [att.role, att.seat ? `seat:${att.seat}` : 'none']);
    ws.serializeAttachment(att);
    const hello: ServerMsg = {
      t: 'hello',
      s: Date.now(),
      role: att.role,
      roomId: c.doc.id,
      colo: c.colo,
      ...(att.role === 'control' ? { canControl: c.writer === att.device, restored: c.restored, screenKey: c.screenKey } : {}),
      ...(att.seat ? { seat: att.seat } : {}),
    };
    this.send(ws, hello);
    this.sendFull(ws, att);

    if (att.role === 'control') this.notifyControl();
    if (att.seat) this.ctx.waitUntil(this.setOnline(att.seat, true));
    else this.ctx.waitUntil(this.ctx.storage.put('core', c));
    return new Response(null, { status: 101, webSocket: client });
  }

  /* ================================================================== 消息 */

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    const c = this.core;
    if (!c || typeof raw !== 'string' || raw.length > MAX_MESSAGE) return;
    let m: ClientMsg;
    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }
    const att = ws.deserializeAttachment() as Att;
    const writer = att.role === 'control' && c.writer === att.device;
    const reply = (id: number, ok: boolean, extra: { reason?: string; message?: string; warnings?: string[] } = {}) =>
      this.send(ws, { t: 'result', id, ok, ...extra });
    const readOnly = (id: number) => reply(id, false, { reason: 'read-only', message: '这台设备现在是只读的：操作权在另一台设备上，要操作请先「接管」' });

    switch (m.t) {
      case 'ping':
        return this.send(ws, { t: 'pong', c: m.c, s: Date.now() });
      case 'sync':
        return this.sendFull(ws, att);

      case 'intent': {
        if (!writer) return readOnly(m.id);
        const r = await this.apply(m.event);
        if (r.ok && m.event.type === 'resume' && c.restored) {
          c.restored = false;
          await this.ctx.storage.put('core', c);
        }
        return reply(m.id, r.ok, { reason: r.reason, message: r.message, warnings: r.warnings });
      }

      case 'roster': {
        if (!writer) return readOnly(m.id);
        const roster = sanitizeRoster(m.roster, c.doc.state.params.judgeCount);
        const doc = setRoster(c.doc, roster, Date.now());
        await this.commit(doc, [], true);
        return reply(m.id, true);
      }

      case 'takeover': {
        if (att.role !== 'control') return reply(m.id, false, { reason: 'role', message: '只有主控台能接管' });
        c.writer = att.device;
        await this.ctx.storage.put('core', c);
        this.notifyControl();
        return reply(m.id, true);
      }

      case 'resetSeat': {
        if (!writer) return readOnly(m.id);
        const seat = c.seats.find((s) => s.seat === m.seat);
        if (!seat) return reply(m.id, false, { reason: 'no-seat', message: `没有 ${m.seat} 号座位` });
        seat.device = null;
        for (const s of this.ctx.getWebSockets(`seat:${m.seat}`)) {
          this.send(s, { t: 'bye', code: 'seat-reset', message: '主控重置了这个座位' });
          try {
            s.close(4001, 'reset');
          } catch {
            /* 已经关了 */
          }
        }
        await this.setOnline(m.seat, false);
        return reply(m.id, true);
      }

      case 'vote': {
        if (att.role !== 'judge' || !att.seat) return reply(m.id, false, { reason: 'role', message: '只有评委能投票' });
        const voteId = String(m.voteId).slice(0, 64);
        // 同一个 voteId 重发（网络重试）：原样回第一次的结果——算上了就是成功，当时被拒绝就还是那个原因
        const prev = c.votes?.[voteId];
        if (prev) return reply(m.id, prev.ok, { reason: prev.ok ? 'duplicate' : prev.reason, message: prev.message });
        const r = await this.apply({ type: 'vote', seat: att.seat, voteId });
        const votes = (c.votes ??= {});
        votes[voteId] = r.ok ? { ok: true } : { ok: false, reason: r.reason, message: r.message };
        const keys = Object.keys(votes);
        if (keys.length > 1000) for (const k of keys.slice(0, keys.length - 1000)) delete votes[k];
        await this.ctx.storage.put('core', c);
        return reply(m.id, r.ok, { reason: r.reason, message: r.message });
      }
    }
  }

  async webSocketClose(ws: WebSocket, code: number) {
    const att = ws.deserializeAttachment() as Att | null;
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code, 'bye');
    } catch {
      /* 已经关了 */
    }
    if (att?.seat) {
      const still = this.ctx.getWebSockets(`seat:${att.seat}`).some((s) => s !== ws && s.readyState === WebSocket.OPEN);
      if (!still) await this.setOnline(att.seat, false);
    }
  }

  async webSocketError(ws: WebSocket) {
    await this.webSocketClose(ws, 1006);
  }

  /** 到点了（spec §11）：把状态推进到现在，有事发生就广播。 */
  async alarm() {
    const c = this.core;
    if (!c) return;
    const before = c.doc.state.phase;
    const { doc, result } = dispatch(c.doc, { type: 'tick' }, Date.now());
    if (result.emitted.length || doc.state.phase !== before) await this.commit(doc, result.emitted, false);
    else {
      c.doc = { ...doc, log: [] };
      await this.ctx.storage.put('core', c);
      await this.schedule();
    }
  }

  /* ================================================================== 改状态 */

  private async apply(event: HostEvent) {
    const c = this.core!;
    const { doc, result } = dispatch(c.doc, event, Date.now());
    await this.commit(doc, result.emitted, false);
    return result;
  }

  private async setOnline(seat: number, online: boolean) {
    const c = this.core;
    if (!c) return;
    const j = c.doc.state.judges.find((x) => x.seat === seat);
    if (j && j.online !== online) {
      const { doc, result } = dispatch(c.doc, { type: 'setOnline', seat, online } as Event, Date.now());
      await this.commit(doc, result.emitted, false);
    } else {
      await this.ctx.storage.put('core', c);
      this.broadcastSeats();
    }
  }

  /** 落盘、追加日志、广播、重设闹钟。rosterChanged = 名单或立场字变了，要把它们一起推出去。 */
  private async commit(doc: RoomDoc, emitted: Emitted[], rosterChanged: boolean) {
    const c = this.core!;
    const fresh = this.writeLog(doc);
    const stancesChanged = doc.stances !== c.doc.stances;
    c.doc = { ...doc, log: [] };
    await this.ctx.storage.put('core', c);
    this.broadcast(emitted, fresh, rosterChanged || stancesChanged);
    this.broadcastSeats();
    await this.schedule();
  }

  /** 把 doc.log 里新追加的条目写进 SQLite，返回它们。 */
  private writeLog(doc: RoomDoc): LogEntry[] {
    for (const e of doc.log) {
      this.ctx.storage.sql.exec('INSERT OR REPLACE INTO log (seq, t, type, payload) VALUES (?, ?, ?, ?)', e.seq, e.serverTime, e.type, JSON.stringify(e.payload));
    }
    return doc.log;
  }

  private async schedule() {
    const d = nextDeadline(this.core!.doc.state);
    if (d === null) await this.ctx.storage.deleteAlarm();
    else await this.ctx.storage.setAlarm(Math.max(Date.now(), Math.ceil(d)));
  }

  /* ================================================================== 推送 */

  private send(ws: WebSocket, m: ServerMsg) {
    try {
      ws.send(JSON.stringify(m));
    } catch {
      /* 断了，close 回调会处理 */
    }
  }

  private judgeView(seat: number): JudgeView {
    const c = this.core!;
    const s = c.doc.state;
    return {
      seat,
      name: c.doc.roster.judges[seat - 1]?.name ?? `评委 ${seat}`,
      state: publicState(s),
      stance: (s.topic && c.doc.stances[s.topic.id]) || null,
    };
  }

  private seatStatus(withToken: boolean): SeatStatus[] {
    const c = this.core!;
    const n = c.doc.state.params.judgeCount;
    return c.seats.slice(0, n).map((s) => ({
      seat: s.seat,
      bound: !!s.device,
      online: this.ctx.getWebSockets(`seat:${s.seat}`).some((w) => w.readyState === WebSocket.OPEN),
      ...(withToken ? { token: s.token } : {}),
    }));
  }

  private recentEvents(): Emitted[] {
    const since = Date.now() - RECENT_MS;
    const rows = this.ctx.storage.sql
      .exec<{ t: number; type: string; payload: string }>(
        "SELECT t, type, payload FROM log WHERE t >= ? AND type NOT IN ('intent', 'roster', 'roomCreated') ORDER BY seq",
        since,
      )
      .toArray();
    return rows.map((r) => ({ type: r.type, at: r.t, ...JSON.parse(r.payload) }));
  }

  /** 重连即全量（spec §11）。 */
  private sendFull(ws: WebSocket, att: Att) {
    const c = this.core!;
    const s = Date.now();
    const events = this.recentEvents();
    if (att.role === 'judge') {
      this.send(ws, { t: 'judge', s, view: this.judgeView(att.seat!), events });
      return;
    }
    const state = att.role === 'control' ? c.doc.state : publicState(c.doc.state);
    this.send(ws, { t: 'feed', s, full: true, state, events, roster: c.doc.roster, stances: c.doc.stances });
    if (att.role === 'control') {
      // 完整日志：分批发，每批不超过 1000 条
      const rows = this.ctx.storage.sql
        .exec<{ seq: number; t: number; type: string; payload: string }>('SELECT seq, t, type, payload FROM log ORDER BY seq')
        .toArray();
      const all: LogEntry[] = rows.map((r) => ({ seq: r.seq, serverTime: r.t, type: r.type, payload: JSON.parse(r.payload) }));
      for (let i = 0; i < all.length || i === 0; i += 1000) {
        this.send(ws, { t: 'log', full: i === 0, entries: all.slice(i, i + 1000) });
      }
      this.send(ws, { t: 'seats', seats: this.seatStatus(true) });
      this.send(ws, { t: 'control', canControl: c.writer === att.device });
    }
  }

  private broadcast(events: Emitted[], fresh: LogEntry[], withRoster: boolean) {
    const c = this.core!;
    const s = Date.now();
    const roster = withRoster ? { roster: c.doc.roster, stances: c.doc.stances } : {};
    const forControl = JSON.stringify({ t: 'feed', s, full: false, state: c.doc.state, events, ...roster } satisfies ServerMsg);
    const forScreen = JSON.stringify({ t: 'feed', s, full: false, state: publicState(c.doc.state), events, ...roster } satisfies ServerMsg);
    const log = fresh.length ? JSON.stringify({ t: 'log', full: false, entries: fresh } satisfies ServerMsg) : null;
    for (const ws of this.ctx.getWebSockets('control')) {
      try {
        ws.send(forControl);
        if (log) ws.send(log);
      } catch {
        /* ignore */
      }
    }
    for (const ws of this.ctx.getWebSockets('screen')) {
      try {
        ws.send(forScreen);
      } catch {
        /* ignore */
      }
    }
    for (const ws of this.ctx.getWebSockets('judge')) {
      const att = ws.deserializeAttachment() as Att;
      if (att.seat) this.send(ws, { t: 'judge', s, view: this.judgeView(att.seat), events });
    }
  }

  private broadcastSeats() {
    const msg = JSON.stringify({ t: 'seats', seats: this.seatStatus(true) } satisfies ServerMsg);
    for (const ws of this.ctx.getWebSockets('control')) {
      try {
        ws.send(msg);
      } catch {
        /* ignore */
      }
    }
  }

  /** 操作权变了：告诉每个主控台自己现在有没有操作权。 */
  private notifyControl() {
    const c = this.core!;
    for (const ws of this.ctx.getWebSockets('control')) {
      const att = ws.deserializeAttachment() as Att;
      this.send(ws, { t: 'control', canControl: c.writer === att.device });
    }
  }
}

/** 名单：人数对齐评委人数，名字限长，照片限大小（data URL）。 */
function sanitizeRoster(r: Roster, judgeCount: number): Roster {
  const person = (p: { name?: string; photo?: string } | undefined, fallback: string) => ({
    name: String(p?.name ?? '').trim().slice(0, 40) || fallback,
    ...(typeof p?.photo === 'string' && p.photo.startsWith('data:image/') && p.photo.length < 150_000 ? { photo: p.photo } : {}),
  });
  const title = String(r?.title ?? '').trim().slice(0, 30);
  return {
    ...(title ? { title } : {}),
    pro: person(r?.pro, '正方'),
    con: person(r?.con, '反方'),
    judges: Array.from({ length: judgeCount }, (_, i) => person(r?.judges?.[i], `评委 ${i + 1}`)),
  };
}

/** 这个 Durable Object 实际在哪个机房：从里面请求 /cdn-cgi/trace（不是官方接口，是实测办法，方案 2.5）。 */
async function whereAmI(): Promise<string> {
  try {
    const text = await (await fetch('https://www.cloudflare.com/cdn-cgi/trace')).text();
    return /^colo=(\w+)/m.exec(text)?.[1] ?? '?';
  } catch {
    return '?';
  }
}
