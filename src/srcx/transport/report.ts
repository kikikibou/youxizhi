/**
 * 公测期间的问题回报：页面报错、连接质量，发给房间服务器，写进 Cloudflare 的 Workers 日志
 * （Cloudflare 控制台 → Workers → srcx → Logs；只留几天，要长期看就定期导出）。
 *
 * 不带个人信息：不发网址参数和 # 后面（里面有房间口令）、不发名字和辩题。发的是：哪个页面、报错的文字和位置、
 * 浏览器型号（UA，看微信 / iOS 的问题要用），连接质量是往返时间的分布、掉线次数和断开的总时长。
 * 服务器那边再加上 Cloudflare 的接入机房和国家（看国内线路走哪儿）。
 *
 * 不发的情况：网址带 ?noreport、页面在 iframe 里（模拟器、导览、文档里的演示，免得测试的噪音混进来）。
 */
import { apiBase } from './api.ts';

const off = (() => {
  try {
    return new URLSearchParams(location.search).has('noreport') || window.top !== window;
  } catch {
    return true; // 跨域的 iframe 读不到 top：也算在 iframe 里
  }
})();

/** 这份脚本的文件名带打包的哈希：看得出是哪一版 */
const VERSION = (() => {
  try {
    return new URL(import.meta.url).pathname.split('/').pop() ?? '';
  } catch {
    return '';
  }
})();

const page = () => location.pathname.split('/').pop() || 'index';

let errors = 0;

export function sendReport(payload: Record<string, unknown>) {
  if (off) return;
  const body = JSON.stringify({ ...payload, page: page(), v: VERSION });
  const url = `${apiBase()}/api/report`;
  try {
    // 字符串 = text/plain：跨域也不用预检；页面关掉时也发得出去
    if (navigator.sendBeacon && navigator.sendBeacon(url, body)) return;
  } catch {
    /* 换 fetch */
  }
  try {
    fetch(url, { method: 'POST', body, keepalive: true, mode: 'no-cors' }).catch(() => {});
  } catch {
    /* 发不出去就算了 */
  }
}

const strip = (s: string) => s.split(location.origin).join('');

/** 页面里没接住的报错：同一条只发一次，一个页面最多 10 条 */
export function installErrorReport() {
  if (off) return;
  const seen = new Set<string>();
  const one = (msg: string, at: string, stack?: string) => {
    if (!msg || msg === 'Script error.' || errors >= 10) return; // 别的域名的脚本（统计）报错只有这一句，没用
    const key = `${msg}|${at}`;
    if (seen.has(key)) return;
    seen.add(key);
    errors++;
    sendReport({ k: 'err', msg: msg.slice(0, 300), at: strip(at).slice(0, 200), stack: strip(stack ?? '').slice(0, 1200), ua: navigator.userAgent.slice(0, 200) });
  };
  window.addEventListener('error', (e) => {
    if (!(e instanceof ErrorEvent)) return;
    one(String(e.message), `${(e.filename || '').split('?')[0]}:${e.lineno}:${e.colno}`, e.error instanceof Error ? e.error.stack : undefined);
  });
  window.addEventListener('unhandledrejection', (e) => {
    const r: unknown = e.reason;
    one(r instanceof Error ? r.message : String(r), 'promise', r instanceof Error ? r.stack : undefined);
  });
}

export type NetRole = 'control' | 'screen' | 'judge';

/**
 * 一条连接的质量：每 5 分钟、页面关掉时、连接关掉时各发一次汇总。
 * 只给主控台、大屏、评委用（一场最多十来台）；观众页人多，只发报错。
 */
export class NetStats {
  private rtts: number[] = [];
  private drops = 0;
  private downMs = 0;
  private downAt = 0;
  private stuck = 0;
  private opens = 0;
  private sentUa = false;
  private timer: ReturnType<typeof setInterval>;

  constructor(
    private role: NetRole,
    private room: string,
  ) {
    this.timer = setInterval(() => this.flush('5min'), 5 * 60_000);
    window.addEventListener('pagehide', this.onHide);
  }

  rtt(ms: number) {
    if (this.rtts.length < 400) this.rtts.push(Math.round(ms));
  }
  up() {
    this.opens++;
    if (this.downAt) {
      this.downMs += Date.now() - this.downAt;
      this.downAt = 0;
    }
  }
  down() {
    this.drops++;
    if (!this.downAt) this.downAt = Date.now();
  }
  stuckOnce() {
    this.stuck++;
  }

  private onHide = () => this.flush('hide');

  flush(why: string) {
    if (this.downAt) {
      this.downMs += Date.now() - this.downAt;
      this.downAt = Date.now();
    }
    if (!this.rtts.length && !this.drops && !this.stuck) return;
    const s = this.rtts.slice().sort((a, b) => a - b);
    const q = (p: number) => (s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : null);
    sendReport({
      k: 'net',
      role: this.role,
      room: this.room,
      why,
      n: s.length,
      p50: q(0.5),
      p90: q(0.9),
      max: s.length ? s[s.length - 1] : null,
      drops: this.drops,
      downS: Math.round(this.downMs / 1000),
      stuck: this.stuck,
      opens: this.opens,
      ...(this.sentUa ? {} : { ua: navigator.userAgent.slice(0, 200) }),
    });
    this.sentUa = true;
    this.rtts = [];
    this.drops = this.stuck = this.opens = 0;
    this.downMs = 0;
  }

  stop() {
    clearInterval(this.timer);
    window.removeEventListener('pagehide', this.onHide);
    this.flush('close');
  }
}
