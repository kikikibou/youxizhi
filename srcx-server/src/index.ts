/**
 * 「双人成行」房间服务器的入口（Cloudflare Worker）。
 *
 * POST /api/rooms                 建房（spec §10.1），回房间号、主控口令、大屏口令、每个座位的 token
 * GET  /api/rooms/{id}/ws?role=…  WebSocket，转给这个房间的 Durable Object
 * GET  /api/health                健康检查
 * POST /api/report                公测期间页面发来的报错和连接质量（src/srcx/transport/report.ts），只写进 Workers 日志
 * 其他路径：静态资源（测试版页面，在不公开的路径下）没有命中的，一律 404。
 */

import { Room } from './room.ts';
export { Room };

export interface Env {
  ROOMS: DurableObjectNamespace<Room>;
  ROOM_LOCATION?: string;
  /** 部署时写进去的版本号（scripts/deploy.mjs），房间用它判断服务器是不是重启过（spec §11） */
  BUILD_ID?: string;
}

/** 允许跨域调用 API 的页面来源：正式站、本机开发 */
const ORIGINS = [/^https:\/\/(www\.)?yxzzxy\.com$/, /^https:\/\/srcx\.yxzzxy\.com$/, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/];

function cors(req: Request): Record<string, string> {
  const o = req.headers.get('Origin') ?? '';
  if (!ORIGINS.some((r) => r.test(o))) return {};
  return { 'Access-Control-Allow-Origin': o, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'content-type', Vary: 'Origin' };
}

/** 房间号：6 位，去掉容易看错的字符 */
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function randomId(n: number, alphabet = ALPHA): string {
  const bytes = crypto.getRandomValues(new Uint8Array(n));
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

/** 回报里认的字段（别的一概不记）；字符串截短 */
const REPORT_KEYS = ['k', 'page', 'v', 'msg', 'at', 'stack', 'ua', 'role', 'room', 'why', 'n', 'p50', 'p90', 'max', 'drops', 'downS', 'stuck', 'opens'];

/**
 * 公测的问题回报：只打日志（Cloudflare 控制台 → Workers → srcx → Logs，或 wrangler tail srcx），不存库。
 * 带上 Cloudflare 的接入机房和国家：国内的手机走哪条线路，一看就知道。
 */
async function report(req: Request, h: Record<string, string>): Promise<Response> {
  const o = req.headers.get('Origin');
  if (o && !ORIGINS.some((r) => r.test(o))) return new Response(null, { status: 403 });
  let r: Record<string, unknown>;
  try {
    r = JSON.parse((await req.text()).slice(0, 4000));
  } catch {
    return new Response(null, { status: 400, headers: h });
  }
  if (!r || typeof r !== 'object') return new Response(null, { status: 400, headers: h });
  const cf = (req as unknown as { cf?: { colo?: string; country?: string } }).cf;
  const out: Record<string, unknown> = { report: r.k === 'err' ? 'error' : 'net', colo: cf?.colo, country: cf?.country };
  for (const k of REPORT_KEYS) {
    const v = r[k];
    if (typeof v === 'string') out[k] = v.slice(0, 1200);
    else if (typeof v === 'number' || typeof v === 'boolean' || v === null) out[k] = v;
  }
  if (out.report === 'error') console.error(JSON.stringify(out));
  else console.log(JSON.stringify(out));
  return new Response(null, { status: 204, headers: h });
}

const LOCATIONS = ['wnam', 'enam', 'sam', 'weur', 'eeur', 'apac', 'apac-ne', 'apac-se', 'oc', 'afr', 'me'];

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const h = cors(req);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });

    if (url.pathname === '/api/health') return Response.json({ ok: true }, { headers: h });

    if (url.pathname === '/api/report' && req.method === 'POST') return report(req, h);

    if (url.pathname === '/api/rooms' && req.method === 'POST') {
      const body = await req.text();
      if (body.length > 200_000) return Response.json({ ok: false, message: '请求太大了' }, { status: 413, headers: h });
      const hint = LOCATIONS.includes(env.ROOM_LOCATION ?? '') ? env.ROOM_LOCATION : 'apac';
      // 房间号撞了就换一个（Durable Object 按房间号命名，撞了会回 409）
      for (let i = 0; i < 5; i++) {
        const roomId = randomId(6);
        // 位置由代码指定（locationHint），不取决于谁第一个访问。只在第一次创建时生效、尽量满足（方案 2.5）
        const stub = env.ROOMS.get(env.ROOMS.idFromName(roomId), { locationHint: hint as DurableObjectLocationHint });
        const res = await stub.fetch(`https://room/init?id=${roomId}`, { method: 'POST', body });
        if (res.status === 409) continue;
        return new Response(res.body, { status: res.status, headers: { ...h, 'content-type': 'application/json' } });
      }
      return Response.json({ ok: false, message: '没能分配房间号，请再试一次' }, { status: 503, headers: h });
    }

    const m = /^\/api\/rooms\/([A-Z0-9]{6})\/ws$/.exec(url.pathname);
    if (m) {
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('需要 WebSocket', { status: 426 });
      const stub = env.ROOMS.get(env.ROOMS.idFromName(m[1]));
      return stub.fetch(req);
    }

    return new Response('没有这个页面', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  },
} satisfies ExportedHandler<Env>;
