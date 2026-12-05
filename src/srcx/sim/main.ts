/**
 * 「双人成行」多窗口模拟器（/srcx/sim.html）：在一台电脑上，把入口页、主控台、大屏、几台评委手机都开成小窗口，
 * 自己当主持人、自己当评委，从建房开始实际跑一遍，找问题。（站主 2026-11-29：「做成有多个小窗口，能看到主页面、主控台、
 * 评委页面等等，让我电脑可以来回切换调试，实际跑一遍下来」）
 *
 * - 每个小窗口都是真的页面（iframe，按真实尺寸渲染再缩放），能点、能打字、能按热键。
 * - 主控台用沙盒模式（control.html?sandbox&ns=sim）：从选模式开始；不往本机存东西；单机房间另存一份，不碰平常用的。
 *   主控台进了房间会告诉这一页（postMessage），这一页就能开评委手机；主控台「打开大屏」也开在这里。
 * - 评委手机各用一个设备编号（网址里的 d=），像几台不同的手机；「换一台手机」= 换编号，用来试「座位已被占用」。
 * - 聚焦：一个大窗口 + 一排缩略图（点缩略图切换）；平铺：所有窗口一起摆开，都能操作。
 */

import '../fonts.css';
import '../control/parts.css';
import './style.css';
import type { RemoteCreds } from '../control/util.ts';
import type { AudienceMe, AudienceView, PoolItem, ServerMsg } from '../shared/protocol.ts';
import { apiBase } from '../transport/remote.ts';

type Kind = 'home' | 'control' | 'control2' | 'screen' | 'judge' | 'audience';
interface Win {
  id: string;
  kind: Kind;
  seat?: number;
  title: string;
  tag: string;
  w: number;
  h: number;
  el: HTMLDivElement;
  view: HTMLDivElement;
  iframe: HTMLIFrameElement;
  url: string;
}

const SIZE: Record<Kind, [number, number]> = {
  home: [1280, 800],
  control: [1366, 768],
  control2: [1366, 768],
  screen: [1920, 1080],
  judge: [390, 844],
  audience: [390, 844],
};

const NOTES = 'srcx:sim:notes';
const CHECKS = 'srcx:sim:checks';
const LAYOUT = 'srcx:sim:layout';

function get(k: string): string | null {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}
function set(k: string, v: string) {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* 存不了就算了 */
  }
}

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
const sticker = (b: string, cn: string) => h('span', { class: 'stk' }, h('b', {}, b), h('span', { class: 'cn' }, cn));
function key(label: string, cls = '', title = '') {
  const b = h('button', { class: `key key-s ${cls}`.trim(), type: 'button' }, h('span', { class: 'cap' }, label));
  if (title) b.title = title;
  return b;
}
const rand = () => Math.random().toString(36).slice(2, 8);

/* ------------------------------------------------------------------ 骨架 */

const app = document.getElementById('app') ?? document.body;
const root = h('div', { class: 'sm' });
app.appendChild(root);

const layoutKey = key('', 'sm-layout', '聚焦：一个大窗口 + 缩略图；平铺：所有窗口一起摆开');
const addJudgeKey = key('＋ 评委手机', 'sm-add', '开一台评委手机（联网房间建好以后才能开）');
const addCtl2Key = key('＋ 另一台主控台', '', '模拟换一台电脑：用房间号和主控口令「凭口令加入」，试试接管');
const addAudKey = key('＋ 观众手机', 'sm-add', '开一台观众手机（建房时开了观众投票的联网房间才有）');
const resetKey = key('重新开始', '', '关掉所有小窗口，从头再来（服务器上的测试房间留着不要紧）');
root.append(
  h(
    'header',
    { class: 'pn sm-top' },
    ...fasteners(),
    sticker('SRCX', '双人成行'),
    h('h1', { class: 'eng sm-h1' }, '多窗口模拟器', h('span', { class: 'eng-en' }, 'SIMULATOR')),
    h('span', { class: 'sm-hint' }, '每个小窗口都是真的页面。主控台要先点一下里面，热键才归它。'),
    h('span', { class: 'sm-sp' }),
    addJudgeKey,
    addAudKey,
    addCtl2Key,
    layoutKey,
    resetKey,
  ),
);
const area = h('div', { class: 'sm-area' });
const side = h('aside', { class: 'pn sm-side' }, ...fasteners());
root.append(area, side);

/* ------------------------------------------------------------------ 侧栏：房间、试一试、发现的问题 */

const roomBox = h('div', { class: 'sm-room' });
const CHECK_ITEMS = [
  '主控台：选「联网」，改参数、贴题库，建房',
  '主控台按 B：大屏开出来，入场画面对不对',
  '名单：填比赛名、名字，传照片',
  '＋ 评委手机：开两三台，入座',
  '某台手机点「换一台手机」：应该提示座位已被占用',
  '开赛（评委没坐满会问一句）→ 抽题，看滚动',
  '开始本题：逗号正方说、句号反方说，空格换人，N 无人发言',
  '评委在手机上投票，大屏有没有亮格、响声',
  '主控按数字键代投，到过线：奖励时间、剩余时间回复变橙',
  '续引信、最后一格、过关（横幅）',
  '跳题（Shift+逗号 两下）、撤销（Ctrl+Z）',
  '改时间（T）到 5 秒以内：倒数、倒地、复活',
  '双方都倒地：读秒、失败',
  '暂停（P）：时间、引信、回票都停',
  '主控台「重置座位」：那台手机收到提示',
  '＋ 另一台主控台：凭房间号和口令加入、接管',
  '导出日志 CSV，打开看看',
  '单机模式也试一遍（没有评委手机，票靠代投）',
  '观众投票：建联网房间时打开「观众投票」，大屏入场画面夹着二维码牌',
  '＋ 观众手机 / 侧栏的模拟观众：题与题之间「全部准备」，开始本题后「再投」到 20% / 40% / 60%，看大屏观众模块亮灯、过线变 13 票',
  '观众：本题开始后才准备的、没准备就投的、投第二次的，手机上的提示对不对',
];
let checks: boolean[] = [];
try {
  checks = JSON.parse(get(CHECKS) || '[]');
} catch {
  checks = [];
}
const checkList = h('ol', { class: 'sm-checks' });
CHECK_ITEMS.forEach((t, i) => {
  const id = `sm-c${i}`;
  const cb = h('input', { type: 'checkbox', id });
  cb.checked = !!checks[i];
  cb.addEventListener('change', () => {
    checks[i] = cb.checked;
    set(CHECKS, JSON.stringify(checks));
  });
  checkList.append(h('li', {}, cb, h('label', { for: id }, t)));
});
const notes = h('textarea', { class: 'inp sm-notes', rows: '7', placeholder: '跑的时候发现哪里不对，随手记在这里（只存在这台电脑的浏览器里）。记完点「复制」发给我。' });
notes.value = get(NOTES) || '';
notes.addEventListener('input', () => set(NOTES, notes.value));
const copyNotes = key('复制', 'sm-copy');
copyNotes.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(notes.value);
    flashCap(copyNotes, '已复制');
  } catch {
    notes.select();
    flashCap(copyNotes, '请按 Ctrl+C');
  }
});
const clearChecks = key('清空勾选', '');
clearChecks.addEventListener('click', () => {
  checks = [];
  set(CHECKS, '[]');
  checkList.querySelectorAll('input').forEach((c) => ((c as HTMLInputElement).checked = false));
});
/* 模拟观众：这一页自己开 N 条观众连接（不显示画面），一键准备、按比例投 */
const crowdBox = h('div', { class: 'sm-crowd' });
side.append(
  h('section', { class: 'sm-sec' }, h('h2', { class: 'eng' }, '房间', h('span', { class: 'eng-en' }, 'ROOM')), roomBox),
  h('section', { class: 'sm-sec' }, h('h2', { class: 'eng' }, '模拟观众', h('span', { class: 'eng-en' }, 'CROWD')), crowdBox),
  h('section', { class: 'sm-sec sm-grow' }, h('h2', { class: 'eng' }, '试一试', h('span', { class: 'eng-en' }, 'CHECKLIST')), checkList, h('div', { class: 'sm-row' }, clearChecks)),
  h('section', { class: 'sm-sec' }, h('h2', { class: 'eng' }, '发现的问题', h('span', { class: 'eng-en' }, 'NOTES')), notes, h('div', { class: 'sm-row' }, copyNotes)),
);

function flashCap(b: HTMLButtonElement, text: string) {
  const cap = b.querySelector('.cap');
  if (!cap) return;
  const old = cap.textContent;
  cap.textContent = text;
  setTimeout(() => (cap.textContent = old), 1400);
}

/* ------------------------------------------------------------------ 小窗口 */

const wins: Win[] = [];
let focusId = 'control';
let layout: 'focus' | 'tile' = get(LAYOUT) === 'tile' ? 'tile' : 'focus';
let room: { mode: 'local' | 'remote' | null; creds: RemoteCreds | null; audKey: string | null } = { mode: null, creds: null, audKey: null };

function openWin(kind: Kind, url: string, opts: { id?: string; title: string; tag: string; seat?: number }): Win {
  const id = opts.id ?? `${kind}-${rand()}`;
  const [w, hh] = SIZE[kind];
  const iframe = h('iframe', { title: opts.title, allow: 'autoplay; fullscreen; clipboard-write; screen-wake-lock', src: url });
  iframe.style.width = `${w}px`;
  iframe.style.height = `${hh}px`;
  const hit = h('button', { class: 'sw-hit', type: 'button', 'aria-label': `放大：${opts.title}` });
  const view = h('div', { class: 'sw-view' }, iframe, hit);
  const bar = h('div', { class: 'sw-bar' }, sticker(opts.tag, opts.title));
  const btns = h('span', { class: 'sw-btns' });
  bar.append(h('span', { class: 'sw-sp' }), btns);
  const el = h('div', { class: `sw sw-${kind}` }, bar, view);
  const win: Win = { id, kind, seat: opts.seat, title: opts.title, tag: opts.tag, w, h: hh, el, view, iframe, url };
  const mini = (label: string, title: string, fn: () => void) => {
    const b = h('button', { class: 'sw-b', type: 'button', title }, label);
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      fn();
    });
    btns.append(b);
  };
  if (kind === 'judge') {
    mini('换手机', '换一台手机打开这个座位（新的设备编号）：应该提示「座位已在另一台设备上打开」', () => {
      win.url = judgeUrl(win.seat!, `sim-${rand()}`);
      win.iframe.src = win.url;
    });
  }
  mini('刷新', '重新加载这个窗口（像关掉页面再打开）', () => {
    win.iframe.src = win.url;
  });
  if (kind !== 'control' && kind !== 'control2') {
    mini('新窗口', '在浏览器的新窗口里打开同一个页面', () => window.open(win.url, '_blank'));
  }
  if (kind === 'judge' || kind === 'control2' || kind === 'screen' || kind === 'audience') {
    mini('关', '关掉这个小窗口', () => closeWin(win.id));
  }
  bar.addEventListener('click', () => {
    focusId = win.id;
    render();
  });
  hit.addEventListener('click', () => {
    focusId = win.id;
    render();
  });
  // 入口页里的「开设房间」：不在入口窗口里跳走，切到模拟器的主控台窗口
  if (kind === 'home') iframe.addEventListener('load', () => hookHome(win));
  wins.push(win);
  area.append(el);
  return win;
}

function closeWin(id: string) {
  const i = wins.findIndex((w) => w.id === id);
  if (i < 0) return;
  wins[i].el.remove();
  wins.splice(i, 1);
  if (focusId === id) focusId = 'control';
  render();
}

function hookHome(win: Win) {
  try {
    const doc = win.iframe.contentDocument;
    doc?.querySelectorAll<HTMLAnchorElement>('a[href*="control"]').forEach((a) =>
      a.addEventListener('click', (e) => {
        e.preventDefault();
        focusId = 'control';
        render();
      }),
    );
  } catch {
    /* 跳到别处了就不管 */
  }
}

/* ------------------------------------------------------------------ 摆放 */

function render() {
  layoutKey.querySelector('.cap')!.textContent = layout === 'focus' ? '平铺' : '聚焦';
  if (!wins.some((w) => w.id === focusId)) focusId = wins[0]?.id ?? '';
  const W = area.clientWidth;
  const H = area.clientHeight;
  if (!W || !H) return;
  const gap = 10;
  const BAR = 28;
  if (layout === 'focus') {
    const main = wins.find((w) => w.id === focusId)!;
    const others = wins.filter((w) => w !== main);
    const rowW = (t: number) => others.reduce((a, w) => a + ((t - BAR) * w.w) / w.h, 0) + gap * Math.max(0, others.length - 1);
    let T = Math.round(Math.min(220, Math.max(110, H * 0.24)));
    while (T > 70 && rowW(T) > W) T -= 4;
    place(main, 0, 0, W, others.length ? H - T - gap : H, true);
    let x = Math.max(0, (W - rowW(T)) / 2);
    for (const w of others) {
      const ww = ((T - BAR) * w.w) / w.h;
      place(w, x, H - T, ww, T, false);
      x += ww + gap;
    }
  } else {
    // 平铺：左边一列放主控台（上）和大屏（下）；右边一列上面一排评委手机，下面入口页和另一台主控台
    const ctl = wins.find((w) => w.kind === 'control');
    const scr = wins.find((w) => w.kind === 'screen');
    const judges = wins.filter((w) => w.kind === 'judge' || w.kind === 'audience');
    const rest = wins.filter((w) => w.kind === 'home' || w.kind === 'control2');
    const LW = Math.round(W * 0.6);
    const RX = LW + gap;
    const RW = W - RX;
    if (ctl) {
      if (scr) {
        const hh = (H - gap) / 2;
        place(ctl, 0, 0, LW, hh, true);
        place(scr, 0, hh + gap, LW, hh, true);
      } else place(ctl, 0, 0, LW, H, true);
    }
    const JH = judges.length ? (rest.length ? Math.round(H * 0.6) : H) : 0;
    judges.forEach((w, i) => {
      const cw = (RW - gap * (judges.length - 1)) / judges.length;
      place(w, RX + i * (cw + gap), 0, cw, JH, true);
    });
    const top = judges.length ? JH + gap : 0;
    rest.forEach((w, i) => {
      const ch = (H - top - gap * (rest.length - 1)) / rest.length;
      place(w, RX, top + i * (ch + gap), RW, ch, true);
    });
  }
  for (const w of wins) w.el.classList.toggle('is-focus', layout === 'focus' && w.id === focusId);
}

function place(w: Win, x: number, y: number, ww: number, hh: number, live: boolean) {
  const BAR = 28;
  const k = Math.min(ww / w.w, (hh - BAR) / w.h);
  const fw = w.w * k;
  const fh = w.h * k;
  Object.assign(w.el.style, { left: `${x}px`, top: `${y}px`, width: `${ww}px`, height: `${hh}px` });
  Object.assign(w.view.style, { width: `${fw}px`, height: `${fh}px`, left: `${(ww - fw) / 2}px` });
  w.iframe.style.transform = `scale(${k})`;
  w.el.classList.toggle('is-live', live);
}

new ResizeObserver(render).observe(area);
layoutKey.addEventListener('click', () => {
  layout = layout === 'focus' ? 'tile' : 'focus';
  set(LAYOUT, layout);
  render();
});
resetKey.addEventListener('click', () => location.reload());

/* ------------------------------------------------------------------ 房间：听主控台的 */

function judgeUrl(seat: number, dev: string): string {
  const c = room.creds;
  const token = c?.seats?.find((s) => s.seat === seat)?.token ?? '';
  const q = new URLSearchParams({ room: c?.roomId ?? '', seat: String(seat), token, d: dev });
  return `./judge.html?${q}`;
}

function nextSeat(): number {
  const used = new Set(wins.filter((w) => w.kind === 'judge').map((w) => w.seat));
  for (let s = 1; s <= 9; s++) if (!used.has(s)) return s;
  return 1;
}

addJudgeKey.addEventListener('click', () => {
  if (room.mode !== 'remote' || !room.creds) return;
  const seat = nextSeat();
  const w = openWin('judge', judgeUrl(seat, `sim-${seat}-${rand()}`), { title: `${seat} 号评委的手机`, tag: String(seat).padStart(2, '0'), seat });
  focusId = w.id;
  render();
});

function audUrl(dev: string): string {
  const q = new URLSearchParams({ room: room.creds?.roomId ?? '', a: room.audKey ?? '', d: dev });
  return `./audience.html?${q}`;
}

let audN = 0;
addAudKey.addEventListener('click', () => {
  if (room.mode !== 'remote' || !room.creds || !room.audKey) return;
  audN += 1;
  const w = openWin('audience', audUrl(`sim-aud-${audN}-${rand()}`), { title: `观众手机 ${audN}`, tag: `A${audN}` });
  focusId = w.id;
  render();
});

/* ------------------------------------------------------------------ 模拟观众 */

interface Fake {
  ws: WebSocket;
  me: AudienceMe | null;
  view: AudienceView | null;
  seq: number;
}
let crowd: Fake[] = [];
const crowdN = h('input', { class: 'inp num sm-crowd-n', value: '20', inputmode: 'numeric', 'aria-label': '模拟观众人数' }) as HTMLInputElement;
const crowdPct = h('input', { class: 'inp num sm-crowd-n', value: '20', inputmode: 'numeric', 'aria-label': '这一次投的比例' }) as HTMLInputElement;
const crowdConnect = key('连上', '', '开这么多条观众连接（每条一个设备编号）');
const crowdReady = key('全部准备', '', '所有模拟观众按「准备投票」（题与题之间才有用）');
const crowdVote = key('再投', '', '准备了、还没投的模拟观众里，再挑这么多比例（按准备人数算）的人投一票');
const crowdDrop = key('断开', '', '关掉所有模拟观众的连接');
const crowdStat = h('p', { class: 'note sm-crowd-st' });
// 观众选题（方案第 12.1 节）：点赞、三选一投票、投稿
const crowdLike = key('点赞', '', '每位模拟观众给题库里的题点赞，点到每人的上限（偏向前面几道，好看出点赞榜）');
const crowdPick = key('选题票', '', '三选一进行中：还没投这一轮的模拟观众里，按上面的比例（按连着的人数算）投一票，偏向 A');
const crowdSub = key('投 3 条稿', '', '挑 3 位模拟观众各投一条稿（有的带立场字），去主控台审');
/** 模拟观众看到的题库（服务器发的 pool） */
let crowdPool: PoolItem[] = [];
let subN = 0;
const SAMPLE_SUBS: [string, string, string][] = [
  ['食堂该不该取消辣菜窗口', '该', '不该'],
  ['班级群该不该禁止发表情包', '', ''],
  ['宿舍该不该统一熄灯', '该', '不该'],
  ['期末考试该不该开卷', '该开卷', '不该'],
  ['社团招新该不该面试', '', ''],
  ['大学该不该取消点名', '该', '不该'],
];

function crowdShow() {
  const open = crowd.filter((f) => f.ws.readyState === WebSocket.OPEN);
  const v = open.find((f) => f.view)?.view ?? null;
  const ready = open.filter((f) => f.me?.ready && f.me.seq === v?.live.seq).length;
  const voted = open.filter((f) => f.me?.voted && f.me.seq === v?.live.seq).length;
  const phase = v ? (v.live.win === 'ready' ? '题与题之间：可以准备' : v.live.win === 'topic' ? `本题进行中，观众票 ${v.live.awarded} / ${v.votes} 张` : '比赛结束') : '';
  const feat = v?.feat;
  const pick = v?.pick && !v.pick.winner ? `三选一第 ${v.pick.round} 轮：投了 ${v.pick.voters} 人` : '';
  crowdStat.textContent = !room.audKey
    ? '这个房间没开观众功能（建联网房间时在参数里打开「观众判决」或「观众选题」）。'
    : crowd.length
      ? feat && !feat.judge
        ? `连着 ${open.length} 人 · 只开了观众选题${pick ? ' · ' + pick : ''}`
        : `连着 ${open.length} 人 · 这一轮准备了 ${ready} 人 · 投了 ${voted} 人${phase ? ' · ' + phase : ''}${pick ? ' · ' + pick : ''}`
      : '还没连。连上以后：题与题之间按「全部准备」，开始本题以后按「再投」；开了观众选题还能点赞、投选题票、投稿。';
  for (const b of [crowdConnect, crowdReady, crowdVote, crowdDrop]) b.disabled = !room.audKey;
  crowdReady.disabled = crowdVote.disabled = !room.audKey || feat?.judge === false;
  crowdLike.disabled = !room.audKey || !feat?.likes;
  crowdPick.disabled = !room.audKey || !feat?.pick;
  crowdSub.disabled = !room.audKey || !feat?.submit;
}
let crowdTimer: ReturnType<typeof setTimeout> | null = null;
const crowdLater = () => {
  if (crowdTimer) return;
  crowdTimer = setTimeout(() => {
    crowdTimer = null;
    crowdShow();
  }, 150);
};

function crowdClose() {
  for (const f of crowd) {
    try {
      f.ws.close();
    } catch {
      /* ignore */
    }
  }
  crowd = [];
  crowdShow();
}

crowdConnect.addEventListener('click', () => {
  if (!room.creds || !room.audKey) return;
  crowdClose();
  const n = Math.max(1, Math.min(300, Number(crowdN.value) || 20));
  const base = apiBase().replace(/^http/, 'ws');
  const tag = rand();
  for (let i = 0; i < n; i++) {
    const q = new URLSearchParams({ role: 'audience', a: room.audKey, device: `crowd-${tag}-${i}` });
    const ws = new WebSocket(`${base}/api/rooms/${encodeURIComponent(room.creds.roomId)}/ws?${q}`);
    const f: Fake = { ws, me: null, view: null, seq: 0 };
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data as string) as ServerMsg;
      if (m.t === 'audience') {
        f.view = m.view;
        if (m.me) f.me = m.me;
        else if (f.me && f.me.seq !== m.view.live.seq) f.me = { seq: m.view.live.seq, ready: false, voted: false };
        crowdLater();
      } else if (m.t === 'pool') crowdPool = m.topics;
    };
    ws.onclose = crowdLater;
    crowd.push(f);
  }
  crowdShow();
});
crowdReady.addEventListener('click', () => {
  for (const f of crowd) if (f.ws.readyState === WebSocket.OPEN) f.ws.send(JSON.stringify({ t: 'ready', id: ++f.seq }));
});
crowdVote.addEventListener('click', () => {
  const v = crowd.find((f) => f.view)?.view;
  if (!v) return;
  const pool = crowd.filter((f) => f.ws.readyState === WebSocket.OPEN && f.me?.ready && !f.me.voted && f.me.seq === v.live.seq);
  const want = Math.round(((Number(crowdPct.value) || 0) / 100) * v.live.ready);
  pool.sort(() => Math.random() - 0.5);
  for (const f of pool.slice(0, want)) f.ws.send(JSON.stringify({ t: 'avote', id: ++f.seq }));
});
crowdDrop.addEventListener('click', crowdClose);
const openFakes = () => crowd.filter((f) => f.ws.readyState === WebSocket.OPEN);
crowdLike.addEventListener('click', () => {
  const v = crowd.find((f) => f.view)?.view;
  if (!v || !crowdPool.length) return;
  for (const f of openFakes()) {
    const mine = new Set(f.me?.likes ?? []);
    let guard = 0;
    while (mine.size < v.likesPer && mine.size < crowdPool.length && guard++ < 50) {
      // 偏向前面几道：平方分布
      const t = crowdPool[Math.floor(Math.random() * Math.random() * crowdPool.length)];
      if (mine.has(t.id)) continue;
      mine.add(t.id);
      f.ws.send(JSON.stringify({ t: 'like', topic: t.id, on: true, id: ++f.seq }));
    }
  }
});
crowdPick.addEventListener('click', () => {
  const v = crowd.find((f) => f.view)?.view;
  const pk = v?.pick;
  if (!pk || pk.winner || pk.closed) return;
  const free = openFakes().filter((f) => f.me?.pick?.round !== pk.round);
  const want = Math.round(((Number(crowdPct.value) || 0) / 100) * openFakes().length);
  free.sort(() => Math.random() - 0.5);
  // 偏向 A：权重 3 / 2 / 1
  const w = pk.cands.map((_, i) => pk.cands.length - i);
  const W = w.reduce((a, b) => a + b, 0);
  for (const f of free.slice(0, want)) {
    let x = Math.random() * W;
    let i = 0;
    while (i < w.length - 1 && (x -= w[i]) >= 0) i++;
    f.ws.send(JSON.stringify({ t: 'pick', topic: pk.cands[i].id, id: ++f.seq }));
  }
});
crowdSub.addEventListener('click', () => {
  const free = openFakes();
  for (let k = 0; k < 3 && free.length; k++) {
    const f = free[(subN * 7 + k * 5) % free.length];
    const [text, pro, con] = SAMPLE_SUBS[subN % SAMPLE_SUBS.length];
    subN++;
    f.ws.send(JSON.stringify({ t: 'submit', text: subN > SAMPLE_SUBS.length ? `${text}（${Math.ceil(subN / SAMPLE_SUBS.length)}）` : text, pro, con, id: ++f.seq }));
  }
});
crowdBox.append(
  h('div', { class: 'sm-row sm-crowd-r' }, crowdN, h('span', { class: 'note' }, '人'), crowdConnect, crowdReady),
  h('div', { class: 'sm-row sm-crowd-r' }, crowdPct, h('span', { class: 'note' }, '%'), crowdVote, crowdDrop),
  h('div', { class: 'sm-row sm-crowd-r' }, crowdLike, crowdPick, crowdSub),
  crowdStat,
);
crowdShow();

addCtl2Key.addEventListener('click', () => {
  if (wins.some((w) => w.kind === 'control2')) return;
  const w = openWin('control2', './control.html?sandbox&ns=sim2', { id: 'control2', title: '另一台电脑的主控台', tag: 'CTL 2' });
  focusId = w.id;
  render();
});

function showRoom() {
  roomBox.replaceChildren();
  const c = room.creds;
  if (!room.mode) {
    roomBox.append(h('p', { class: 'note' }, '还没有房间：在主控台里选单机或联网，建一个。'));
  } else if (room.mode === 'local') {
    roomBox.append(h('p', { class: 'note' }, '单机房间（另存一份，不碰平常用的）。单机模式没有评委手机，票由主控代投。主控台按 B 打开大屏。'));
  } else if (c) {
    const row = (label: string, value: string) => {
      const b = key('复制', 'sm-mini');
      b.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(value);
          flashCap(b, '已复制');
        } catch {
          flashCap(b, '复制不了');
        }
      });
      return h('div', { class: 'sm-kv' }, h('span', { class: 'sm-k' }, label), h('code', { class: 'sm-v' }, value), b);
    };
    roomBox.append(row('房间号', c.roomId), row('主控口令', c.controlKey));
    if (c.colo) roomBox.append(h('p', { class: 'note' }, `机房 ${c.colo}。`));
    roomBox.append(h('p', { class: 'note' }, '「＋ 评委手机」按座位顺序开；「＋ 另一台主控台」用上面两样凭口令加入。'));
    if (room.audKey) roomBox.append(h('p', { class: 'note' }, `开了观众功能（观众口令 ${room.audKey}）：「＋ 观众手机」开一台能点的，侧栏「模拟观众」开一群。`));
  }
  addJudgeKey.disabled = room.mode !== 'remote' || !room.creds;
  addAudKey.disabled = room.mode !== 'remote' || !room.creds || !room.audKey;
  crowdShow();
}

addEventListener('message', (e) => {
  if (e.origin !== location.origin) return;
  const d = e.data as { srcxSim?: boolean; kind?: string; mode?: 'local' | 'remote' | null; creds?: RemoteCreds | null; url?: string; key?: string };
  if (!d || !d.srcxSim) return;
  const from = wins.find((w) => w.iframe.contentWindow === e.source);
  if (!from || from.kind !== 'control') return; // 只认模拟器的主控台（另一台主控台只是来接管的）
  if (d.kind === 'room') {
    const before = room.creds?.roomId ?? null;
    const after = d.creds?.roomId ?? null;
    room = { mode: d.mode ?? null, creds: d.creds ?? null, audKey: before === after ? room.audKey : null };
    if (before && before !== after) {
      // 换了房间：旧房间的手机关掉（评委、观众、模拟观众），大屏跟着换
      for (const w of wins.filter((x) => x.kind === 'judge' || x.kind === 'audience')) closeWin(w.id);
      crowdClose();
      const scr = wins.find((x) => x.kind === 'screen');
      if (scr && room.creds?.screenKey) {
        scr.url = `./screen.html?${new URLSearchParams({ room: room.creds.roomId, key: room.creds.screenKey })}`;
        scr.iframe.src = scr.url;
      }
    }
    showRoom();
    render();
  } else if (d.kind === 'aud' && d.key) {
    room = { ...room, audKey: d.key };
    showRoom();
  } else if (d.kind === 'screen' && d.url) {
    // 主控台「打开大屏」：开在模拟器里
    const url = new URL(d.url, location.href);
    const rel = `./screen.html${url.search}`;
    let scr = wins.find((x) => x.kind === 'screen');
    if (scr) {
      scr.url = rel;
      scr.iframe.src = rel;
    } else scr = openWin('screen', rel, { id: 'screen', title: '大屏', tag: 'SCR' });
    focusId = scr.id;
    render();
  }
});

/* ------------------------------------------------------------------ 开场 */

openWin('control', './control.html?sandbox&ns=sim', { id: 'control', title: '主控台', tag: 'CTL' });
openWin('home', './index.html', { id: 'home', title: '入口页', tag: 'HOME' });
showRoom();
render();

// 调试用
(window as unknown as { __sim: unknown }).__sim = { wins, get room() { return room; }, get crowd() { return crowd; } };
