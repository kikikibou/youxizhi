// 本机无头 Chrome：所有截图 / 检查脚本共用一个浏览器实例，不再每次新开一个。
//
// - 固定端口 + 固定用户目录（系统临时目录下的 srcx-chrome/），已经开着就直接接上去用。
// - 默认关掉 GPU（--disable-gpu，软件渲染）：截图不需要显卡，几个脚本一起跑也不会压垮显卡。
//   量帧率要真显卡时设 GPU=1，用另一个实例（srcx-chrome-gpu/、另一个端口）。
// - 同时用浏览器的脚本最多 MAX_USERS 个（默认 3），多了排队等。
// - 起浏览器时顺带起一个看门狗进程：没有脚本在用、而且空闲 IDLE_MIN 分钟（默认 5）以后，
//   关掉浏览器、删掉整个用户目录。脚本被强杀也一样：它开的窗口跟着连接断开自动关掉。
//
//   node scripts/chrome.mjs status   看看开着没有、谁在用
//   node scripts/chrome.mjs stop     马上关掉浏览器、删掉用户目录（也顺手清掉旧脚本留下的 srcx-cdp-* / srcx-shots-* 临时目录）
//
// 在脚本里用：
//   import { useChrome } from '<repo>/scripts/chrome.mjs';
//   const ch = await useChrome();          // { wsUrl, port, release }
//   ... 连 ch.wsUrl（浏览器级别的 DevTools 连接），用 Target.createBrowserContext({ disposeOnDetach: true }) 开自己的窗口 ...
//   ch.release();                          // 用完说一声（进程退出时也会自动说）

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const IDLE_MIN = Number(process.env.IDLE_MIN || 5);
const MAX_USERS = Number(process.env.MAX_USERS || 3);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const kindOf = (gpu) => (gpu ? { port: 9341, dir: join(tmpdir(), 'srcx-chrome-gpu'), gpu: true } : { port: 9340, dir: join(tmpdir(), 'srcx-chrome'), gpu: false });
const paths = (k) => ({ profile: join(k.dir, 'profile'), users: join(k.dir, 'users'), beat: join(k.dir, 'beat'), lock: join(k.dir, 'launch.lock'), pid: join(k.dir, 'pid') });

async function version(k) {
  try {
    const r = await fetch(`http://127.0.0.1:${k.port}/json/version`, { signal: AbortSignal.timeout(1500) });
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
};

function liveUsers(k) {
  const d = paths(k).users;
  if (!existsSync(d)) return [];
  const out = [];
  for (const f of readdirSync(d)) {
    const pid = Number(f);
    if (pid && alive(pid)) out.push(pid);
    else rmSync(join(d, f), { force: true });
  }
  return out;
}

function beat(k) {
  mkdirSync(k.dir, { recursive: true });
  writeFileSync(paths(k).beat, String(Date.now()));
}

async function launch(k) {
  const p = paths(k);
  mkdirSync(k.dir, { recursive: true });
  let mine = false;
  try {
    writeFileSync(p.lock, String(process.pid), { flag: 'wx' });
    mine = true;
  } catch {
    // 别的脚本正在启动；锁太旧就是它半路死了，接手
    try {
      if (Date.now() - statSync(p.lock).mtimeMs > 30000) {
        rmSync(p.lock, { force: true });
        writeFileSync(p.lock, String(process.pid), { flag: 'wx' });
        mine = true;
      }
    } catch {}
  }
  try {
    if (mine) {
      if (await version(k)) return;
      rmSync(p.profile, { recursive: true, force: true });
      const args = [
        '--headless=new',
        `--remote-debugging-port=${k.port}`,
        `--user-data-dir=${p.profile}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--hide-scrollbars',
        '--mute-audio',
        '--autoplay-policy=no-user-gesture-required',
        '--disable-background-timer-throttling',
        '--disable-renderer-backgrounding',
        '--disable-backgrounding-occluded-windows',
        ...(k.gpu ? [] : ['--disable-gpu']),
        'about:blank',
      ];
      const c = spawn(CHROME, args, { detached: true, stdio: 'ignore', windowsHide: true });
      c.unref();
      writeFileSync(p.pid, String(c.pid));
      beat(k);
      const w = spawn(process.execPath, [fileURLToPath(import.meta.url), 'watchdog', k.gpu ? 'gpu' : 'cpu'], { detached: true, stdio: 'ignore', windowsHide: true });
      w.unref();
    }
    for (let i = 0; i < 150; i++) {
      if (await version(k)) return;
      await sleep(200);
    }
    throw new Error('Chrome 没起来（30 秒内连不上）');
  } finally {
    if (mine) rmSync(p.lock, { force: true });
  }
}

/** 接上共用的无头 Chrome（没开就开一个）。返回浏览器级别的 DevTools 地址。 */
export async function useChrome({ gpu = process.env.GPU === '1' } = {}) {
  const k = kindOf(gpu);
  const p = paths(k);
  // 排队：同时最多 MAX_USERS 个脚本
  for (let waited = 0; liveUsers(k).filter((x) => x !== process.pid).length >= MAX_USERS; waited++) {
    if (waited === 0) console.error(`[chrome] 已经有 ${MAX_USERS} 个脚本在用浏览器，排队等……`);
    if (waited > 600) throw new Error('[chrome] 排队超过 10 分钟');
    await sleep(1000);
  }
  if (!(await version(k))) await launch(k);
  mkdirSync(p.users, { recursive: true });
  const me = join(p.users, String(process.pid));
  writeFileSync(me, '');
  beat(k);
  const release = () => {
    rmSync(me, { force: true });
    try {
      beat(k);
    } catch {}
  };
  process.once('exit', release);
  const v = await version(k);
  if (!v) throw new Error('Chrome 连不上');
  return { wsUrl: v.webSocketDebuggerUrl, port: k.port, release };
}

async function shutdown(k) {
  const p = paths(k);
  const v = await version(k);
  if (v) {
    try {
      const ws = new WebSocket(v.webSocketDebuggerUrl);
      await new Promise((ok, bad) => {
        ws.addEventListener('open', ok, { once: true });
        ws.addEventListener('error', bad, { once: true });
      });
      ws.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
    } catch {}
    for (let i = 0; i < 25 && (await version(k)); i++) await sleep(200);
  }
  // 还没走就强关整棵进程树
  let pid = 0;
  try {
    pid = Number(readFileSync(p.pid, 'utf8'));
  } catch {}
  if (pid && alive(pid)) {
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' });
    else process.kill(pid, 'SIGKILL');
    await sleep(500);
  }
  for (let i = 0; i < 20; i++) {
    try {
      rmSync(k.dir, { recursive: true, force: true });
      return true;
    } catch {
      await sleep(500);
    }
  }
  return false;
}

async function watchdog(k) {
  const p = paths(k);
  let gone = 0;
  for (;;) {
    await sleep(15000);
    if (!(await version(k))) {
      // 浏览器自己没了（被关、崩了）：确认两次后清目录走人
      if (++gone >= 2) {
        await shutdown(k);
        return;
      }
      continue;
    }
    gone = 0;
    if (liveUsers(k).length) continue;
    let last = 0;
    try {
      last = Number(readFileSync(p.beat, 'utf8'));
    } catch {}
    if (Date.now() - last > IDLE_MIN * 60000) {
      await shutdown(k);
      return;
    }
  }
}

function sweepOld() {
  let n = 0;
  for (const f of readdirSync(tmpdir())) {
    if (!/^srcx-(cdp|shots)-/.test(f)) continue;
    try {
      rmSync(join(tmpdir(), f), { recursive: true, force: true });
      n++;
    } catch {}
  }
  return n;
}

if (process.argv[1] && resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()) {
  const [cmd, arg] = process.argv.slice(2);
  if (cmd === 'watchdog') await watchdog(kindOf(arg === 'gpu'));
  else if (cmd === 'stop') {
    for (const gpu of [false, true]) {
      const k = kindOf(gpu);
      if (existsSync(k.dir) || (await version(k))) console.log(`${k.dir}：${(await shutdown(k)) ? '已关、已删' : '关了，但目录没删掉（还有文件被占着）'}`);
    }
    const n = sweepOld();
    if (n) console.log(`另外清掉 ${n} 个旧临时目录`);
  } else if (cmd === 'status') {
    for (const gpu of [false, true]) {
      const k = kindOf(gpu);
      const v = await version(k);
      let idle = '';
      try {
        idle = `，空闲 ${((Date.now() - Number(readFileSync(paths(k).beat, 'utf8'))) / 60000).toFixed(1)} 分钟`;
      } catch {}
      console.log(`${gpu ? 'GPU ' : '普通'} 端口 ${k.port}：${v ? `开着（${v.Browser}），在用的脚本 ${liveUsers(k).length} 个${idle}` : '没开'}${existsSync(k.dir) ? '' : '，没有用户目录'}`);
    }
  } else {
    console.log('用法：node scripts/chrome.mjs status | stop');
  }
  process.exit(0);
}
