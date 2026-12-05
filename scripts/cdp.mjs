// 开发用的无头 Chrome 小工具（截图、连拍、跑脚本、量帧率、跑导览）。
// 浏览器用 scripts/chrome.mjs 的共用实例：不每次新开 Chrome、不新建临时目录，默认不用显卡；
// 每次运行开一个自己的隔离窗口（不带 localStorage），结束、出错、Ctrl+C 或者被强杀都会关掉。
//
//   node scripts/cdp.mjs shots <输出目录> <名字=网址> [<名字=网址> ...]   截图（png）
//   node scripts/cdp.mjs burst <输出目录> <网址> <张数> <间隔毫秒>        打开后连拍 b00.png、b01.png……
//   node scripts/cdp.mjs eval <网址> <js 文件>                           页面里跑一段表达式（可以是 Promise），打印 JSON
//   node scripts/cdp.mjs evalshot <网址> <js 文件> <输出 png> [之后再跑的 js 文件]   跑完截一张（第二段跑完截 -2.png）
//   node scripts/cdp.mjs perf <网址> <CPU 降速倍数> <秒数>               rAF 帧间隔统计（量真实帧率请加 GPU=1）
//   node scripts/cdp.mjs tour <网址> <输出目录>                          跑完「全流程导览」，打印每一步
//   node scripts/cdp.mjs stop | status                                   关掉共用浏览器 / 看状态
//
// 环境变量：W、H（视口，默认 1920×1080）、DPR（像素比，默认 1）、MOBILE=1（手机模式，宽 < 768 时自动开）、
// SETTLE（页面就绪后再等的毫秒数，默认 700）、FULL=1（整页长图）、CLIP=x,y,w,h（只截这块，CSS 像素）、
// TIMEOUT（整个运行的上限秒数，默认 600）、GPU=1（用开显卡的那个实例）。

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { useChrome, sleep } from './chrome.mjs';

const env = process.env;
const W = Number(env.W || 1920);
const H = Number(env.H || 1080);
const DPR = Number(env.DPR || 1);
const MOBILE = env.MOBILE ? env.MOBILE === '1' : W < 768;
const SETTLE = Number(env.SETTLE ?? 700);
const FULL = env.FULL === '1';
const CLIP = env.CLIP ? env.CLIP.split(',').map(Number) : null;
const TIMEOUT = Number(env.TIMEOUT || 600) * 1000;

const [mode, ...rest] = process.argv.slice(2);
if (mode === 'stop' || mode === 'status') {
  const { spawnSync } = await import('node:child_process');
  const r = spawnSync(process.execPath, [fileURLToPath(new URL('./chrome.mjs', import.meta.url)), mode], { stdio: 'inherit' });
  process.exit(r.status ?? 0);
}
if (!['shots', 'burst', 'eval', 'evalshot', 'perf', 'tour'].includes(mode)) {
  console.log(readFileSync(new URL(import.meta.url), 'utf8').split('\n').filter((l) => l.startsWith('//')).join('\n'));
  process.exit(mode ? 1 : 0);
}

/* ------------------------------------------------------------ 连接 + 自己的窗口 */

const chrome = await useChrome();
const ws = new WebSocket(chrome.wsUrl);
await new Promise((ok, bad) => {
  ws.addEventListener('open', ok, { once: true });
  ws.addEventListener('error', () => bad(new Error('连不上浏览器')), { once: true });
});
let seq = 0;
const waiting = new Map();
const listeners = [];
ws.addEventListener('message', (m) => {
  const msg = JSON.parse(m.data);
  if (msg.id && waiting.has(msg.id)) {
    const w = waiting.get(msg.id);
    waiting.delete(msg.id);
    msg.error ? w.bad(new Error(msg.error.message)) : w.ok(msg.result);
  } else if (msg.method) for (const l of listeners) l(msg);
});
const send = (method, params = {}, sessionId, ms = 60000) =>
  new Promise((ok, bad) => {
    const id = ++seq;
    const t = setTimeout(() => {
      waiting.delete(id);
      bad(new Error(`${method} 超时`));
    }, ms);
    waiting.set(id, { ok: (v) => (clearTimeout(t), ok(v)), bad: (e) => (clearTimeout(t), bad(e)) });
    ws.send(JSON.stringify({ id, method, params, sessionId }));
  });

// 隔离的浏览器环境：连接一断（包括进程被强杀）Chrome 就自动关掉它和它的窗口
const { browserContextId } = await send('Target.createBrowserContext', { disposeOnDetach: true });
const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId, newWindow: true });
const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
const S = (m, p, ms) => send(m, p, sessionId, ms);

let closed = false;
async function finish(code = 0) {
  if (closed) return;
  closed = true;
  await send('Target.closeTarget', { targetId }, undefined, 3000).catch(() => {});
  await send('Target.disposeBrowserContext', { browserContextId }, undefined, 3000).catch(() => {});
  try {
    ws.close();
  } catch {}
  chrome.release();
  process.exit(code);
}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(sig, () => finish(130));
process.on('uncaughtException', (e) => {
  console.error('出错：' + (e?.stack || e));
  finish(1);
});
process.on('unhandledRejection', (e) => {
  console.error('出错：' + (e?.stack || e));
  finish(1);
});
setTimeout(() => {
  console.error(`超过 ${TIMEOUT / 1000} 秒，停下`);
  finish(2);
}, TIMEOUT).unref();

const logs = [];
listeners.push((msg) => {
  if (msg.sessionId !== sessionId) return;
  if (msg.method === 'Runtime.exceptionThrown') logs.push('EXC ' + (msg.params.exceptionDetails?.exception?.description ?? msg.params.exceptionDetails?.text));
  else if (msg.method === 'Runtime.consoleAPICalled' && (msg.params.type === 'error' || msg.params.type === 'warning'))
    logs.push(msg.params.type + ' ' + msg.params.args.map((a) => a.value ?? a.description).join(' '));
});

await S('Page.enable');
await S('Runtime.enable');
await S('Page.bringToFront');
await S('Emulation.setFocusEmulationEnabled', { enabled: true });
await S('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: DPR, mobile: MOBILE });
if (MOBILE) await S('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });

async function evaluate(expr, ms = 120000) {
  const r = await S('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, timeout: ms }, ms + 5000);
  if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception?.description ?? JSON.stringify(r.exceptionDetails)).slice(0, 400));
  return r.result.value;
}

async function goto(url, settle = SETTLE) {
  await S('Page.navigate', { url });
  for (let i = 0; i < 150; i++) {
    await sleep(100);
    const ok = await evaluate(`document.readyState === 'complete' && (document.documentElement.dataset.ready === '1' || !document.querySelector('#stage')) && document.fonts.status === 'loaded'`, 3000).catch(() => false);
    if (ok) break;
  }
  await sleep(settle);
}

async function shot(file) {
  const p = { format: 'png' };
  if (FULL) {
    const m = await S('Page.getLayoutMetrics');
    const c = m.cssContentSize || m.contentSize;
    p.captureBeyondViewport = true;
    p.clip = { x: 0, y: 0, width: c.width, height: c.height, scale: 1 };
  } else if (CLIP) p.clip = { x: CLIP[0], y: CLIP[1], width: CLIP[2], height: CLIP[3], scale: 1 };
  const r = await S('Page.captureScreenshot', p);
  writeFileSync(file, Buffer.from(r.data, 'base64'));
}

const printLogs = (n = 20) => logs.length && console.log(logs.slice(0, n).join('\n'));

/* ------------------------------------------------------------ 各个模式 */

if (mode === 'shots') {
  const [out, ...pairs] = rest;
  mkdirSync(out, { recursive: true });
  for (const p of pairs) {
    const i = p.indexOf('=');
    await goto(p.slice(i + 1));
    await shot(join(out, p.slice(0, i) + '.png'));
  }
  printLogs();
  console.log('ok', pairs.length);
} else if (mode === 'burst') {
  const [out, url, count, every] = rest;
  mkdirSync(out, { recursive: true });
  await goto(url, 0);
  for (let i = 0; i < Number(count); i++) {
    await shot(join(out, `b${String(i).padStart(2, '0')}.png`));
    await sleep(Number(every));
  }
  printLogs();
  console.log('ok');
} else if (mode === 'eval' || mode === 'evalshot') {
  const [url, file, outPng, file2] = rest;
  await goto(url, Math.max(SETTLE, 1500));
  try {
    console.log(JSON.stringify(await evaluate(readFileSync(file, 'utf8'), 180000), null, 1));
  } catch (e) {
    console.log('EVAL ERROR ' + e.message);
  }
  if (mode === 'evalshot') {
    await shot(outPng);
    if (file2) {
      try {
        console.log(JSON.stringify(await evaluate(readFileSync(file2, 'utf8'), 180000)));
      } catch (e) {
        console.log('EVAL2 ERROR ' + e.message);
      }
      await shot(outPng.replace(/\.png$/, '-2.png'));
    }
  }
  printLogs(15);
} else if (mode === 'perf') {
  const [url, rate, secs] = rest;
  if (env.GPU !== '1') console.error('提示：没加 GPU=1，量的是软件渲染的帧率');
  await goto(url, 1500);
  await S('Emulation.setCPUThrottlingRate', { rate: Number(rate) });
  const res = await evaluate(`new Promise((resolve) => {
    const d = []; let last = performance.now(); const end = last + ${Number(secs) * 1000};
    function f(t) { d.push(t - last); last = t; if (t < end) requestAnimationFrame(f); else {
      d.sort((a, b) => a - b); const n = d.length, sum = d.reduce((a, b) => a + b, 0);
      resolve({ frames: n, fps: +(1000 * n / sum).toFixed(1), p50: +d[Math.floor(n * 0.5)].toFixed(1), p95: +d[Math.floor(n * 0.95)].toFixed(1), max: +d[n - 1].toFixed(1), over33: d.filter((x) => x > 33.4).length });
    } }
    requestAnimationFrame(f);
  })`);
  await S('Emulation.setCPUThrottlingRate', { rate: 1 });
  console.log(JSON.stringify({ url, rate: Number(rate), gpu: env.GPU === '1', ...res }));
} else if (mode === 'tour') {
  const [url, out] = rest;
  mkdirSync(out, { recursive: true });
  await S('Page.navigate', { url });
  await sleep(2500);
  await evaluate(`document.querySelector('.tr-start-key')?.click(), 1`);
  const t0 = Date.now();
  let last = '';
  while (Date.now() - t0 < 360_000) {
    await sleep(700);
    const r = await evaluate(
      `(() => { const s = window.__tour?.state(); return { p: document.querySelector('.tr-prog')?.textContent, t: document.querySelector('.tg-title')?.textContent, st: document.querySelector('.tg-status')?.textContent, ph: s ? s.phase + ' pro=' + Math.round(s.pro.remaining/1000) + ' con=' + Math.round(s.con.remaining/1000) : '-' }; })()`,
      5000,
    ).catch((e) => ({ p: 'ERR ' + e.message.slice(0, 80) }));
    const line = `${r.p} | ${r.t} | ${r.st || ''}`;
    if (line !== last) {
      console.log(`${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s  ${line}  [${r.ph}]`);
      last = line;
    }
    if (r.p === '看完了') break;
  }
  await shot(join(out, 'end.png'));
  printLogs();
}
await finish(0);
