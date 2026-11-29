// 「双人成行」入口页的截图：重新截一遍、重新裁一遍，输出到 src/srcx/home/img/*.webp。
//
// 运行（先开着开发服务器 http://127.0.0.1:5199，launch 配置 site-127）：
//   node src/srcx/home/shots.mjs                 截全部
//   node src/srcx/home/shots.mjs screen-play     只截名字里带 screen-play 的几张
//   node src/srcx/home/shots.mjs --raw <目录>     不裁，整屏 PNG 存到 <目录>（改了大屏布局、对裁切框时用）
// 环境变量：BASE=http://127.0.0.1:5199（开发服务器）、CHROME=<chrome.exe 路径>
//
// 用无头 Chrome（DevTools 协议，Node 24 自带 WebSocket）。每张图一个干净的浏览器环境（不带 localStorage）。
// 大屏的舞台固定 1920 × 1080，所以下面的裁切框都按舞台坐标写；大屏改了布局就改这里的 clip。
// 主控台的几张按页面元素裁（clipSel），面板挪了位置也跟得上。
// 截完会把 srcx/*.html 里 <img> 的 width / height 改成新图的尺寸。
// 图上的编号圈不在图里，是 HTML（srcx/rules.html、srcx/guide.html 里的 <span class="mk" style="--x; --y">，按图的百分比摆），
// 改了裁切框或者页面布局变了，记得一起对一下：screen-play、ctl-play、judge-play 这三张有编号圈。

import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = process.env.BASE || 'http://127.0.0.1:5199';
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const OUT = fileURLToPath(new URL('./img/', import.meta.url));
const PAGES = ['index.html', 'rules.html', 'guide.html'].map((f) => fileURLToPath(new URL(`../../../srcx/${f}`, import.meta.url)));

/** 大屏（1920 × 1080 舞台） */
const scr = (name, demo, clip, w, more = {}) => ({ name, url: `/srcx/screen.html?demo=${demo}&sound=off${more.t ? `&t=${more.t}` : ''}`, vp: [1920, 1080, 1], clip, w, wait: 1200, ...more });
/** 评委手机（390 宽，2 倍像素） */
const judge = (name, demo, more = {}) => ({ name, url: `/srcx/judge.html?demo=${demo}`, vp: [390, 880, 2], mobile: true, w: 540, wait: 1500, css: '.foot .stk-y{display:none!important}', ...more });
/** 主控台（开发服务器里的演示房间） */
const ctl = (name, demo, more = {}) => ({ name, url: demo ? `/srcx/control.html?demo=${demo}` : '/srcx/control.html', vp: [1440, 900, 1], wait: 1200, ...more });

// 舞台上的几块区域（x, y, 宽, 高；y 按 1080 高，见 src/srcx/DESIGN.md「Layout」）
const FULL = [0, 0, 1920, 1080];
const NOJUDGE = [16, 8, 1888, 832]; // 去掉最下面的评委板
const TOP = [16, 8, 1888, 470]; // 上沿两块计时屏 + 横梁 + 中控条
const CORE = [384, 384, 1152, 456]; // 中控条中间的灯 + 辩题板 + 票数板
const BAR = [384, 600, 1152, 240]; // 票数板
const BAND = [16, 476, 1888, 364]; // 中段整排：身份板 + 辩题 + 票数条

/** 新建房间截图里填进题库的示例（和排练脚本 docs/shuangrenchengxing-rehearsal.md 里的一样） */
const SAMPLE_TOPICS = ['早餐重要还是晚餐重要｜早餐｜晚餐', '猫和狗哪个更适合城市生活｜猫｜狗', '该不该取消期末考试', '旅行该做攻略还是随性', '网购差评是权利还是负担'];

const SHOTS = [
  /* ---------------- 赛制介绍（rules.html） ---------------- */
  scr('screen-play', 'play', FULL, 1600),
  scr('screen-vote', 'vote', BAR, 960),
  scr('screen-bonus', 'bonus', CORE, 960),
  scr('screen-heal', 'heal', TOP, 1200),
  scr('screen-lastcell', 'lastcell', CORE, 960),
  scr('screen-down', 'down', TOP, 1200),
  scr('screen-revive', 'revive', TOP, 1200),
  scr('screen-grace', 'grace', NOJUDGE, 1200),
  scr('screen-skip', 'skip', BAND, 1200),
  scr('screen-cleared', 'cleared', CORE, 960, { t: 1400 }),
  scr('screen-perfect', 'perfect', CORE, 960),
  scr('screen-won', 'won', CORE, 960),
  scr('screen-lost', 'lost', CORE, 960),
  /* ---------------- 使用教程（guide.html） ---------------- */
  scr('screen-lobby', 'lobby', FULL, 1200),
  // 主控台第一屏：选单机 / 联网（不带 demo，干净的浏览器里就是这一屏）。去掉「房间服务器」那行（开发时是本机地址）
  ctl('ctl-mode', null, { clipSel: '.mode-p', w: 1000, css: '.mode-p .note{visibility:hidden}' }),
  // 新建房间的表：点「新建单机房间」（主控台刚起来时第一下可能落空，没出表就再点），题库里填几行示例（Preact 认 input 事件）
  ctl('ctl-new', null, {
    js: `(async () => {
      let t = null;
      for (let i = 0; i < 50 && !(t = document.querySelector('textarea')); i++) {
        if (i % 10 === 0) [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '新建单机房间')?.click();
        await new Promise((r) => setTimeout(r, 100));
      }
      t.value = ${JSON.stringify(SAMPLE_TOPICS.join('\n'))};
      t.dispatchEvent(new Event('input', { bubbles: true }));
      t.blur();
    })()`,
    vp: [1080, 720, 2],
    clip: [0, 0, 1080, 612],
    w: 1500,
  }),
  ctl('ctl-play', 'play', { w: 1440 }),
  ctl('ctl-files', 'play', { vp: [1440, 900, 2], clipSel: '.sb-svc', w: 600 }),
  ctl('ctl-seats', 'play&net', { click: '房间 · 座位', clipSel: '.dlg', pad: -1, w: 1000 }),
  judge('judge-play', 'play'),
  judge('judge-bonus', 'charging'),
  judge('judge-taken', 'bye-seat', { clip: [0, 0, 390, 430] }),
];

/* ------------------------------------------------------------------ DevTools 协议 */

function launch() {
  const dir = mkdtempSync(join(tmpdir(), 'srcx-shots-'));
  const proc = spawn(
    CHROME,
    ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--mute-audio', '--autoplay-policy=no-user-gesture-required', 'about:blank'],
    { stdio: 'ignore' },
  );
  return { dir, proc };
}

async function portOf(dir) {
  const f = join(dir, 'DevToolsActivePort');
  for (let i = 0; i < 100; i++) {
    if (existsSync(f)) {
      const port = readFileSync(f, 'utf8').split('\n')[0].trim();
      if (port) return port;
    }
    await sleep(100);
  }
  throw new Error('Chrome 没有起来（找不到 DevToolsActivePort）');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.wait = new Map();
    this.ev = [];
    ws.addEventListener('message', (m) => {
      const msg = JSON.parse(m.data);
      if (msg.id && this.wait.has(msg.id)) {
        const { ok, bad } = this.wait.get(msg.id);
        this.wait.delete(msg.id);
        if (msg.error) bad(new Error(`${msg.error.message}`));
        else ok(msg.result);
      } else if (msg.method) {
        for (const l of this.ev) l(msg);
      }
    });
  }
  static async open(url) {
    const ws = new WebSocket(url);
    await new Promise((ok, bad) => {
      ws.addEventListener('open', ok, { once: true });
      ws.addEventListener('error', bad, { once: true });
    });
    return new CDP(ws);
  }
  send(method, params = {}, sessionId) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params, sessionId }));
    return new Promise((ok, bad) => {
      const t = setTimeout(() => {
        this.wait.delete(id);
        bad(new Error(`${method} 超时`));
      }, 20000);
      this.wait.set(id, { ok: (v) => (clearTimeout(t), ok(v)), bad: (e) => (clearTimeout(t), bad(e)) });
    });
  }
  once(method, sessionId, ms = 15000) {
    return new Promise((ok, bad) => {
      const t = setTimeout(() => bad(new Error(`等 ${method} 超时`)), ms);
      const l = (msg) => {
        if (msg.method === method && msg.sessionId === sessionId) {
          clearTimeout(t);
          this.ev = this.ev.filter((x) => x !== l);
          ok(msg.params);
        }
      };
      this.ev.push(l);
    });
  }
  /** 页面里的报错，收集起来最后一起说 */
  watch(sessionId, sink) {
    this.ev.push((msg) => {
      if (msg.sessionId !== sessionId) return;
      if (msg.method === 'Runtime.exceptionThrown') sink.push(msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text);
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') sink.push(msg.params.args.map((a) => a.value ?? a.description).join(' '));
    });
  }
}

const KEYS = { KeyH: ['h', 72], KeyB: ['b', 66], Enter: ['Enter', 13], Escape: ['Escape', 27] };

async function shoot(cdp, s, rawDir) {
  const { browserContextId } = await cdp.send('Target.createBrowserContext');
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const errors = [];
  cdp.watch(sessionId, errors);
  const S = (m, p) => cdp.send(m, p, sessionId);
  try {
    await S('Page.enable');
    // 新开的标签页在后台时可能不出帧（截图一直等），先放到前台
    await S('Page.bringToFront');
    await S('Emulation.setFocusEmulationEnabled', { enabled: true });
    await S('Runtime.enable');
    const [w, h, dpr] = s.vp;
    await S('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: dpr, mobile: !!s.mobile });
    const loaded = cdp.once('Page.loadEventFired', sessionId);
    await S('Page.navigate', { url: BASE + s.url });
    await loaded;
    await S('Runtime.evaluate', { expression: 'document.fonts.ready.then(() => 1)', awaitPromise: true });
    await sleep(s.wait ?? 1000);
    if (s.css) await S('Runtime.evaluate', { expression: `(() => { const st = document.createElement('style'); st.textContent = ${JSON.stringify(s.css)}; document.head.append(st); })()` });
    for (const k of s.keys ?? []) {
      const [key, vk] = KEYS[k];
      await S('Input.dispatchKeyEvent', { type: 'keyDown', code: k, key, windowsVirtualKeyCode: vk });
      await S('Input.dispatchKeyEvent', { type: 'keyUp', code: k, key, windowsVirtualKeyCode: vk });
      await sleep(400);
    }
    if (s.click) {
      const r = await S('Runtime.evaluate', {
        expression: `(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(s.click)}); if (!b) return false; b.click(); return true; })()`,
        returnByValue: true,
      });
      if (!r.result.value) errors.push(`找不到按钮「${s.click}」`);
      await sleep(600);
    }
    if (s.js) {
      const r = await S('Runtime.evaluate', { expression: s.js, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) errors.push(`js 出错：${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
      await sleep(400);
    }
    if (rawDir) {
      const { data } = await S('Page.captureScreenshot', { format: 'png' });
      writeFileSync(join(rawDir, `${s.name}.png`), Buffer.from(data, 'base64'));
      return { errors, bytes: 0 };
    }
    // clipSel：按页面上这些元素（合起来）的位置裁（主控台的面板、对话框），外面留 pad 像素（默认 3）
    let clip = s.clip ?? [0, 0, w, h];
    if (s.clipSel) {
      const r = await S('Runtime.evaluate', {
        expression: `(() => {
          const rs = [...document.querySelectorAll(${JSON.stringify(s.clipSel)})].map((e) => e.getBoundingClientRect());
          if (!rs.length) return null;
          const x0 = Math.min(...rs.map((b) => b.left)), y0 = Math.min(...rs.map((b) => b.top));
          return [x0, y0, Math.max(...rs.map((b) => b.right)) - x0, Math.max(...rs.map((b) => b.bottom)) - y0];
        })()`,
        returnByValue: true,
      });
      const b = r.result.value;
      if (!b) throw new Error(`找不到 ${s.clipSel}`);
      const pad = s.pad ?? 3;
      clip = [Math.max(0, Math.floor(b[0] - pad)), Math.max(0, Math.floor(b[1] - pad)), Math.ceil(b[2] + 2 * pad), Math.ceil(b[3] + 2 * pad)];
    }
    // 输出宽度 = clip 宽 × scale × 设备像素比，所以 scale 要先除掉像素比
    const [cx, cy, cw, ch] = clip;
    const scale = (s.w ?? cw * dpr) / cw / dpr;
    const { data } = await S('Page.captureScreenshot', { format: 'webp', quality: s.q ?? 80, clip: { x: cx, y: cy, width: cw, height: ch, scale } });
    const buf = Buffer.from(data, 'base64');
    writeFileSync(join(OUT, `${s.name}.webp`), buf);
    return { errors, bytes: buf.length };
  } finally {
    await cdp.send('Target.closeTarget', { targetId }).catch(() => {});
    await cdp.send('Target.disposeBrowserContext', { browserContextId }).catch(() => {});
  }
}

async function main() {
  const args = process.argv.slice(2);
  let rawDir = null;
  const ri = args.indexOf('--raw');
  if (ri >= 0) {
    rawDir = args[ri + 1];
    if (!rawDir) throw new Error('--raw 后面要跟一个目录');
    args.splice(ri, 2);
    mkdirSync(rawDir, { recursive: true });
  }
  const pick = SHOTS.filter((s) => !args.length || args.some((a) => s.name.includes(a)));
  if (!pick.length) throw new Error(`没有名字里带 ${args.join(' ')} 的截图`);
  try {
    const r = await fetch(BASE + '/srcx/screen.html');
    if (!r.ok) throw new Error(String(r.status));
  } catch (e) {
    throw new Error(`开发服务器 ${BASE} 打不开（${e.message}）：先启动 launch 配置 site-127`);
  }
  mkdirSync(OUT, { recursive: true });
  const { dir, proc } = launch();
  let total = 0;
  let bad = 0;
  try {
    const port = await portOf(dir);
    const ver = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
    const cdp = await CDP.open(ver.webSocketDebuggerUrl);
    for (const s of pick) {
      const { errors, bytes } = await shoot(cdp, s, rawDir).catch((e) => ({ errors: [`没截成：${e.message}`], bytes: 0 }));
      total += bytes;
      console.log(`${s.name.padEnd(18)} ${rawDir ? 'png' : (bytes / 1024).toFixed(0).padStart(4) + ' KB'}${errors.length ? '  页面报错：' + errors.join(' | ') : ''}`);
      if (errors.length) bad++;
    }
    cdp.ws.close();
  } finally {
    proc.kill();
    await sleep(300);
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      /* Chrome 还没完全退出，留着临时目录 */
    }
  }
  if (!rawDir) {
    // 全部图片的总重（不只是这次截的）
    let all = 0;
    for (const s of SHOTS) {
      const f = join(OUT, `${s.name}.webp`);
      if (existsSync(f)) all += statSync(f).size;
    }
    console.log(`这次 ${(total / 1024).toFixed(0)} KB；img/ 里一共 ${(all / 1024).toFixed(0)} KB`);
    syncSizes();
  }
  if (bad) process.exitCode = 1;
}

/** WebP 的宽高（VP8 有损、VP8L 无损、VP8X 扩展三种头） */
function webpSize(buf) {
  const kind = buf.toString('ascii', 12, 16);
  if (kind === 'VP8 ') return [buf.readUInt16LE(26) & 0x3fff, buf.readUInt16LE(28) & 0x3fff];
  if (kind === 'VP8L') {
    const b = buf.readUInt32LE(21);
    return [(b & 0x3fff) + 1, ((b >> 14) & 0x3fff) + 1];
  }
  if (kind === 'VP8X') return [buf.readUIntLE(24, 3) + 1, buf.readUIntLE(27, 3) + 1];
  return null;
}

/** 把页面里 <img src=".../img/名字.webp" width height> 的尺寸改成图片的实际尺寸 */
function syncSizes() {
  for (const page of PAGES) {
    if (!existsSync(page)) continue;
    const html = readFileSync(page, 'utf8');
    let changed = 0;
    const out = html.replace(/(src="\/src\/srcx\/home\/img\/([\w-]+)\.webp") width="\d+" height="\d+"/g, (all, src, name) => {
      const f = join(OUT, `${name}.webp`);
      if (!existsSync(f)) return all;
      const wh = webpSize(readFileSync(f));
      if (!wh) return all;
      const next = `${src} width="${wh[0]}" height="${wh[1]}"`;
      if (next !== all) changed++;
      return next;
    });
    if (changed) {
      writeFileSync(page, out);
      console.log(`${page.split(/[\\/]/).pop()}：改了 ${changed} 张图的尺寸`);
    }
  }
}

main().catch((e) => {
  console.error(e.message || e);
  process.exit(1);
});
