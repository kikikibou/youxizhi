/**
 * 一个房间 = 一个 Durable Object（spec §11：服务器说了算）。
 *
 * - 状态：规则引擎的状态 + 名单 + 立场字（RoomDoc），加上口令、座位绑定、谁拿着操作权。存在 storage 的 'core' 里，每个事件后落盘。
 * - 日志（spec §12）：只追加，存在 SQLite 的 log 表里，不放内存。
 * - 计时：一个 alarm，设在引擎的 nextDeadline；到点喂 tick（spec §11 到点触发）。
 * - 连接：WebSocket Hibernation。主控台（凭主控口令）、大屏（凭大屏口令）、评委（凭座位 token，第一台手机绑定）、
 *   观众（凭观众口令，开了观众投票的房间才收；方案第 11 节）。
 * - 观众投票：谁准备了、谁投了，按「第几道开始的题」记在 SQLite 的 aud 表里；人数到了比例就喂给引擎一张观众票。
 * - 观众选题（方案第 12.1 节）：点赞记在 likes 表（抽题时把赞数填进事件）；三选一的票记在 pvote 表（按轮）；
 *   投稿记在 subs 表，主控台审过才进题库。三选一到点（引擎发 pickClosed）由服务器马上报票数定题。
 * - 重启：部署新版本后第一次唤醒时，正在走的比赛补一个暂停，并提示主控（spec §11）。休眠唤醒不算重启。
 */

import { DurableObject } from 'cloudflare:workers';
import {
  advance,
  audienceAny,
  audienceCountsIn,
  audienceMode,
  audienceNeeds,
  nextDeadline,
  type Emitted,
  type Event,
  type Likes,
  type State,
} from '../../src/srcx/engine/index.ts';
import { dispatch, newDoc, setRoster, type LogEntry, type RoomDoc, type Roster } from '../../src/srcx/room/doc.ts';
import {
  publicState,
  type AudienceFeat,
  type AudienceLive,
  type AudienceMe,
  type AudienceView,
  type PickView,
  type PoolItem,
  type Submission,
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
/** 一个房间最多连多少台观众手机（Durable Object 的 WebSocket 上限远高于此，这里是给广播量留余地） */
const MAX_AUDIENCE = 1500;
/** 观众实况最多每 250 毫秒推一次 */
const AUD_EVERY = 250;
/** 观众手机每 2 秒最多发几条（准备、投票、同步、心跳都算） */
const AUD_RATE = 10;
/** 赞数最多每秒推一次 */
const LIKES_EVERY = 1000;
/** 投稿：题目最多 40 字，立场各 10 字（站主 2026-12-03）；同一台手机两条之间至少隔 5 秒；待审最多 300 条 */
const SUB_TEXT = 40;
const SUB_STANCE = 10;
const SUB_GAP = 5000;
const SUB_QUEUE = 300;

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
  /** 观众链接的口令（开了观众投票才用得上；旧房间第一次用到时补上） */
  audKey?: string;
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
  private audTimer: ReturnType<typeof setTimeout> | null = null;
  private audLast = 0;
  /** 观众手机的发消息频率（内存里，休眠后清零无所谓） */
  private audRate = new Map<WebSocket, { from: number; n: number }>();
  private likesTimer: ReturnType<typeof setTimeout> | null = null;
  private likesLast = 0;
  /** 上次推给观众的题库是哪一版（休眠后清空：下次有变化时重推一次，无所谓） */
  private poolSent: number | null = null;
  /** 正在替三选一定题（防止 commit 里又触发一次） */
  private resolving = false;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS log (seq INTEGER PRIMARY KEY, t INTEGER, type TEXT, payload TEXT)');
      // 观众：seq = 第几道开始的题；kind = ready（准备了）/ vote（投了）
      ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS aud (seq INTEGER, device TEXT, kind TEXT, t INTEGER, PRIMARY KEY (seq, device, kind))');
      // 观众选题：点赞（题用掉了就删）、三选一（按轮）、投稿（status：pending / approved / next / rejected）
      ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS likes (device TEXT, topic TEXT, t INTEGER, PRIMARY KEY (device, topic))');
      ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS pvote (round INTEGER, device TEXT, topic TEXT, t INTEGER, PRIMARY KEY (round, device))');
      ctx.storage.sql.exec(
        'CREATE TABLE IF NOT EXISTS subs (sid INTEGER PRIMARY KEY AUTOINCREMENT, device TEXT, text TEXT, pro TEXT, con TEXT, t INTEGER, status TEXT, topic TEXT)',
      );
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
      audKey: random(6),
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
    } else if (role === 'audience') {
      if (!audienceAny(c.doc.state.params)) return refuse('no-audience', '这场比赛没有开观众功能');
      if (q.get('a') !== this.audKey()) return refuse('bad-key', '观众链接不对：请重新扫大屏上的二维码');
      if (this.ctx.getWebSockets('audience').length >= MAX_AUDIENCE) return refuse('busy', '现在连进来的观众太多了，请稍后再试');
      att = { role, device };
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
    if (att.role === 'audience') this.audDirty();
    if (att.seat) this.ctx.waitUntil(this.setOnline(att.seat, true));
    else if (att.role !== 'audience') this.ctx.waitUntil(this.ctx.storage.put('core', c));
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
    if (att.role === 'audience' && !this.allow(ws)) {
      if ('id' in m && typeof m.id === 'number') this.send(ws, { t: 'result', id: m.id, ok: false, reason: 'slow', message: '按得太快了，等一下再按' });
      return;
    }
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
        // 观众投稿只能从投稿列表审（sub），不能直接加
        if (m.event.type === 'addTopic') return reply(m.id, false, { reason: 'bad-request', message: '观众投稿请在投稿列表里审' });
        // 准备投票的人数、点赞、三选一的票数由服务器填（主控台发来的不算）
        const r = await this.apply(this.fill(m.event));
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

      case 'ready':
        if (att.role !== 'audience') return reply(m.id, false, { reason: 'role', message: '只有观众能按「准备投票」' });
        return this.audReady(ws, att, m.id);

      case 'avote':
        if (att.role !== 'audience') return reply(m.id, false, { reason: 'role', message: '只有观众能投观众票' });
        return this.audVote(ws, att, m.id);

      case 'like':
        if (att.role !== 'audience') return reply(m.id, false, { reason: 'role', message: '只有观众能点赞' });
        return this.like(ws, att, m.id, String(m.topic ?? '').slice(0, 20), m.on !== false);

      case 'pick':
        if (att.role !== 'audience') return reply(m.id, false, { reason: 'role', message: '只有观众能投选题票' });
        return this.pickVote(ws, att, m.id, String(m.topic ?? '').slice(0, 20));

      case 'submit':
        if (att.role !== 'audience') return reply(m.id, false, { reason: 'role', message: '只有观众能投稿' });
        return this.submit(ws, att, m.id, m.text, m.pro, m.con);

      case 'sub':
        if (!writer) return readOnly(m.id);
        return this.moderate(m.id, Number(m.sid), m.act, reply);
    }
  }

  /* ================================================================== 观众选题（方案第 12.1 节） */

  /** 主控台的意图：服务器知道的数（准备的人数、赞数、三选一的票数）由服务器填，主控台发来的不算 */
  private fill(e: HostEvent): HostEvent {
    const s = this.core!.doc.state;
    const p = s.params;
    const likes = p.topicLikes ? this.likeCounts(s) : undefined;
    switch (e.type) {
      case 'startTopic':
        return { type: 'startTopic', audienceReady: audienceMode(p) ? this.audCount(this.nextSeq(s), 'ready') : undefined };
      case 'startMatch':
      case 'next':
      case 'redraw':
        return { type: e.type, likes };
      case 'skip':
        return { type: 'skip', side: e.side, likes };
      case 'pickTopic':
        return { type: 'pickTopic', tally: s.pick ? this.pickCounts(s.pick.round) : {}, likes };
      default:
        return e;
    }
  }

  /** 题库里每道题的赞（只算还在题库里的，没赞的不列） */
  private likeCounts(s: State): Likes {
    const inPool = new Set(s.pool.map((t) => t.id));
    const out: Likes = {};
    for (const r of this.ctx.storage.sql.exec<{ topic: string; n: number }>('SELECT topic, COUNT(*) AS n FROM likes GROUP BY topic')) {
      if (inPool.has(r.topic)) out[r.topic] = r.n;
    }
    return out;
  }

  private myLikes(device: string, s: State): string[] {
    const inPool = new Set(s.pool.map((t) => t.id));
    return this.ctx.storage.sql
      .exec<{ topic: string }>('SELECT topic FROM likes WHERE device = ? ORDER BY t', device)
      .toArray()
      .map((r) => r.topic)
      .filter((t) => inPool.has(t));
  }

  private pickCounts(round: number): Record<string, number> {
    const out: Record<string, number> = {};
    for (const r of this.ctx.storage.sql.exec<{ topic: string; n: number }>('SELECT topic, COUNT(*) AS n FROM pvote WHERE round = ? GROUP BY topic', round)) {
      out[r.topic] = r.n;
    }
    return out;
  }

  private mySubs(device: string): Submission[] {
    return this.ctx.storage.sql
      .exec<{ sid: number; text: string; pro: string; con: string; status: string; t: number; topic: string | null }>(
        'SELECT sid, text, pro, con, status, t, topic FROM subs WHERE device = ? ORDER BY sid',
        device,
      )
      .toArray()
      .map(subOf);
  }

  /** 主控台的投稿列表：待审的在前（先来的在上），再是审过的（新的在上），最多 200 条 */
  private allSubs(): Submission[] {
    const rows = this.ctx.storage.sql
      .exec<{ sid: number; text: string; pro: string; con: string; status: string; t: number; topic: string | null }>(
        "SELECT sid, text, pro, con, status, t, topic FROM subs ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, CASE status WHEN 'pending' THEN sid ELSE -sid END LIMIT 200",
      )
      .toArray();
    return rows.map(subOf);
  }

  private pendingCount(): number {
    return this.ctx.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM subs WHERE status = 'pending'").one().n;
  }

  private like(ws: WebSocket, att: Att, id: number, topic: string, on: boolean) {
    const s = advance(this.core!.doc.state, Date.now()).state;
    const p = s.params;
    const fail = (reason: string, message: string) => {
      this.audSendOne(ws, att);
      this.send(ws, { t: 'result', id, ok: false, reason, message });
    };
    if (!p.topicLikes) return fail('off', '这场没有开题库点赞');
    if (s.phase === 'WON' || s.phase === 'LOST') return fail('ended', '比赛已经结束了');
    if (on) {
      if (!s.pool.some((t) => t.id === topic)) return fail('gone', '这道题已经不在题库里了');
      const mine = this.myLikes(att.device, s);
      if (mine.includes(topic)) return fail('already', '已经点过了');
      if (mine.length >= p.likesPerPerson) return fail('max', `每人同时最多点 ${p.likesPerPerson} 道：先取消一道再点`);
      this.ctx.storage.sql.exec('INSERT OR IGNORE INTO likes (device, topic, t) VALUES (?, ?, ?)', att.device, topic, Date.now());
    } else {
      this.ctx.storage.sql.exec('DELETE FROM likes WHERE device = ? AND topic = ?', att.device, topic);
    }
    this.likesDirty();
    this.audSendOne(ws, att);
    this.send(ws, { t: 'result', id, ok: true });
  }

  private pickVote(ws: WebSocket, att: Att, id: number, topic: string) {
    const now = Date.now();
    const s = advance(this.core!.doc.state, now).state;
    const p = s.params;
    const fail = (reason: string, message: string) => {
      this.audSendOne(ws, att);
      this.send(ws, { t: 'result', id, ok: false, reason, message });
    };
    if (!p.topicPick) return fail('off', '这场没有开三选一');
    const pk = s.phase === 'DRAW' ? s.pick : null;
    if (!pk) return fail('window', '现在没有在选题');
    if (pk.closed || pk.winner) return fail('closed', '这一轮已经截止了');
    if (!pk.cands.some((t) => t.id === topic)) return fail('gone', '这道不是这一轮的备选');
    this.ctx.storage.sql.exec('INSERT OR REPLACE INTO pvote (round, device, topic, t) VALUES (?, ?, ?, ?)', pk.round, att.device, topic, now);
    // 开了观众判决：投了选题票就算「准备投票」（站主 2026-12-03）
    if (audienceMode(p)) this.ctx.storage.sql.exec('INSERT OR IGNORE INTO aud (seq, device, kind, t) VALUES (?, ?, ?, ?)', this.nextSeq(s), att.device, 'ready', now);
    this.audDirty();
    this.audSendOne(ws, att);
    this.send(ws, { t: 'result', id, ok: true });
  }

  private submit(ws: WebSocket, att: Att, id: number, rawText: unknown, rawPro: unknown, rawCon: unknown) {
    const now = Date.now();
    const s = this.core!.doc.state;
    const p = s.params;
    const fail = (reason: string, message: string) => {
      this.audSendOne(ws, att);
      this.send(ws, { t: 'result', id, ok: false, reason, message });
    };
    if (!p.topicSubmit) return fail('off', '这场没有开观众投稿');
    if (s.phase === 'WON' || s.phase === 'LOST') return fail('ended', '比赛已经结束了');
    const text = cleanText(rawText);
    const pro = cleanText(rawPro);
    const con = cleanText(rawCon);
    if (!text) return fail('empty', '题目不能是空的');
    if (Array.from(text).length > SUB_TEXT) return fail('long', `题目最多 ${SUB_TEXT} 个字`);
    if (Array.from(pro).length > SUB_STANCE || Array.from(con).length > SUB_STANCE) return fail('long', `立场最多 ${SUB_STANCE} 个字`);
    const mine = this.ctx.storage.sql.exec<{ n: number; last: number | null }>('SELECT COUNT(*) AS n, MAX(t) AS last FROM subs WHERE device = ?', att.device).one();
    if (mine.n >= p.submitsPerPerson) return fail('max', `每人每场最多投 ${p.submitsPerPerson} 条`);
    if (mine.last && now - mine.last < SUB_GAP) return fail('slow', '投得太快了，等几秒再投');
    if (this.pendingCount() >= SUB_QUEUE) return fail('busy', '待审的稿太多了，等主持人审完一些再投');
    const dup = this.ctx.storage.sql.exec('SELECT 1 FROM subs WHERE text = ? AND status != ? LIMIT 1', text, 'rejected').toArray().length > 0;
    if (dup || s.pool.some((t) => t.text === text) || s.topic?.text === text) return fail('dup', '已经有这道题了');
    this.ctx.storage.sql.exec(
      'INSERT INTO subs (device, text, pro, con, t, status, topic) VALUES (?, ?, ?, ?, ?, ?, NULL)',
      att.device,
      text,
      pro,
      con,
      now,
      'pending',
    );
    this.subsChanged(null);
    this.audSendOne(ws, att);
    this.send(ws, { t: 'result', id, ok: true });
  }

  /** 主控台审稿：approve 进题库；next 进题库并且下一题用它；reject 不通过 */
  private async moderate(id: number, sid: number, act: string, reply: (id: number, ok: boolean, extra?: { reason?: string; message?: string }) => void) {
    const row = this.ctx.storage.sql
      .exec<{ sid: number; device: string; text: string; pro: string; con: string; status: string }>('SELECT sid, device, text, pro, con, status FROM subs WHERE sid = ?', sid)
      .toArray()[0];
    if (!row) return reply(id, false, { reason: 'no-sub', message: '没有这条投稿' });
    if (act !== 'approve' && act !== 'next' && act !== 'reject') return reply(id, false, { reason: 'bad-request', message: '审稿的操作不对' });
    if (row.status === 'approved' || row.status === 'next') return reply(id, false, { reason: 'done', message: '这条已经进题库了' });
    if (act === 'reject') {
      this.ctx.storage.sql.exec("UPDATE subs SET status = 'rejected' WHERE sid = ?", sid);
      const c = this.core!;
      const fresh = this.writeLog(appendEntry(c.doc, Date.now(), 'subReject', { sid, text: row.text }));
      await this.ctx.storage.put('core', c);
      this.broadcastLog(fresh);
      this.subsChanged(row.device);
      return reply(id, true);
    }
    const stance: [string, string] | undefined = row.pro || row.con ? [row.pro, row.con] : undefined;
    const r = await this.apply({ type: 'addTopic', text: row.text, audience: true, next: act === 'next', ...(stance ? { stance } : {}) });
    if (!r.ok) return reply(id, false, { reason: r.reason, message: r.message });
    const topic = String(r.emitted.find((e) => e.type === 'topicAdded')?.topicId ?? '');
    this.ctx.storage.sql.exec('UPDATE subs SET status = ?, topic = ? WHERE sid = ?', act === 'next' ? 'next' : 'approved', topic, sid);
    this.subsChanged(row.device);
    return reply(id, true);
  }

  /** 投稿列表变了：推给主控台；device = 那条稿的作者（推它自己的状态） */
  private subsChanged(device: string | null) {
    const msg = JSON.stringify({ t: 'subs', items: this.allSubs() } satisfies ServerMsg);
    for (const ws of this.ctx.getWebSockets('control')) {
      try {
        ws.send(msg);
      } catch {
        /* ignore */
      }
    }
    if (device) {
      for (const ws of this.ctx.getWebSockets('audience')) {
        const att = ws.deserializeAttachment() as Att;
        if (att.device === device) this.audSendOne(ws, att);
      }
    }
    this.audDirty();
  }

  /** 赞数有变化：最多每秒推一次（给观众和主控台） */
  private likesDirty() {
    if (this.likesTimer) return;
    const wait = Math.max(0, this.likesLast + LIKES_EVERY - Date.now());
    this.likesTimer = setTimeout(() => {
      this.likesTimer = null;
      this.likesLast = Date.now();
      const c = this.core;
      if (!c || !c.doc.state.params.topicLikes) return;
      const msg = JSON.stringify({ t: 'likes', likes: this.likeCounts(c.doc.state) } satisfies ServerMsg);
      for (const ws of [...this.ctx.getWebSockets('control'), ...this.ctx.getWebSockets('audience')]) {
        try {
          ws.send(msg);
        } catch {
          /* ignore */
        }
      }
    }, wait);
  }

  /** 观众手机上的题库（剩下的题 + 立场字） */
  private poolItems(s: State): PoolItem[] {
    const st = this.core!.doc.stances;
    return s.pool.map((t) => {
      const x = st[t.id];
      return { id: t.id, text: t.text, ...(x?.[0] ? { pro: x[0] } : {}), ...(x?.[1] ? { con: x[1] } : {}), ...(t.audience ? { aud: true as const } : {}) };
    });
  }

  /** 题库的版本号：题号和立场字一起算个指纹（服务器重启也一样） */
  private poolRev(s: State): number {
    const st = this.core!.doc.stances;
    return hash(s.pool.map((t) => `${t.id}:${t.text}:${st[t.id]?.join('/') ?? ''}`).join('\n'));
  }

  /** 题库变了：推给观众（开了点赞的房间才推） */
  private poolMaybeChanged() {
    const c = this.core!;
    const s = c.doc.state;
    if (!s.params.topicLikes) return;
    const rev = this.poolRev(s);
    if (rev === this.poolSent) return;
    this.poolSent = rev;
    const msg = JSON.stringify({ t: 'pool', rev, topics: this.poolItems(s) } satisfies ServerMsg);
    for (const ws of this.ctx.getWebSockets('audience')) {
      try {
        ws.send(msg);
      } catch {
        /* ignore */
      }
    }
  }

  /** 引擎发出的事件之后：题用掉了赞就作废；题库换了赞全清；三选一到点了马上报票数定题 */
  private async afterCommit(emitted: Emitted[]) {
    const c = this.core!;
    let likes = false;
    for (const e of emitted) {
      if (e.type === 'pool') {
        this.ctx.storage.sql.exec('DELETE FROM likes');
        likes = true;
      } else if (e.type === 'draw' && e.topicId) {
        this.ctx.storage.sql.exec('DELETE FROM likes WHERE topic = ?', String(e.topicId));
        likes = true;
      }
    }
    if (likes && c.doc.state.params.topicLikes) this.likesDirty();
    this.poolMaybeChanged();
    const s = c.doc.state;
    if (!this.resolving && s.phase === 'DRAW' && s.pick && s.pick.closed && !s.pick.winner) {
      this.resolving = true;
      try {
        await this.apply(this.fill({ type: 'pickTopic' }));
      } finally {
        this.resolving = false;
      }
    }
  }

  /* ================================================================== 观众投票（方案第 11 节） */

  private audKey(): string {
    const c = this.core!;
    if (!c.audKey) {
      c.audKey = random(6);
      this.ctx.waitUntil(this.ctx.storage.put('core', c));
    }
    return c.audKey;
  }

  /** 下一道要开始的题的编号（题与题之间的「准备投票」记在它名下） */
  private nextSeq(s: State): number {
    return (s.topicSeq ?? 0) + 1;
  }

  private audCount(seq: number, kind: 'ready' | 'vote'): number {
    return this.ctx.storage.sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM aud WHERE seq = ? AND kind = ?', seq, kind).one().n;
  }

  private audHas(seq: number, device: string, kind: 'ready' | 'vote'): boolean {
    return this.ctx.storage.sql.exec('SELECT 1 FROM aud WHERE seq = ? AND device = ? AND kind = ?', seq, device, kind).toArray().length > 0;
  }

  /** 每台观众手机 2 秒内最多 AUD_RATE 条 */
  private allow(ws: WebSocket): boolean {
    const now = Date.now();
    const r = this.audRate.get(ws);
    if (!r || now - r.from > 2000) {
      this.audRate.set(ws, { from: now, n: 1 });
      return true;
    }
    r.n += 1;
    return r.n <= AUD_RATE;
  }

  /** 现在的实况。state 用推进到「现在」的那份（引信可能刚烧完、还没等到闹钟） */
  private audLive(s: State): AudienceLive | null {
    const p = s.params;
    if (!audienceAny(p)) return null;
    const online = this.ctx.getWebSockets('audience').filter((w) => w.readyState === WebSocket.OPEN).length;
    const key = this.audKey();
    const feat: AudienceFeat = { judge: audienceMode(p), likes: !!p.topicLikes, pick: !!p.topicPick, submit: !!p.topicSubmit };
    const pk = s.phase === 'DRAW' && s.pick ? s.pick : null;
    const pick = pk
      ? { round: pk.round, counts: this.pickCounts(pk.round), voters: this.ctx.storage.sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM pvote WHERE round = ?', pk.round).one().n }
      : null;
    const pending = p.topicSubmit ? this.pendingCount() : 0;
    const more = { feat, pick, pending };
    if ((s.phase === 'PLAY' || s.phase === 'BONUS') && s.aud) {
      const a = s.aud;
      return {
        ...more,
        key,
        win: 'topic',
        seq: a.seq,
        ready: a.ready,
        voters: this.audCount(a.seq, 'vote'),
        awarded: a.awarded,
        counted: a.counted,
        on: a.on,
        needs: audienceNeeds(p, a.ready),
        online,
      };
    }
    if (s.phase === 'WON' || s.phase === 'LOST') {
      const a = s.aud;
      return {
        ...more,
        key,
        win: 'closed',
        seq: s.topicSeq ?? 0,
        ready: a?.ready ?? 0,
        voters: a ? this.audCount(a.seq, 'vote') : 0,
        awarded: a?.awarded ?? 0,
        counted: a?.counted ?? 0,
        on: a?.on ?? null,
        needs: [],
        online,
      };
    }
    const seq = this.nextSeq(s);
    const ready = this.audCount(seq, 'ready');
    return { ...more, key, win: 'ready', seq, ready, voters: 0, awarded: 0, counted: 0, on: null, needs: audienceNeeds(p, ready), online };
  }

  private audView(s: State, live: AudienceLive): AudienceView {
    const c = this.core!;
    const p = s.params;
    const { key: _key, pending: _pending, ...rest } = live;
    const st = c.doc.stances;
    const pk = s.phase === 'DRAW' && s.pick ? s.pick : null;
    const pick: PickView | null = pk
      ? {
          round: pk.round,
          cands: pk.cands.map((t) => ({
            id: t.id,
            text: t.text,
            ...(st[t.id]?.[0] ? { pro: st[t.id][0] } : {}),
            ...(st[t.id]?.[1] ? { con: st[t.id][1] } : {}),
            ...(t.audience ? { aud: true as const } : {}),
          })),
          counts: pk.cands.map((t) => live.pick?.counts[t.id] ?? 0),
          voters: live.pick?.voters ?? 0,
          secs: pk.secs,
          left: Math.max(0, pk.left),
          paused: s.paused,
          closed: pk.closed,
          winner: pk.winner,
          how: pk.how,
        }
      : null;
    return {
      live: { ...rest, pending: 0 },
      phase: s.phase,
      paused: s.paused,
      topic: s.topic?.text ?? null,
      level: Math.min(p.targetLevels, s.clearedCount + (s.phase === 'CLEARED' || s.phase === 'WON' ? 0 : 1)),
      targetLevels: p.targetLevels,
      votes: p.audienceVotes,
      ratios: p.audienceRatios,
      minReady: p.audienceMinReady,
      scope: p.audienceScope,
      full: s.phase === 'BONUS' && s.totalCells >= p.maxCells,
      title: c.doc.roster.title ?? '',
      topicAud: !!s.topic?.audience,
      feat: live.feat,
      likesPer: p.likesPerPerson,
      submitsPer: p.submitsPerPerson,
      poolRev: p.topicLikes ? this.poolRev(s) : 0,
      pick,
    };
  }

  private audMe(device: string, live: AudienceLive, s: State): AudienceMe {
    const pk = s.phase === 'DRAW' && s.pick ? s.pick : null;
    const mine = pk
      ? this.ctx.storage.sql.exec<{ topic: string }>('SELECT topic FROM pvote WHERE round = ? AND device = ?', pk.round, device).toArray()[0]
      : undefined;
    return {
      seq: live.seq,
      ready: this.audHas(live.seq, device, 'ready'),
      voted: this.audHas(live.seq, device, 'vote'),
      ...(live.feat.likes ? { likes: this.myLikes(device, s) } : {}),
      ...(live.feat.pick ? { pick: pk && mine ? { round: pk.round, topic: mine.topic } : null } : {}),
      ...(live.feat.submit ? { subs: this.mySubs(device) } : {}),
    };
  }

  /** 给这一台观众手机：它看到的 + 它自己 */
  private audSendOne(ws: WebSocket, att: Att) {
    const s = advance(this.core!.doc.state, Date.now()).state;
    const live = this.audLive(s);
    if (!live) return;
    this.send(ws, { t: 'audience', s: Date.now(), view: this.audView(s, live), me: this.audMe(att.device, live, s) });
  }

  private audReady(ws: WebSocket, att: Att, id: number) {
    const s = advance(this.core!.doc.state, Date.now()).state;
    const fail = (reason: string, message: string) => {
      this.audSendOne(ws, att);
      this.send(ws, { t: 'result', id, ok: false, reason, message });
    };
    if (!audienceMode(s.params)) return fail('no-audience', '这场比赛没有开观众投票');
    if (s.phase === 'WON' || s.phase === 'LOST') return fail('ended', '比赛已经结束了');
    if (s.phase === 'PLAY' || s.phase === 'BONUS') return fail('window', '这道题已经开始了：下一题开始前再按「准备投票」');
    this.ctx.storage.sql.exec('INSERT OR IGNORE INTO aud (seq, device, kind, t) VALUES (?, ?, ?, ?)', this.nextSeq(s), att.device, 'ready', Date.now());
    this.audDirty();
    this.audSendOne(ws, att);
    this.send(ws, { t: 'result', id, ok: true });
  }

  private async audVote(ws: WebSocket, att: Att, id: number) {
    const c = this.core!;
    const now = Date.now();
    const s = advance(c.doc.state, now).state;
    const p = s.params;
    const a = s.aud;
    const fail = (reason: string, message: string) => {
      this.audSendOne(ws, att);
      this.send(ws, { t: 'result', id, ok: false, reason, message });
    };
    if (!audienceMode(p)) return fail('no-audience', '这场比赛没有开观众投票');
    if (!a || (s.phase !== 'PLAY' && s.phase !== 'BONUS')) return fail('window', '现在不能投：等这道题开始');
    if (!a.on) return fail('off', '这道题准备投票的人不够，没有开观众票');
    if (!this.audHas(a.seq, att.device, 'ready')) return fail('not-ready', '这道题没准备：下一题开始前再按「准备投票」');
    if (this.audHas(a.seq, att.device, 'vote')) return fail('voted', '这道题你已经投过了');
    if (!audienceCountsIn(p, s.phase)) {
      return fail('scope', p.audienceScope === 'cross' ? '已经过线了：这场的观众票只帮过线' : '还没过线：这场的观众票只续引信，过线以后再投');
    }
    if (s.phase === 'BONUS' && s.totalCells >= p.maxCells) return fail('full', '引信已经满了，现在投不进去');

    this.ctx.storage.sql.exec('INSERT OR IGNORE INTO aud (seq, device, kind, t) VALUES (?, ?, ?, ?)', a.seq, att.device, 'vote', now);
    const voters = this.audCount(a.seq, 'vote');
    // 人数到了第 k 张的比例：一张一张喂给引擎（引擎会再核一遍）
    for (let guard = 0; guard < 10; guard++) {
      const cur = c.doc.state.aud;
      if (!cur || cur.seq !== a.seq || !cur.on || cur.awarded >= p.audienceVotes) break;
      const need = audienceNeeds(p, cur.ready)[cur.awarded];
      if (voters < need) break;
      const r = await this.apply({ type: 'audienceVote', k: cur.awarded + 1, voters, ready: cur.ready });
      if (!r.ok) break;
    }
    this.audDirty();
    this.audSendOne(ws, att);
    this.send(ws, { t: 'result', id, ok: true });
  }

  /** 观众实况有变化：最多每 AUD_EVERY 毫秒推一次（几百台手机同时按时不会每按一下推一次） */
  private audDirty() {
    const c = this.core;
    if (!c || !audienceAny(c.doc.state.params) || this.audTimer) return;
    const wait = Math.max(0, this.audLast + AUD_EVERY - Date.now());
    this.audTimer = setTimeout(() => {
      this.audTimer = null;
      this.audLast = Date.now();
      this.broadcastAud();
    }, wait);
  }

  private broadcastAud() {
    const c = this.core;
    if (!c) return;
    const s = advance(c.doc.state, Date.now()).state;
    const live = this.audLive(s);
    if (!live) return;
    const forDesk = JSON.stringify({ t: 'aud', live } satisfies ServerMsg);
    // 大屏不需要待审条数（投稿审过之前不上大屏）
    const forScreen = JSON.stringify({ t: 'aud', live: { ...live, pending: 0 } } satisfies ServerMsg);
    for (const ws of this.ctx.getWebSockets('control')) {
      try {
        ws.send(forDesk);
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
    const forAud = JSON.stringify({ t: 'audience', s: Date.now(), view: this.audView(s, live) } satisfies ServerMsg);
    for (const ws of this.ctx.getWebSockets('audience')) {
      try {
        ws.send(forAud);
      } catch {
        /* ignore */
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
    if (att?.role === 'audience') {
      this.audRate.delete(ws);
      this.audDirty();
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
    this.audDirty();
    await this.schedule();
    await this.afterCommit(emitted);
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
    if (att.role === 'audience') {
      const p = c.doc.state.params;
      if (p.topicLikes) {
        this.send(ws, { t: 'pool', rev: this.poolRev(c.doc.state), topics: this.poolItems(c.doc.state) });
        this.send(ws, { t: 'likes', likes: this.likeCounts(c.doc.state) });
      }
      this.audSendOne(ws, att);
      return;
    }
    const state = att.role === 'control' ? c.doc.state : publicState(c.doc.state);
    this.send(ws, { t: 'feed', s, full: true, state, events, roster: c.doc.roster, stances: c.doc.stances });
    const live = this.audLive(advance(c.doc.state, s).state);
    if (live) this.send(ws, { t: 'aud', live: att.role === 'control' ? live : { ...live, pending: 0 } });
    if (att.role === 'control') {
      const p = c.doc.state.params;
      if (p.topicLikes) this.send(ws, { t: 'likes', likes: this.likeCounts(c.doc.state) });
      if (p.topicSubmit) this.send(ws, { t: 'subs', items: this.allSubs() });
    }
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

  /** 只给主控台推几条日志（不经过引擎的事） */
  private broadcastLog(entries: LogEntry[]) {
    const msg = JSON.stringify({ t: 'log', full: false, entries } satisfies ServerMsg);
    for (const ws of this.ctx.getWebSockets('control')) {
      try {
        ws.send(msg);
      } catch {
        /* ignore */
      }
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

/** 投稿的字：去掉控制字符、零宽字符和竖线（题库文本用竖线分隔立场字），空白合成一个 */
function cleanText(x: unknown): string {
  return String(x ?? '')
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, '')
    .replace(/[|｜]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
}

function subOf(r: { sid: number; text: string; pro: string; con: string; status: string; t: number; topic: string | null }): Submission {
  return { sid: r.sid, text: r.text, pro: r.pro ?? '', con: r.con ?? '', status: r.status as Submission['status'], t: r.t, ...(r.topic ? { topic: r.topic } : {}) };
}

/** 给日志追加一条（不经过引擎的事，比如投稿没通过）。返回只含这一条的新日志，交给 writeLog */
function appendEntry(doc: RoomDoc, at: number, type: string, payload: Record<string, unknown>): RoomDoc {
  doc.seq += 1;
  return { ...doc, log: [{ seq: doc.seq, serverTime: at, type, payload }] };
}

/** FNV-1a（32 位） */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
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
