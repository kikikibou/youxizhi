/**
 * 观众页。观众扫大屏上的二维码进来，按这场开了的功能分成几页（开了两项以上时顶上有切换键）：
 * - 判决（方案第 11 节）：每道题开始前按「准备投票」，题目开始以后按「投一票」，每人每题 1 次；
 * - 选题（第 12.1 节）：三选一进行中时投备选，平时给题库里的题点赞（topics.ts）；
 * - 投稿（第 12.1 节）：写题目给主持人审（topics.ts）。
 * 三选一开始时自动切到「选题」，题目开始时自动切回「判决」。
 * 网址：audience.html?room=房间号&a=观众口令。?demo=arm|armed|vote|voted|late|off|full|wait|closed|done|ended|bye 是演示（截图、导览用，不连服务器）；
 * 观众选题的演示：?demo=likes|pick|picked|pickdone|picktie|submit|submitted（加 &only=1 = 没开观众判决）。
 * 不用框架：手机上（尤其微信里）越快打开越好。连接用 transport/remote.ts 的 Conn（会自己重连、回前台立刻检查）。
 */

import '../fonts-aud.css';
// 辩题、比赛名是运行时的字：子集里没有的按需加载 Noto Sans SC 的分片
import '@fontsource-variable/noto-sans-sc';
import '../control/parts.css';
import './style.css';
import type { AudienceMe, AudienceView, ClientMsg, ServerMsg } from '../shared/protocol.ts';
import { Conn, deviceId, type LinkState } from '../transport/remote.ts';
import { demoView } from './demo.ts';
import { buildTopics, type Res } from './topics.ts';
import { alignMe, progressText, SCOPE_TEXT, status, type Status } from './view.ts';
import { installErrorReport } from '../transport/report.ts';

// 公测：页面报错发给服务器的日志（不带个人信息，见 transport/report.ts）
installErrorReport();

const q = new URLSearchParams(location.search);
const app = document.getElementById('app')!;

/* ================================================================== 搭界面（只搭一次，之后只改字和 class） */

function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}
const screws = (el: HTMLElement) => {
  for (const c of ['tl', 'tr', 'bl', 'br']) el.appendChild(h('span', `dz ${c}`));
};

const root = h('div', 'au');
app.appendChild(root);

// 顶上：观众 · 比赛名 · 第几关 · 辩题
const head = h('header', 'pn au-hd');
screws(head);
const headRow = h('div', 'au-hd-r');
const tag = h('span', 'stk');
tag.append(h('b', '', 'AUD'), h('span', 'cn', '观众'));
const title = h('span', 'au-title');
const lvl = h('span', 'au-lvl');
const lvlN = h('b', 'au-lvl-n');
const lvlOf = h('span', 'au-lvl-of');
lvl.append(h('span', 'au-lvl-cn', '第'), lvlN, lvlOf, h('span', 'au-lvl-cn', '关'));
headRow.append(tag, title, lvl);
const topicBz = h('div', 'bz au-topic');
const topicGls = h('div', 'gls');
const topicT = h('p', 'au-topic-t');
// 观众投稿审过、被抽中的题：辩题屏角上贴一张「观众题」标签
const topicTag = h('span', 'au-tag au-topic-tag', '观众题');
topicGls.append(topicT, topicTag, h('span', 'refl'));
topicBz.appendChild(topicGls);
const phaseRow = h('div', 'au-phase');
const PHASES: [string, string][] = [
  ['ready', '题与题之间'],
  ['PLAY', '闯关中'],
  ['BONUS', '奖励时间'],
  ['paused', '暂停'],
];
const phaseLamps = PHASES.map(([k, t]) => {
  const l = h('span', 'lamp', t);
  l.dataset.k = k;
  phaseRow.appendChild(l);
  return l;
});
head.append(headRow, topicBz, phaseRow);

// 分页键：开了两项以上的观众功能才出现（判决 / 选题 / 投稿）
type Tab = 'judge' | 'topics' | 'submit';
const TAB_NAME: [Tab, string, string][] = [
  ['judge', '判决', 'VOTE'],
  ['topics', '选题', 'PICK'],
  ['submit', '投稿', 'SUBMIT'],
];
const tabsBar = h('nav', 'au-tabs');
const tabKeys = new Map<Tab, { btn: HTMLButtonElement; dot: HTMLElement }>();
for (const [k, cn, en] of TAB_NAME) {
  const btn = h('button', 'key au-tab');
  btn.type = 'button';
  const cap = h('span', 'cap');
  const dot = h('span', 'dot');
  const lg = h('span', 'lg');
  lg.append(cn, h('small', '', en));
  cap.append(dot, lg);
  btn.appendChild(cap);
  btn.onclick = () => {
    tab = k;
    draw();
  };
  tabsBar.appendChild(btn);
  tabKeys.set(k, { btn, dot });
}

// 中间：状态 + 带保护罩的大键
const main = h('section', 'pn au-main au-sec-judge');
screws(main);
const stLamp = h('span', 'lamp au-st-lamp');
const stTitle = h('h1', 'au-st-t');
const stHead = h('div', 'au-st');
stHead.append(stLamp, stTitle);
const stSub = h('p', 'au-st-sub');
const sw = h('div', 'au-sw');
const btn = h('button', 'au-key');
btn.type = 'button';
const keyCap = h('span', 'au-cap');
const keyCn = h('span', 'au-cap-cn');
const keyEn = h('span', 'au-cap-en');
keyCap.append(keyCn, keyEn);
const cover = h('span', 'au-cv');
const coverCn = h('span', 'au-cv-cn', '准备投票');
const coverEn = h('span', 'au-cv-en', 'ARM · 报名这道题');
cover.append(h('span', 'au-cv-hinge'), coverCn, coverEn);
btn.append(keyCap, cover);
sw.appendChild(btn);
const msg = h('p', 'au-msg');
main.append(stHead, stSub, sw, msg);

// 下面：观众票进度
const meter = h('section', 'pn au-meter au-sec-judge');
screws(meter);
const mHead = h('div', 'pn-h');
const mEng = h('span', 'eng');
mEng.append(document.createTextNode('观众票'), h('span', 'eng-en', 'Audience votes'));
const mCount = h('span', 'au-m-count');
mHead.append(mEng, mCount);
const gauge = h('div', 'au-g');
const gFill = h('span', 'au-g-fill');
const gTicks = h('span', 'au-g-ticks');
gauge.append(gFill, gTicks);
const mText = h('p', 'au-m-t');
const lampsRow = h('div', 'au-m-lamps');
const scopeNote = h('p', 'note au-scope');
meter.append(mHead, gauge, mText, lampsRow, scopeNote);

// 最下：连接、复制链接
const foot = h('footer', 'au-ft');
const linkDot = h('span', 'dot');
const linkT = h('span', 'au-ft-t');
const copyBtn = h('button', 'key key-s');
copyBtn.type = 'button';
copyBtn.appendChild(h('span', 'cap', '复制链接'));
const ftNote = h('p', 'note au-ft-note', '微信里打不开或一直连不上：复制链接，到手机浏览器里打开。');
const ftRow = h('div', 'au-ft-r');
ftRow.append(linkDot, linkT, copyBtn);
foot.append(ftRow, ftNote);

// 断开（房间不存在、链接不对……）
const byeBox = h('section', 'pn au-bye');
screws(byeBox);
const byeT = h('h1', 'au-st-t');
const byeP = h('p', 'au-st-sub');
const byeK = h('button', 'key key-l');
byeK.type = 'button';
byeK.appendChild(h('span', 'cap', '重新连接'));
byeK.onclick = () => location.reload();
byeBox.append(byeT, byeP, byeK);

// 选题、投稿（topics.ts）：按下去发给服务器，成功了震一下、闪一下
const T = buildTopics(h, screws, {
  like: (topic, on) => sendMsg({ t: 'like', topic, on }),
  pick: (topic) => sendMsg({ t: 'pick', topic }),
  submit: (text, pro, con) => sendMsg({ t: 'submit', text, pro, con }),
  pop: (el) => {
    try {
      navigator.vibrate?.(12);
    } catch {
      /* 不支持震动 */
    }
    el.classList.remove('pop');
    void el.offsetWidth;
    el.classList.add('pop');
  },
});

root.append(head, tabsBar, main, meter, ...T.sections, foot, byeBox);

/* ================================================================== 状态 → 画面 */

let view: AudienceView | null = null;
let me: AudienceMe | null = null;
let link: LinkState = 'connecting';
let busy = false;
let lastKind = '';
let flash = '';
/** 现在看的是哪一页；null = 还没定（第一次收到状态时按情况挑）。?tab= 指定一页（截图用） */
let tab: Tab | null = (['judge', 'topics', 'submit'] as const).find((t) => t === q.get('tab')) ?? null;
/** 上一次自动切页时的情况（三选一第几轮、第几道题开始），变了才再自动切；null = 第一次不自动切（指定了 ?tab=） */
let autoKey: string | null = tab ? null : '';

function setLampTone(el: HTMLElement, tone: string, on: boolean) {
  el.className = el.className.replace(/\s?on(-\w+)?/g, '');
  if (on && tone !== 'off') el.classList.add('on', `on-${tone}`);
}

function draw() {
  if (!view) {
    root.dataset.k = 'loading';
    stTitle.textContent = '正在连接…';
    stSub.textContent = '';
    return;
  }
  const v = view;
  const m = alignMe(me, v.live.seq);
  const st: Status = status(v, m);

  T.setView(v, me);
  // 分页：开了哪几项就有哪几页；三选一开始时切到「选题」，题目开始时切回「判决」
  const f = v.feat ?? { judge: true, likes: false, pick: false, submit: false };
  const tabs: Tab[] = [];
  if (f.judge) tabs.push('judge');
  if (f.likes || f.pick) tabs.push('topics');
  if (f.submit) tabs.push('submit');
  const playing = v.phase === 'PLAY' || v.phase === 'BONUS';
  const key = T.pickOpen() ? `pick:${v.pick?.round}` : playing ? `play:${v.live.seq}` : '';
  if (autoKey === null) autoKey = key;
  else if (key !== autoKey) {
    autoKey = key;
    if (T.pickOpen() && tabs.includes('topics')) tab = 'topics';
    else if (playing && tabs.includes('judge')) tab = 'judge';
  }
  if (!tab || !tabs.includes(tab)) tab = tabs[0] ?? 'judge';
  root.dataset.tab = tab;
  tabsBar.hidden = tabs.length < 2;
  for (const [k, { btn, dot }] of tabKeys) {
    btn.hidden = !tabs.includes(k);
    btn.classList.toggle('is-sel', k === tab);
    btn.setAttribute('aria-pressed', k === tab ? 'true' : 'false');
    // 灯：这一页有事要做（判决：能准备 / 能投；选题：三选一还没投）
    const want = k === 'judge' ? st.live : k === 'topics' ? T.attention() : false;
    dot.className = `dot ${want && k !== tab ? (k === 'judge' && !st.cover ? 'dot-blue' : 'dot-amber') : ''}`;
  }

  root.dataset.k = st.kind;
  root.classList.toggle('is-cover', st.cover);
  root.classList.toggle('is-live', st.live && !busy);
  root.classList.toggle('is-busy', busy);

  title.textContent = v.title || '双人成行';
  lvlN.textContent = String(v.level || 1);
  lvlOf.textContent = `/${v.targetLevels}`;
  topicT.textContent = v.topic ?? (v.phase === 'LOBBY' ? '比赛还没开始' : v.pick && !v.pick.winner ? '正在三选一…' : '正在抽题…');
  topicT.classList.toggle('is-none', !v.topic);
  topicTag.hidden = !v.topic || !v.topicAud;
  const ph = v.live.win === 'ready' ? 'ready' : v.phase;
  for (const l of phaseLamps) {
    const k = l.dataset.k!;
    const on = k === 'paused' ? v.paused : k === ph;
    setLampTone(l, k === 'BONUS' ? 'amber' : k === 'paused' ? 'white' : k === 'PLAY' ? 'white' : 'amber', on);
  }

  setLampTone(stLamp, st.lamp.tone, true);
  stLamp.textContent = st.lamp.text;
  stTitle.textContent = st.title;
  stSub.textContent = st.sub;
  keyCn.textContent = busy ? '发送中…' : st.key.cn;
  keyEn.textContent = st.key.en;
  coverCn.textContent = busy && st.cover ? '发送中…' : '准备投票';
  btn.disabled = !st.live || busy;
  btn.setAttribute('aria-label', st.cover ? '准备投票' : st.key.cn);
  if (st.kind !== lastKind) {
    // 换了状态，上一条提示就过时了
    if (lastKind) msg.textContent = flash;
    flash = '';
    lastKind = st.kind;
  }

  // 观众票
  const L = v.live;
  mCount.innerHTML = '';
  const b = h('b', '', String(L.awarded));
  mCount.append(b, document.createTextNode(` / ${v.votes} 张`));
  const R = Math.max(1, L.ready);
  const frac = L.win !== 'ready' ? Math.min(1, L.voters / R) : 0;
  gFill.style.transform = `scaleX(${frac.toFixed(4)})`;
  gauge.classList.toggle('is-ready', L.win === 'ready');
  if (gTicks.childElementCount !== L.needs.length || gTicks.dataset.k !== L.needs.join(',') + '|' + L.ready) {
    gTicks.innerHTML = '';
    gTicks.dataset.k = L.needs.join(',') + '|' + L.ready;
    L.needs.forEach((n, i) => {
      const t = h('span', 'au-g-tk');
      t.style.left = `${Math.min(100, (n / R) * 100).toFixed(2)}%`;
      t.appendChild(h('em', '', String(i + 1)));
      gTicks.appendChild(t);
    });
  }
  [...gTicks.children].forEach((t, i) => t.classList.toggle('is-got', i < L.awarded));
  mText.textContent = progressText(v);
  if (lampsRow.childElementCount !== v.votes) {
    lampsRow.innerHTML = '';
    for (let i = 0; i < v.votes; i++) {
      const l = h('span', 'lamp au-m-lamp');
      l.innerHTML = `<b>${i + 1}</b><small>${Math.round((v.ratios[i] ?? 0) * 100)}%</small>`;
      lampsRow.appendChild(l);
    }
  }
  [...lampsRow.children].forEach((l, i) => {
    const got = i < L.counted;
    const lost = !got && i < L.awarded;
    setLampTone(l as HTMLElement, lost ? 'white' : 'blue', L.win !== 'ready' && (got || lost));
  });
  scopeNote.textContent = `这场的观众票：${SCOPE_TEXT[v.scope]}。`;
}

function drawLink() {
  linkDot.className = `dot ${link === 'open' ? 'dot-green' : link === 'closed' ? 'dot-red' : 'dot-amber'}`;
  linkT.textContent = link === 'open' ? '已连接' : link === 'closed' ? '已断开' : link === 'reconnecting' ? '重连中…' : '连接中…';
  root.classList.toggle('is-offline', link !== 'open');
}

function bye(titleText: string, body: string, retry = true) {
  root.dataset.k = 'bye';
  root.classList.add('is-bye');
  byeT.textContent = titleText;
  byeP.textContent = body;
  byeK.hidden = !retry;
}

/* ================================================================== 数据 */

type Send = (t: 'ready' | 'avote') => Promise<Res>;
let send: Send = async () => ({ ok: false, message: '没有连接' });
/** 选题、投稿的消息（like / pick / submit），id 由连接补上 */
type TopicMsg = { t: 'like'; topic: string; on: boolean } | { t: 'pick'; topic: string } | { t: 'submit'; text: string; pro: string; con: string };
let sendMsg: (m: TopicMsg) => Promise<Res> = async () => ({ ok: false, message: '没有连接' });

btn.onclick = async () => {
  if (!view || busy) return;
  const st = status(view, alignMe(me, view.live.seq));
  if (!st.live) return;
  busy = true;
  msg.textContent = '';
  draw();
  const r = await send(st.cover ? 'ready' : 'avote');
  busy = false;
  if (r.ok) {
    try {
      navigator.vibrate?.(st.cover ? 12 : [10, 40, 18]);
    } catch {
      /* 不支持震动 */
    }
    root.classList.remove('pop');
    void root.offsetWidth;
    root.classList.add('pop');
  } else {
    msg.textContent = r.message ?? '没成功，再按一次试试';
  }
  draw();
};

copyBtn.onclick = async () => {
  const url = location.href;
  let ok = false;
  try {
    await navigator.clipboard.writeText(url);
    ok = true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = url;
    document.body.appendChild(ta);
    ta.select();
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    ta.remove();
  }
  msg.textContent = ok ? '链接已复制：到手机浏览器里粘贴打开' : '复制失败：请长按地址栏手动复制';
};

const demo = q.get('demo');
const room = q.get('room');
const key = q.get('a');

if (demo !== null) {
  const only = q.get('only') === '1';
  const d = demoView(demo || 'vote', only);
  if (d.bye) bye(d.bye.title, d.bye.body);
  else {
    view = d.view;
    me = d.me;
    link = 'open';
    if (d.pool) T.setPool(d.pool);
    if (d.likes) T.setLikes(d.likes);
    // 演示：选题、投稿按了就在本机改
    sendMsg = async (m) => {
      await new Promise((r) => setTimeout(r, 250));
      const cur: AudienceMe = { ...me!, likes: [...(me?.likes ?? [])], subs: [...(me?.subs ?? [])] };
      if (m.t === 'like') cur.likes = m.on ? [...cur.likes!, m.topic] : cur.likes!.filter((x) => x !== m.topic);
      if (m.t === 'pick' && view?.pick) {
        const prev = cur.pick?.round === view.pick.round ? cur.pick.topic : null;
        const counts = view.pick.cands.map((c, i) => view!.pick!.counts[i] + (c.id === m.topic ? 1 : 0) - (c.id === prev ? 1 : 0));
        view = { ...view, pick: { ...view.pick, counts, voters: view.pick.voters + (prev ? 0 : 1) } };
        cur.pick = { round: view.pick!.round, topic: m.topic };
      }
      if (m.t === 'submit') cur.subs = [...cur.subs!, { sid: 99, text: m.text, pro: m.pro, con: m.con, status: 'pending', t: Date.now() }];
      me = cur;
      draw();
      return { ok: true };
    };
    send = async (t) => {
      // 演示：按了就往下一个状态走
      await new Promise((r) => setTimeout(r, 350));
      const next = demoView(t === 'ready' ? 'armed' : 'voted');
      if ('view' in next) {
        view = next.view;
        me = next.me;
      }
      return { ok: true };
    };
  }
  drawLink();
  draw();
} else if (!room || !key) {
  bye('链接不完整', '请重新扫大屏上的二维码，或者找主办方要观众链接。', false);
} else {
  const conn = new Conn({
    // d=：模拟器里每台观众手机用自己的设备编号（同一个浏览器里 localStorage 是共用的）
    path: () => `/api/rooms/${encodeURIComponent(room)}/ws?${new URLSearchParams({ role: 'audience', a: key, device: q.get('d') || deviceId() })}`,
    reloadWhenStuck: true,
    onLink: (l) => {
      link = l;
      drawLink();
    },
    onMessage: (m: ServerMsg) => {
      if (m.t === 'audience') {
        view = m.view;
        if (m.me) me = m.me;
        draw();
      } else if (m.t === 'pool') {
        T.setPool(m.topics);
      } else if (m.t === 'likes') {
        T.setLikes(m.likes);
      } else if (m.t === 'bye') {
        const T: Record<string, [string, string]> = {
          'no-room': ['房间不存在', '房间号不对，或者比赛已经结束、房间关了。'],
          'bad-key': ['观众链接不对', '请重新扫大屏上的二维码。'],
          'no-audience': ['这场没有观众环节', '这场比赛没有开观众投票，也没有开观众选题，安心看比赛就好。'],
          busy: ['人太多了', '现在连进来的观众太多，过一会儿再试。'],
        };
        const [t, b] = T[m.code] ?? ['连接断开了', m.message];
        bye(t, b, m.code === 'busy' || !(m.code in T));
      }
    },
  });
  send = (t) => conn.request((id) => ({ t, id }));
  sendMsg = (m) => conn.request((id) => ({ ...m, id }) as ClientMsg);
  drawLink();
  draw();
}

// 调试用
(window as unknown as { __aud: unknown }).__aud = { get view() { return view; }, get me() { return me; } };
