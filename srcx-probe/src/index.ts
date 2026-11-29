/**
 * 「双人成行」连通性探针。
 *
 * GET  /             探针页（page.html）。?long 是 40 分钟长测，?quick 是 45 秒自测
 * GET  /ping         HTTPS 往返测速，顺便告诉页面走的是哪个 Cloudflare 节点
 * GET  /ws           WebSocket 回声（转给 Durable Object）。?loc=wnam / apacse 连对比用的机房
 * POST /report       页面上报结果（存进 Durable Object 的 SQLite）；同一次测试（runId）反复上报会覆盖
 * GET  /results?k=   看所有结果和「通过标准」的达标进度（口令是密钥 PROBE_KEY）；/results.json 同理
 *
 * 不存 IP。只存 Cloudflare 给的节点、国家、运营商（ASN）、浏览器 UA 和测试数据。
 */
import { DurableObject } from 'cloudflare:workers';
import PAGE from './page.html';

interface Env {
  PROBE: DurableObjectNamespace<Probe>;
  PROBE_KEY?: string;
}

type Meta = { colo: string; country: string; asn: number; asOrg: string; http: string };

/*
 * 回声服务器放在哪里会直接影响延迟：国内流量常被分到美西的接入节点，服务器放亚太反而可能多绕一趟太平洋。
 * 所以有三个：主测用亚太（hub-v1，结果也存在这里），对比用美西和东南亚。
 * 位置由这里的代码指定（locationHint），不取决于谁第一个访问。locationHint 只在第一次创建时生效、尽量满足、不保证；
 * 建好以后目前不会搬走。每个对象实际在哪，用它自己请求 /cdn-cgi/trace 看（不是官方接口，是实测手段）。
 */
const LOCS = {
  apac: { name: 'hub-v1', hint: 'apac' },
  wnam: { name: 'hub-wnam-v1', hint: 'wnam' },
  apacse: { name: 'hub-apacse-v1', hint: 'apac-se' },
} as const;
type Loc = keyof typeof LOCS;
const hub = (env: Env, loc: Loc = 'apac') =>
  env.PROBE.get(env.PROBE.idFromName(LOCS[loc].name), { locationHint: LOCS[loc].hint as DurableObjectLocationHint });

const noStore = { 'cache-control': 'no-store' };

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const cf = (req as unknown as { cf?: Record<string, unknown> }).cf ?? {};
    const meta: Meta = {
      colo: String(cf.colo ?? ''),
      country: String(cf.country ?? ''),
      asn: Number(cf.asn ?? 0),
      asOrg: String(cf.asOrganization ?? ''),
      http: String(cf.httpProtocol ?? ''),
    };

    switch (url.pathname) {
      case '/':
        return new Response(PAGE, { headers: { 'content-type': 'text/html; charset=utf-8', ...noStore } });
      case '/ping':
        return Response.json({ t: Date.now(), colo: meta.colo, http: meta.http }, { headers: noStore });
      case '/results':
      case '/results.json':
        if (!env.PROBE_KEY || url.searchParams.get('k') !== env.PROBE_KEY) return new Response('口令不对', { status: 403 });
      // falls through
      case '/ws':
      case '/report': {
        const headers = new Headers(req.headers);
        headers.set('x-probe-meta', JSON.stringify(meta));
        const want = url.searchParams.get('loc');
        const loc: Loc = url.pathname === '/ws' && (want === 'wnam' || want === 'apacse') ? want : 'apac';
        return hub(env, loc).fetch(new Request(req, { headers }));
      }
      default:
        return new Response('没有这个页面', { status: 404 });
    }
  },
} satisfies ExportedHandler<Env>;

type Row = {
  id: number;
  at: number;
  colo: string;
  country: string;
  asn: number;
  as_org: string;
  ua: string;
  data: string;
  run_id: string | null;
};

export class Probe extends DurableObject<Env> {
  private colo = '';

  /** 这个 Durable Object 实际在哪个机房：从它里面请求 /cdn-cgi/trace，看回来的 colo。 */
  private async whereAmI(): Promise<string> {
    if (this.colo) return this.colo;
    try {
      const text = await (await fetch('https://www.cloudflare.com/cdn-cgi/trace')).text();
      this.colo = /^colo=(\w+)/m.exec(text)?.[1] ?? '?';
    } catch {
      this.colo = '?';
    }
    return this.colo;
  }

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      const sql = ctx.storage.sql;
      sql.exec(
        `CREATE TABLE IF NOT EXISTS reports (
           id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, colo TEXT, country TEXT,
           asn INTEGER, as_org TEXT, ua TEXT, data TEXT)`,
      );
      // v2：同一次测试反复上报（长测每 5 分钟一次）要覆盖同一行
      const cols = sql.exec<{ name: string }>('PRAGMA table_info(reports)').toArray();
      if (!cols.some((c) => c.name === 'run_id')) sql.exec('ALTER TABLE reports ADD COLUMN run_id TEXT');
      sql.exec('CREATE UNIQUE INDEX IF NOT EXISTS reports_run ON reports(run_id)');
    });
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const meta = JSON.parse(req.headers.get('x-probe-meta') ?? '{}') as Meta;

    if (url.pathname === '/ws') {
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('需要 WebSocket', { status: 426 });
      const doColo = await this.whereAmI();
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);
      server.send(JSON.stringify({ type: 'hello', s: Date.now(), edge: meta.colo, doColo }));
      return new Response(null, { status: 101, webSocket: client });
    }

    if (url.pathname === '/report' && req.method === 'POST') {
      const body = await req.text();
      if (body.length > 64_000) return new Response('太大了', { status: 413 });
      let data: { runId?: unknown };
      try {
        data = JSON.parse(body);
      } catch {
        return new Response('格式不对', { status: 400 });
      }
      const runId = typeof data.runId === 'string' && data.runId ? data.runId.slice(0, 40) : null;
      const ua = (req.headers.get('user-agent') ?? '').slice(0, 400);
      const sql = this.ctx.storage.sql;
      sql.exec(
        `INSERT INTO reports (at, colo, country, asn, as_org, ua, data, run_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(run_id) DO UPDATE SET at = excluded.at, colo = excluded.colo, country = excluded.country,
           asn = excluded.asn, as_org = excluded.as_org, ua = excluded.ua, data = excluded.data`,
        Date.now(), meta.colo, meta.country, meta.asn, meta.asOrg, ua, body, runId,
      );
      const id = runId
        ? sql.exec<{ id: number }>('SELECT id FROM reports WHERE run_id = ?', runId).one().id
        : sql.exec<{ id: number }>('SELECT last_insert_rowid() AS id').one().id;
      return Response.json({ ok: true, id }, { headers: noStore });
    }

    const rows = this.ctx.storage.sql.exec<Row>('SELECT * FROM reports ORDER BY id DESC LIMIT 500').toArray();
    if (url.pathname === '/results.json') {
      return Response.json(rows.map((r) => ({ ...r, data: JSON.parse(r.data) })), { headers: noStore });
    }
    if (url.pathname === '/results') {
      return new Response(resultsPage(rows), { headers: { 'content-type': 'text/html; charset=utf-8', ...noStore } });
    }
    return new Response('没有这个页面', { status: 404 });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    if (typeof message !== 'string' || message.length > 512) return;
    let m: { type?: string; seq?: number; c?: number };
    try {
      m = JSON.parse(message);
    } catch {
      return;
    }
    if (m.type === 'ping') ws.send(JSON.stringify({ type: 'pong', seq: m.seq, c: m.c, s: Date.now() }));
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string) {
    try {
      ws.close(code, reason);
    } catch {
      /* 已经关了 */
    }
  }
}

/* ------------------------------------------------------------ 结果页 */

/* eslint-disable @typescript-eslint/no-explicit-any */
type Data = Record<string, any>;

const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

const isWechat = (ua: string) => /MicroMessenger/i.test(ua);
const osOf = (ua: string) => (/iPhone|iPad|iPod/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Windows|Macintosh|Linux|CrOS/.test(ua) ? '电脑' : '其他');
const isChromeDesktop = (ua: string) => osOf(ua) === '电脑' && /Chrome\//.test(ua) && !/Edg\/|OPR\//.test(ua);
function carrier(asOrg: string) {
  if (/mobile|cmnet|cmi\b/i.test(asOrg)) return '移动';
  if (/unicom|china169|cnc/i.test(asOrg)) return '联通';
  if (/chinanet|telecom|ctgnet/i.test(asOrg)) return '电信';
  return '';
}
function short(ua: string) {
  const wx = /MicroMessenger\/([\d.]+)/.exec(ua)?.[1];
  const ch = /Chrome\/(\d+)/.exec(ua)?.[1];
  const os = /Android [\d.]+/.exec(ua)?.[0] ?? /iPhone OS [\d_]+/.exec(ua)?.[0]?.replace(/_/g, '.') ?? osOf(ua);
  return `${wx ? `微信 ${wx}` : ch ? `Chrome ${ch}` : '其他浏览器'} · ${os}`;
}
const bjHour = (ms: number) =>
  Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Shanghai', hour: '2-digit', hour12: false }).format(ms));
const isPeak = (ms: number) => {
  const h = bjHour(ms);
  return h >= 20 && h < 22;
};

/** 方案第 3 节的通过标准：每一项要几份、现在有几份、其中几份通过。 */
function progress(rows: Row[]) {
  const valid = rows
    .map((r) => ({ r, d: JSON.parse(r.data) as Data }))
    .filter(({ r, d }) => r.country === 'CN' && d.mode !== 'quick' && !d.partial);
  const pass = (x: { d: Data }) => x.d.verdict === 'pass';
  const phone = valid.filter(({ d, r }) => d.net !== 'pc' && isWechat(r.ua));
  const items: [string, number, typeof valid][] = [
    ['国内有效结果（不含 45 秒自测）', 6, valid],
    ['移动 · 流量 · 微信', 1, phone.filter(({ r, d }) => d.net === 'cell' && carrier(r.as_org) === '移动')],
    ['联通 · 流量 · 微信', 1, phone.filter(({ r, d }) => d.net === 'cell' && carrier(r.as_org) === '联通')],
    ['电信 · 流量 · 微信', 1, phone.filter(({ r, d }) => d.net === 'cell' && carrier(r.as_org) === '电信')],
    ['iPhone · 微信', 2, phone.filter(({ r }) => osOf(r.ua) === 'iOS')],
    ['Android · 微信', 2, phone.filter(({ r }) => osOf(r.ua) === 'Android')],
    ['电脑 · Chrome · 宽带或 Wi-Fi', 2, valid.filter(({ r, d }) => d.net === 'pc' && isChromeDesktop(r.ua))],
    ['晚高峰（北京时间 20:00–22:00 开始）', 2, valid.filter(({ d, r }) => isPeak(d.startedAt ?? r.at))],
    ['40 分钟长测（测完）', 1, valid.filter(({ d }) => d.mode === 'long' && (d.durationS ?? 0) >= 38 * 60)],
  ];
  const lines = items
    .map(([label, need, got]) => {
      const ok = got.filter(pass).length;
      const met = ok >= need;
      return `<tr class="${met ? 'pass' : got.length ? 'warn' : ''}"><td>${label}</td><td>${need}</td><td>${got.length}</td><td>${ok}</td><td>${met ? '✓ 达标' : '还差 ' + (need - ok)}</td></tr>`;
    })
    .join('');
  const anyFail = valid.some((x) => x.d.verdict === 'fail');
  return `<table class="prog"><tr><th>通过标准</th><th>至少</th><th>已有</th><th>其中通过</th><th></th></tr>${lines}</table>
  <p>${anyFail ? '<b class="fail">有「不通过」的结果，见下表。</b>' : '目前没有「不通过」的结果。'}「其中通过」只算结论为「通过」的。</p>`;
}

function resultsPage(rows: Row[]) {
  const fmt = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  });
  const MODES: Record<string, string> = { std: '标准', quick: '自测', long: '长测' };
  const body = rows
    .map((r) => {
      const d = JSON.parse(r.data) as Data;
      const ws = d.ws ?? {};
      const bg = d.bg ?? {};
      const start = d.startedAt ?? r.at;
      const cmp = Array.isArray(d.cmp)
        ? d.cmp.map((c: Data) => `${esc(c.doColo || c.loc)} ${c.med == null ? '连不上' : `${esc(c.med)} ms`}`).join('<br>')
        : d.cmp
          ? `${esc(d.cmp.doColo)} ${esc(d.cmp.med)} ms`
          : '-';
      const reconnects = (ws.events ?? [])
        .filter((e: Data) => e.ev === 'reconnected')
        .map((e: Data) => `${(e.ms / 1000).toFixed(1)}s`)
        .slice(0, 12)
        .join(' ');
      return `<tr class="${esc(d.verdict)}">
        <td>#${r.id}<br>${esc(fmt.format(start))}${isPeak(start) ? '<br><span class="tag">晚高峰</span>' : ''}</td>
        <td><b>${d.partial ? '进行中' : esc(d.verdictText)}</b><br>${esc(MODES[d.mode] ?? '标准')} · ${Math.round((d.durationS ?? 0) / 60)} 分钟</td>
        <td>${esc(carrier(r.as_org) || r.as_org)}<br>${esc(r.country)} · ${d.net === 'pc' ? '电脑' : d.net === 'wifi' ? '手机 Wi-Fi' : '手机流量'}</td>
        <td>${esc(short(r.ua))}</td>
        <td>${esc(d.edge)} → ${esc(r.colo)}</td>
        <td>${esc(d.doColo)}</td>
        <td>${cmp}</td>
        <td>${esc(d.https?.med)} ms<br>${esc(d.https?.ok)}/${esc(d.https?.n)}</td>
        <td>${d.gh?.ok ? `${esc(d.gh.ms)} ms` : '打不开'}</td>
        <td>${ws.connectMs == null ? '连不上' : `${esc(ws.connectMs)} ms`}</td>
        <td>${esc(ws.med)} / ${esc(ws.p95)} / ${esc(ws.max)} ms</td>
        <td>${esc(ws.lost)}/${esc(ws.n)}</td>
        <td>${esc(ws.fgDrops)} 次${ws.stuck ? `<br>卡住 ${esc(ws.stuck)} 次` : ''}${reconnects ? `<br>${esc(reconnects)}` : ''}</td>
        <td>${esc(bg.text ?? '未测')}</td>
      </tr>`;
    })
    .join('');
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>探针结果</title>
<style>
  body{font:14px/1.45 system-ui,"PingFang SC","Microsoft YaHei",sans-serif;margin:16px;color:#15191c;background:#f6f7f7}
  table{border-collapse:collapse;background:#fff;width:100%;margin:8px 0 14px}
  th,td{border:1px solid #d5dadd;padding:6px 8px;text-align:left;vertical-align:top;white-space:nowrap}
  th{background:#eef0f1;font-weight:600}
  .prog{width:auto} .prog tr.pass td:last-child{color:#0d7a45} .prog tr.warn td:last-child{color:#a35a00}
  .main tr.pass td:nth-child(2) b{color:#0d7a45} .main tr.warn td:nth-child(2) b{color:#a35a00} .main tr.fail td:nth-child(2) b{color:#c0281c}
  b.fail{color:#c0281c}
  .tag{display:inline-block;background:#15191c;color:#fff;border-radius:3px;padding:0 5px;font-size:12px}
  .wrap{overflow-x:auto}
</style>
<h1>探针结果（${rows.length} 条，最新在上）</h1>
${progress(rows)}
<p>往返延迟是 中位 / 95% / 最大。「前台断线」是页面开着时断掉的次数，后面是每次重新连上用的时间。
节点和机房是 Cloudflare 的机场代码（LAX 洛杉矶、SJC 圣何塞、HKG 香港、NRT 东京、KIX 大阪、SIN 新加坡……）。</p>
<div class="wrap"><table class="main">
<tr><th>编号 · 开始时间（北京）</th><th>结论</th><th>运营商 · 网络</th><th>浏览器</th><th>接入节点（页面 → 上报）</th><th>主测机房</th><th>对比机房 往返中位</th><th>HTTPS 往返</th><th>主站</th><th>WS 连接</th><th>WS 往返</th><th>丢失</th><th>前台断线 · 重连用时</th><th>锁屏回来</th></tr>
${body}
</table></div>`;
}
