/**
 * 「双人成行」全流程导览（/srcx/tour.html）：一台设备上看完整的一场比赛。
 *
 * - 建一个真的联网房间（和正式比赛一样连房间服务器），把大屏、主控台、两台评委手机放进同一页（四个 iframe，都是正式页面）。
 * - 按剧本（script.ts）一步一步替人按键、点投票；右边写清楚每一步发生了什么、看哪里。
 * - 这一步最该看的画面放大，其余三个是缩小的实时画面。点缩略图可以换着看；大画面里的主控台和手机也能自己点、自己按。
 * - 主控台用 embed 模式（control.html?embed#凭据）：不往本机存任何东西，站主自己用的主控台记着的房间不受影响。
 */

import '../fonts.css';
import '../control/parts.css';
import './style.css';
import type { State } from '../engine/index.ts';
import type { Roster } from '../room/doc.ts';
import { portrait } from '../screen/demo-portraits.ts';
import type { Host } from '../transport/host.ts';
import { createRemoteRoom } from '../transport/remote.ts';
import { ROOM, STEPS, TITLE, type Drive, type View } from './script.ts';

type Win = Window & typeof globalThis;

const VIEWS: View[] = ['screen', 'control', 'j1', 'j2'];
/** 每个画面按真实尺寸渲染，再整体缩放：画面内部的排版和真机一样 */
const SIZE: Record<View, [number, number]> = { screen: [1920, 1080], control: [1366, 768], j1: [390, 844], j2: [390, 844] };
const NAME: Record<View, string> = { screen: '大屏', control: '主控台', j1: '评委手机', j2: '评委手机' };
const TAG: Record<View, string> = { screen: 'SCR', control: 'CTL', j1: '01', j2: '02' };
const ACTOR: Record<string, View | undefined> = { 主控: 'control', '评委 1': 'j1', '评委 2': 'j2', 大屏: 'screen' };
/** 开发服务器里页面带 .html；部署以后静态资源会把 .html 跳到不带后缀的地址（跳转会丢掉查询参数），所以直接用不带后缀的 */
const EXT = location.pathname.endsWith('.html') ? '.html' : '';
const JUDGES = ['周屿', '陈默', '苏青', '高远', '沈溪', '方舟', '何夕', '韩露', '江左'];

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/* ------------------------------------------------------------------ DOM */

type Kids = (Node | string | null | false | undefined)[];
function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: Kids): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v;
    else el.setAttribute(k, v);
  }
  for (const k of kids) if (k !== null && k !== false && k !== undefined) el.append(k);
  return el;
}
const fasteners = () => ['tl', 'tr', 'bl', 'br'].map((c) => h('span', { class: `dz ${c}`, 'aria-hidden': 'true' }));
const sticker = (b: string, cn: string, cls = '') => h('span', { class: `stk ${cls}`.trim() }, h('b', {}, b), h('span', { class: 'cn' }, cn));
function key(label: string, cls = '') {
  return h('button', { class: `key key-s ${cls}`.trim(), type: 'button' }, h('span', { class: 'cap' }, label));
}

const app = document.getElementById('app') ?? document.body.appendChild(document.createElement('div'));
const root = h('div', { class: 'tr' });
app.appendChild(root);

/* ---- 顶栏 ---- */
const progress = h('span', { class: 'tr-prog' }, '—');
const autoKey = key('暂停导览', 'tr-auto');
const nextKey = key('下一步', 'tr-next');
const againKey = key('重新开始', 'tr-again');
root.append(
  h(
    'header',
    { class: 'pn tr-top' },
    ...fasteners(),
    sticker('SRCX', '双人成行'),
    h('h1', { class: 'eng tr-h1' }, '全流程导览', h('span', { class: 'eng-en' }, 'WALKTHROUGH')),
    progress,
    h('span', { class: 'tr-sp' }),
    autoKey,
    nextKey,
    againKey,
  ),
);

/* ---- 说明面板 ---- */
const gPart = h('span', { class: 'tg-part' });
const gNum = h('span', { class: 'tg-num' });
const gTitle = h('h2', { class: 'tg-title' });
const gWho = h('span', { class: 'tg-who' });
const gKeys = h('span', { class: 'hk tg-keys', 'aria-label': '按键' });
const gSay = h('p', { class: 'tg-say' });
const gWatch = h('p', { class: 'tg-watch' });
const gStatus = h('p', { class: 'tg-status', role: 'status', 'aria-live': 'polite' });
const list = h('ol', { class: 'tg-list' });
const items: HTMLLIElement[] = [];
STEPS.forEach((s, i) => {
  if (s.part) list.append(h('li', { class: 'tg-li-part', 'aria-hidden': 'true' }, s.part));
  const li = h('li', { class: 'tg-li' }, h('span', { class: 'tg-li-n' }, String(i + 1).padStart(2, '0')), h('span', { class: 'tg-li-t' }, s.title));
  items.push(li);
  list.append(li);
});
const all = h('details', { class: 'tg-all' }, h('summary', {}, '全部步骤'), list);
if (matchMedia('(min-width: 861px)').matches) all.open = true;
const guide = h(
  'aside',
  { class: 'pn tr-guide' },
  ...fasteners(),
  h('div', { class: 'tg-now' }, h('div', { class: 'tg-meta' }, gPart, gNum), gTitle, h('div', { class: 'tg-act' }, gWho, gKeys), gSay, gWatch, gStatus),
  all,
);

/* ---- 四个画面 ---- */
const area = h('div', { class: 'tr-area' });
interface Frame {
  el: HTMLDivElement;
  view: HTMLDivElement;
  iframe: HTMLIFrameElement;
}
const frames = {} as Record<View, Frame>;
let main: View = 'screen';
for (const v of VIEWS) {
  const iframe = h('iframe', {
    title: NAME[v],
    allow: 'autoplay; fullscreen; clipboard-write; screen-wake-lock',
    src: 'about:blank',
  });
  iframe.style.width = `${SIZE[v][0]}px`;
  iframe.style.height = `${SIZE[v][1]}px`;
  const hit = h('button', { class: 'tf-hit', type: 'button', 'aria-label': `放大：${NAME[v]}` });
  hit.addEventListener('click', () => {
    main = v;
    layout();
  });
  const view = h('div', { class: 'tf-view' }, iframe, hit);
  const el = h(
    'div',
    { class: `tf tf-${v}` },
    h('div', { class: 'tf-lbl' }, sticker(TAG[v], NAME[v]), h('span', { class: 'tf-tip' }, v === 'screen' ? '投影上的样子' : v === 'control' ? '可以直接点、按键（按 H 看热键）' : '可以直接点「投票」')),
    view,
  );
  frames[v] = { el, view, iframe };
  area.append(el);
}
root.append(area, guide);

/** 大画面 + 一排缩略图。只改位置和缩放，不移动 iframe（移动会重新加载） */
function layout() {
  const W = area.clientWidth;
  const H = area.clientHeight;
  if (!W || !H) return;
  const gap = 10;
  const LBL = 26;
  const others = VIEWS.filter((v) => v !== main);
  const rowW = (t: number) => others.reduce((a, v) => a + ((t - LBL) * SIZE[v][0]) / SIZE[v][1], 0) + gap * (others.length - 1);
  let T = Math.round(Math.min(230, Math.max(W < 640 ? 96 : 130, H * 0.26)));
  while (T > 60 && rowW(T) > W) T -= 4;
  place(main, 0, 0, W, H - T - gap, true);
  let x = Math.max(0, (W - rowW(T)) / 2);
  for (const v of others) {
    const w = ((T - LBL) * SIZE[v][0]) / SIZE[v][1];
    place(v, x, H - T, w, T, false);
    x += w + gap;
  }
}
function place(v: View, x: number, y: number, w: number, hgt: number, big: boolean) {
  const f = frames[v];
  const LBL = 26;
  const [lw, lh] = SIZE[v];
  const k = Math.min(w / lw, (hgt - LBL) / lh);
  const fw = lw * k;
  const fh = lh * k;
  const s = f.el.style;
  s.left = `${x}px`;
  s.top = `${y}px`;
  s.width = `${w}px`;
  s.height = `${hgt}px`;
  f.view.style.width = `${fw}px`;
  f.view.style.height = `${fh}px`;
  f.view.style.left = `${(w - fw) / 2}px`;
  f.iframe.style.transform = `scale(${k})`;
  f.el.classList.toggle('is-main', big);
}
new ResizeObserver(layout).observe(area);

/* ------------------------------------------------------------------ 房间和画面 */

function ctlWin(): Win | null {
  return frames.control.iframe.contentWindow as Win | null;
}
function host(): Host {
  const h0 = (ctlWin() as (Win & { __srcxCtl?: { host: Host } }) | null)?.__srcxCtl?.host;
  if (!h0) throw new Error('主控台还没准备好');
  return h0;
}
function state(): State | null {
  try {
    const hh = host();
    return hh.doc.state ? hh.peek() : null;
  } catch {
    return null;
  }
}
async function waitFor(ok: () => boolean, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      if (ok()) return true;
    } catch {
      /* 还没好 */
    }
    await sleep(120);
  }
  return false;
}
const until = (pred: (s: State) => boolean, ms: number) =>
  waitFor(() => {
    const s = state();
    return !!s && pred(s);
  }, ms);

function roster(n: number): Roster {
  return {
    title: TITLE,
    pro: { name: '林一舟', photo: portrait('pro') },
    con: { name: '许知夏', photo: portrait('con') },
    judges: Array.from({ length: n }, (_, i) => ({ name: JUDGES[i] ?? `评委 ${i + 1}`, photo: portrait('j' + i) })),
  };
}

/** 最多等 ms 毫秒，超时就当失败（不让导览卡死在一个永远不回来的请求上） */
function within<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return Promise.race([p, sleep(ms).then(() => Promise.reject(new Error(`${what}超时`)))]);
}
const trace: string[] = [];
const mark = (m: string) => trace.push(`${(performance.now() / 1000).toFixed(1)}s ${m}`);

async function newRoom() {
  status('正在建房间……');
  mark('create');
  const r = await within(createRemoteRoom(ROOM), 20_000, '建房间');
  mark(`created ${r.ok}`);
  if (!r.ok) throw new Error(r.message);
  const creds = { roomId: r.roomId, controlKey: r.controlKey, screenKey: r.screenKey, seats: r.seats, colo: r.colo };
  const tok = (n: number) => r.seats.find((s) => s.seat === n)?.token ?? '';
  const q = (o: Record<string, string>) => new URLSearchParams(o).toString();
  frames.screen.iframe.src = `./screen${EXT}?${q({ room: r.roomId, key: r.screenKey })}`;
  // 查询里带上房间号：换房间时只改 # 后面的话，浏览器不会重新加载
  frames.control.iframe.src = `./control${EXT}?embed&r=${r.roomId}#${encodeURIComponent(JSON.stringify(creds))}`;
  frames.j1.iframe.src = `./judge${EXT}?${q({ room: r.roomId, seat: '1', token: tok(1) })}`;
  frames.j2.iframe.src = `./judge${EXT}?${q({ room: r.roomId, seat: '2', token: tok(2) })}`;
  status('正在连房间服务器，评委手机入座……');
  // 一定要认房间号：换房间时 iframe 要过一会儿才真的换页，在那之前读到的还是上一个房间的主控台
  const ready = await waitFor(() => {
    const hh = host();
    const seats = hh.net?.seats ?? [];
    const on = (n: number) => seats.some((s) => s.seat === n && s.online);
    return hh.net?.roomId === r.roomId && hh.net.link === 'open' && !!hh.doc.state && on(1) && on(2);
  }, 30_000);
  mark(`ready ${ready}`);
  if (!ready) throw new Error('30 秒内没连上房间服务器（或评委手机没入座）。看看网络，再点「重新开始」。');
  status('写名单……');
  const rr = await within(host().setRoster(roster(state()?.params.judgeCount ?? 7)), 10_000, '写名单').catch((e: Error) => ({ ok: false, message: e.message }));
  mark(`roster ${rr.ok} ${rr.ok ? '' : rr.message ?? ''}`);
  unlockSound();
  status('');
}

/** 大屏在 iframe 里：借本页的点按把它的声音打开（iframe 有 allow="autoplay"） */
function unlockSound() {
  try {
    (frames.screen.iframe.contentWindow as (Win & { __srcx?: { sound?: { unlock(): void } | null } }) | null)?.__srcx?.sound?.unlock();
  } catch {
    /* 还没加载好 */
  }
}
addEventListener('pointerdown', unlockSound, { capture: true });
addEventListener('keydown', unlockSound, { capture: true });

/* ------------------------------------------------------------------ 替人动手 */

function keyName(code: string, shift: boolean): string {
  if (code === 'Space') return ' ';
  if (code === 'Comma') return shift ? '<' : ',';
  if (code === 'Period') return shift ? '>' : '.';
  if (code.startsWith('Key')) return shift ? code.slice(3) : code.slice(3).toLowerCase();
  if (code.startsWith('Digit')) return code.slice(5);
  return code;
}
function pressFx() {
  gKeys.classList.remove('is-press');
  void gKeys.offsetWidth;
  gKeys.classList.add('is-press');
  pulse('control');
}
function pulse(v: View) {
  const el = frames[v].el;
  el.classList.remove('is-pulse');
  void el.offsetWidth;
  el.classList.add('is-pulse');
}

const drive: Drive = {
  async key(code, opts = {}) {
    const times = opts.times ?? 1;
    for (let i = 0; i < times; i++) {
      const w = ctlWin();
      if (!w) return;
      const init = { code, key: keyName(code, !!opts.shift), shiftKey: !!opts.shift, bubbles: true, cancelable: true };
      // 发给主控台里有焦点的地方（对话框开着时是对话框），再冒泡到页面的热键：和真按键走的路一样。
      // 输入框里的焦点先拿掉，不然热键不生效（真人也得先按 Esc）
      const doc = w.document;
      const dlg = doc.querySelector<HTMLElement>('[role="dialog"]');
      const act = doc.activeElement as HTMLElement | null;
      if (!dlg && act && /^(INPUT|TEXTAREA|SELECT)$/.test(act.tagName)) act.blur();
      const target: EventTarget = dlg ?? (doc.activeElement && doc.activeElement !== doc.body ? doc.activeElement : doc.body);
      target.dispatchEvent(new w.KeyboardEvent('keydown', init));
      target.dispatchEvent(new w.KeyboardEvent('keyup', init));
      pressFx();
      if (i < times - 1) await sleep(opts.gap ?? 400);
    }
  },
  async digits(seats, gap = 600) {
    for (let i = 0; i < seats.length; i++) {
      await drive.key(`Digit${seats[i]}`);
      if (i < seats.length - 1) await sleep(gap);
    }
  },
  async tap(judge) {
    const v: View = judge === 1 ? 'j1' : 'j2';
    for (let i = 0; i < 40; i++) {
      const b = frames[v].iframe.contentDocument?.querySelector<HTMLButtonElement>('button.vote-key');
      if (b && !b.disabled) {
        b.click();
        pulse(v);
        return true;
      }
      await sleep(100);
    }
    return false;
  },
  host,
  newRoom,
  wait: (pred, ms = 5000) => until(pred, ms),
  hasDialog: () => !!ctlWin()?.document.querySelector('[role="dialog"]'),
};

/* ------------------------------------------------------------------ 播放 */

let auto = true;
let skip = false;
let running = false;

function status(text: string, bad = false) {
  gStatus.textContent = text;
  gStatus.classList.toggle('is-bad', bad);
}

function show(i: number) {
  const s = STEPS[i];
  let part = '';
  for (let k = i; k >= 0; k--)
    if (STEPS[k].part) {
      part = STEPS[k].part!;
      break;
    }
  gPart.textContent = part;
  gNum.textContent = `${String(i + 1).padStart(2, '0')} / ${STEPS.length}`;
  progress.textContent = `第 ${i + 1} / ${STEPS.length} 步 · ${part}`;
  gTitle.textContent = s.title;
  gWho.replaceChildren(sticker(s.who === '导览' ? 'TOUR' : s.who === '大屏' ? 'SCR' : s.who === '主控' ? 'CTL' : s.who === '评委 1' ? '01' : '02', s.who));
  gKeys.replaceChildren(...(s.keys ?? []).map((k) => h('kbd', {}, k)));
  gSay.textContent = s.say;
  gWatch.replaceChildren(...(s.watch ? [h('span', { class: 'stk stk-y tg-look' }, h('b', {}, '看'), h('span', { class: 'cn' }, '这里')), s.watch] : []));
  items.forEach((li, k) => {
    li.classList.toggle('is-done', k < i);
    li.classList.toggle('is-now', k === i);
  });
  // 只滚步骤列表自己，不动整个说明面板（不然「这一步」会被滚出去）
  const li = items[i];
  if (li && all.open) all.scrollTop = Math.max(0, li.offsetTop - all.clientHeight / 2);
  for (const v of VIEWS) frames[v].el.classList.toggle('is-acting', ACTOR[s.who] === v);
  main = s.look;
  layout();
}

/** 停留：自动时等 ms；暂停时一直等到「下一步」 */
async function holdFor(ms: number) {
  let left = ms;
  skip = false;
  while (!skip && (!auto || left > 0)) {
    await sleep(100);
    if (auto) left -= 100;
  }
  skip = false;
}

async function play() {
  running = true;
  for (let i = 0; i < STEPS.length; i++) {
    const s = STEPS[i];
    show(i);
    try {
      if (s.run) await s.run(drive);
      if (s.until) {
        status('等大屏上的变化……');
        const ok = await until(s.until, s.wait ?? 20_000);
        status(ok ? '' : '这一步没等到预期的变化，接着往下。', !ok);
      }
    } catch (e) {
      status(`出错了：${e instanceof Error ? e.message : String(e)}`, true);
      running = false;
      return;
    }
    await holdFor(s.hold);
  }
  running = false;
  finish();
}

function finish() {
  progress.textContent = '看完了';
  gPart.textContent = '结束';
  gNum.textContent = '';
  gTitle.textContent = '整场流程就是这样';
  gWho.replaceChildren();
  gKeys.replaceChildren();
  gSay.textContent = '想自己动手：点下面的缩略图，把主控台换成大画面，直接按键（按 H 看热键表）；评委手机可以直接点「投票」。房间还开着，大屏会跟着变。';
  const a = (href: string, text: string) => h('a', { href, target: '_blank', rel: 'noopener' }, text);
  gWatch.replaceChildren(
    h('span', { class: 'stk stk-y tg-look' }, h('b', {}, '还有'), h('span', { class: 'cn' }, '演示画面')),
    a(`./screen${EXT}?demo=perfect&t=-1700&run`, '完美过关'),
    '　',
    a(`./screen${EXT}?demo`, '大屏自动演示'),
    '　',
    a(`./sounds${EXT}`, '音效试听'),
  );
  items.forEach((li) => {
    li.classList.add('is-done');
    li.classList.remove('is-now');
  });
  autoKey.disabled = true;
  nextKey.disabled = true;
}

autoKey.addEventListener('click', () => {
  auto = !auto;
  const cap = autoKey.querySelector('.cap');
  if (cap) cap.textContent = auto ? '暂停导览' : '继续导览';
  autoKey.classList.toggle('lit', !auto);
  autoKey.classList.toggle('lit-amber', !auto);
  if (!auto) status('导览停在这一步（比赛的时间照常走）。点「下一步」或「继续导览」往下。');
  else status('');
});
nextKey.addEventListener('click', () => {
  skip = true;
});
againKey.addEventListener('click', () => location.reload());

/* ------------------------------------------------------------------ 开场 */

const startKey = key('开始', 'tr-start-key');
const cover = h(
  'div',
  { class: 'tr-cover' },
  h(
    'section',
    { class: 'pn tr-card' },
    ...fasteners(),
    h('div', { class: 'pn-h' }, sticker('SRCX', '双人成行'), h('h2', { class: 'eng' }, '全流程导览', h('span', { class: 'eng-en' }, 'WALKTHROUGH'))),
    h('p', {}, '在一个设备上看完一整场：大屏、主控台、两台评委手机都在这一页，导览替主控按键、替评委点投票，每一步都写着发生了什么、该看哪里。'),
    h(
      'ul',
      {},
      h('li', {}, '会建一个真的联网房间，连的是测试服务器，所以要联网。你自己的主控台记着的房间不受影响。'),
      h('li', {}, '约 4 分钟：两关（过线、奖励时间、最后一格、过关、跳题、倒地、复活、通关），再加一小段读秒和失败。'),
      h('li', {}, '有声音：点「开始」以后大屏就会响（用的是 A 舱内提示）。'),
      h('li', {}, '电脑上看最清楚；手机上一次只放大一个画面，点下面的缩略图换着看。'),
    ),
    h('div', { class: 'tr-card-act' }, startKey),
  ),
);
document.body.append(cover);
startKey.addEventListener('click', async () => {
  cover.remove();
  layout();
  show(0);
  try {
    await newRoom();
  } catch (e) {
    status(e instanceof Error ? e.message : String(e), true);
    return;
  }
  if (!running) void play();
});

// 调试用
(window as unknown as { __tour: unknown }).__tour = { frames, drive, state, trace };
