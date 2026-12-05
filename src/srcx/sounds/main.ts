/**
 * 「双人成行」音效试听页（/srcx/sounds.html）。站主 2026-11-29 选了 A，大屏默认用它；B、C 留着对比。
 * 声音全在 ../screen/sound.ts 里合成；这一页只摆按钮。大屏怎么开见页面最下面。
 * 选的那套、音量、来票声记在本机（localStorage），读写失败就用默认值。
 */

import '../fonts.css';
import '../control/parts.css';
import './style.css';
import { createSound, isSetId, type Cue, type CueArg, type SetId } from '../screen/sound.ts';

/* ------------------------------------------------------------------ 文案 */

const SETS: { id: SetId; name: string; en: string; note: string }[] = [
  { id: 'a', name: '舱内提示', en: 'CHIME', note: '大屏在用这套（站主选的）' },
  { id: 'b', name: '仪表蜂鸣', en: 'BEEP', note: '干净、短促，像仪表在报数' },
  { id: 'c', name: '和弦', en: 'CHORD', note: '暖一些的叠音，大事件是一个短和弦' },
];

/** 灯色跟大屏一样，一种颜色一种意思：蓝 = 票，琥珀 = 引信 / 注意，红 = 告警，绿 = 复活，橙 = 过关，白 = 其他提示 */
type Lamp = 'white' | 'blue' | 'amber' | 'red' | 'green' | 'orange';
interface Row {
  /** grace = 整段读秒（开始 + 每秒一下） */
  cue: Cue;
  name: string;
  code: string;
  when: string;
  lamp: Lamp;
}
interface Group {
  title: string;
  en: string;
  note?: string;
  rows: Row[];
}

const GROUPS: Group[] = [
  {
    title: '大事件',
    en: 'MAJOR',
    rows: [
      { cue: 'crossed', name: '过线', code: 'crossed', lamp: 'amber', when: '票数够了，票数条变成引信，进入奖励时间。' },
      { cue: 'cleared', name: '过关', code: 'cleared', lamp: 'orange', when: '引信烧完（没续满），或主控强制过关。' },
      { cue: 'perfect', name: '完美过关', code: 'cleared · perfect', lamp: 'orange', when: '引信续满了格数上限，再自然烧完。' },
      { cue: 'won', name: '通关', code: 'won', lamp: 'orange', when: '过完最后一题，主控按下一题。' },
      { cue: 'lost', name: '失败', code: 'lost', lamp: 'red', when: '双方都倒地，读秒走完。' },
      { cue: 'down', name: '倒地', code: 'down', lamp: 'red', when: '发言方的时间走到 00:00。' },
      { cue: 'revive', name: '复活', code: 'revive', lamp: 'green', when: '奖励时间里对方发言，倒地一方的剩余时间回复、又有了时间。' },
    ],
  },
  {
    title: '提醒',
    en: 'CAUTION',
    rows: [
      { cue: 'lastCell', name: '最后一格', code: 'lastCell', lamp: 'amber', when: '奖励时间里引信只剩一格。续上又烧到最后一格，会再响。' },
      { cue: 'grace', name: '读秒', code: 'grace', lamp: 'red', when: '双方都倒地，5 秒读秒开始，之后每秒一下（这里连着放完 5 秒）。暂停时停。' },
      { cue: 'lowTime', name: '时间告急', code: '大屏推算', lamp: 'amber', when: '发言方的剩余时间跌破告急线（默认 30 秒）的那一下。' },
      {
        cue: 'countdown',
        name: '最后 5 秒',
        code: '大屏推算',
        lamp: 'red',
        when: '发言方的时间走到最后 5 秒：剩 5、4、3、2 秒各「嗒」一下（硬一点的槌，短、脆，不带回声），最后 1 秒高一格、长一点，归零是倒地。暂停时停；主控把时间改到 5 秒以内的那一下不响，之后走起来照样倒数。试听：5 到 1，再倒地。',
      },
    ],
  },
  {
    title: '随机事件',
    en: 'RANDOM EVENTS',
    note: '设置里开了随机事件才会有（方案第 12.2 节）。主持人取消、撤销的不出声。短兵相接里一方的钟开始走双倍时，响一下「时间告急」。',
    rows: [
      { cue: 'evAlarm', name: '事件警报', code: 'evAlarm', lamp: 'red', when: '要出一张随机事件卡：大屏红灯转 2 秒、所有钟停。B5 / F#5 两个音来回敲，底下一抖一抖地铺着。' },
      { cue: 'evCrisis', name: '揭晓 · 危机', code: 'evReveal · crisis', lamp: 'red', when: '翻出一张危机卡（立场互换、发言锁定、门槛上调、短兵相接、白金时刻）：往下走的三个音，底下一沉。' },
      { cue: 'evChance', name: '揭晓 · 机遇', code: 'evReveal · chance', lamp: 'amber', when: '翻出一张机遇卡（评委回满、双倍票、急救包、门槛下调、引信冻结）：往上走的四个音，带一点亮光。' },
      { cue: 'evChallenge', name: '揭晓 · 挑战', code: 'evReveal · challenge', lamp: 'blue', when: '翻出限时挑战：停在一个悬着的和弦上，等结果。' },
      { cue: 'evSuccess', name: '挑战成功', code: 'evEnd · success', lamp: 'green', when: '限时挑战在时间内拿够了票（过线 −2）。' },
      { cue: 'evFail', name: '挑战失败', code: 'evEnd · fail', lamp: 'red', when: '限时挑战的时间到了还没拿够票（过线 +2）。' },
      { cue: 'evUnlock', name: '事件解除', code: 'evEnd', lamp: 'white', when: '发言锁定解开、双倍票 / 引信冻结的时间到了：两下很轻的音，像松开一个卡扣。过线时结束的不另外响（过线自己有声音）。' },
    ],
  },
  {
    title: '轻提示',
    en: 'ADVISORY',
    rows: [
      { cue: 'matchStart', name: '开赛', code: 'matchStart', lamp: 'white', when: '主控按开始比赛，同时抽出第一题：先起一层铺底，跟着辩题屏滚轮的「嗒嗒」，停住时响开赛的三个音（抽题声不另外响）。' },
      { cue: 'draw', name: '抽题', code: 'draw', lamp: 'white', when: '下一题、重抽，或主控手动输入题目。辩题屏像老虎机滚一下：每过一张题卡轻轻「嗒」一下，越来越慢，1.3 秒停住时一声落定。' },
      { cue: 'topicStart', name: '本题开始', code: 'topicStart', lamp: 'white', when: '主控按开始本题。' },
      { cue: 'skip', name: '跳题', code: 'skip', lamp: 'white', when: '一方用掉跳题权，直接换下一题。大屏先亮 1.5 秒「正方跳题」再滚出新题，滚轮声跟着那时候响。试听：跳题，1.5 秒后滚出新题。' },
      { cue: 'pause', name: '暂停', code: 'pause', lamp: 'white', when: '主控按暂停。' },
      { cue: 'resume', name: '继续', code: 'resume', lamp: 'white', when: '主控取消暂停。' },
    ],
  },
  {
    title: '来票',
    en: 'VOTES',
    note: '大屏上默认开着；嫌吵可以关掉上面的「来票声」，或者大屏网址加 &votes=0。这里的试听键不管开没开都能听。',
    rows: [
      {
        cue: 'vote',
        name: '来票',
        code: 'vote',
        lamp: 'blue',
        when: '闯关阶段评委投出一票：落地时软槌敲出三个音往上走的小琶音，一票比一票高（从 G4 到 A5，评委再多也不会更高）；越接近过线槌越硬、越亮、越厚，琶音也快一点。只差一票时停在一个没落地的和声上（最高 B5），底下轻轻一抖一抖，过线的那一下把它接回来。试听：连着放 10 票，再过线（11 票过线）。',
      },
      {
        cue: 'fuse',
        name: '续引信',
        code: 'vote · BONUS',
        lamp: 'amber',
        when: '奖励时间里来票，引信加一格：也是软槌敲的三个音往上的小琶音（D5 到 A5），引信越满越高、越亮；续到满格时再轻轻扬一下，带一串软的亮音。试听：12、18、24 格，再续满 30 格。',
      },
      {
        cue: 'audVote',
        name: '观众票',
        code: 'vote · audience',
        lamp: 'blue',
        when: '开了观众投票的场次，准备投票的观众里投了的人到了一张观众票的比例：先是台下「噼噼啪啪」一阵很轻的软音，再接和评委来票同一级的小琶音（听得出是同一件事，又听得出是台下来的）。试听：开了观众票、过线 13 票时的第 4、8、12 票。',
      },
      {
        cue: 'audFuse',
        name: '观众票 · 续引信',
        code: 'vote · audience · BONUS',
        lamp: 'amber',
        when: '奖励时间里到了一张观众票，引信加一格：台下一阵软音，再接续引信的小琶音。试听：14、15、16 格。',
      },
    ],
  },
];

const SILENT = [
  '评委回票（recharge）',
  '换人发言（speaker）',
  '最后一格解除、读秒取消',
  '主控减票、撤销、改时间',
  '主控改时间引起的倒地和复活',
  '主控把时间改到 5 秒以内的那一下（之后真走起来照样倒数）',
];

/** 读秒：开始 + 剩 4、3、2 秒各一下 + 最后 1 秒（大屏上每一秒跟着读秒走，这里按 1 秒一下排） */
type Step = [number, Cue, CueArg?];

const GRACE: Step[] = [
  [0, 'grace'],
  [1, 'graceTick'],
  [2, 'graceTick'],
  [3, 'graceTick'],
  [4, 'graceLast'],
];

/** 来票：11 票过线，第 1 到第 10 票一票一票来，然后过线 */
const VOTE_RUN: Step[] = [
  ...Array.from({ length: 10 }, (_, i): Step => [i * 0.62, 'vote', { k: i + 1, n: 11 }]),
  [10 * 0.62 + 0.25, 'crossed'],
];
/** 续引信：引信上限 30 格 */
const FUSE_RUN: Step[] = [
  [0, 'fuse', { k: 12, n: 30 }],
  [0.9, 'fuse', { k: 18, n: 30 }],
  [1.8, 'fuse', { k: 24, n: 30 }],
  [2.9, 'fuse', { k: 30, n: 30 }],
];
/** 最后 5 秒：剩 5、4、3、2 秒，最后 1 秒，然后归零倒地 */
const COUNT_RUN: Step[] = [
  ...[5, 4, 3, 2].map((k, i): Step => [i, 'countdown', { k, n: 5 }]),
  [4, 'countdownLast', { k: 1, n: 5 }],
  [5, 'down'],
];
/** 跳题：大屏先亮 1.5 秒「正方跳题」，再滚出新题 */
const SKIP_RUN: Step[] = [
  [0, 'skip'],
  [1.5, 'draw'],
];
/** 观众票：开了观众票的题过线 13 票 */
const AUD_RUN: Step[] = [
  [0, 'audVote', { k: 4, n: 13 }],
  [1.1, 'audVote', { k: 8, n: 13 }],
  [2.2, 'audVote', { k: 12, n: 13 }],
];
const AUD_FUSE_RUN: Step[] = [
  [0, 'audFuse', { k: 14, n: 30 }],
  [1.0, 'audFuse', { k: 15, n: 30 }],
  [2.0, 'audFuse', { k: 16, n: 30 }],
];
const DEMO: Partial<Record<Cue, Step[]>> = { vote: VOTE_RUN, fuse: FUSE_RUN, audVote: AUD_RUN, audFuse: AUD_FUSE_RUN, countdown: COUNT_RUN, skip: SKIP_RUN };

const SEQS: { name: string; note: string; steps: Step[] }[] = [
  {
    name: '一道题',
    note: '抽题 → 开始 → 来票（从第 7 票到只差一票）→ 过线 → 续一格 → 最后一格 → 过关',
    steps: [
      [0, 'draw'],
      [2.6, 'topicStart'],
      [3.8, 'vote', { k: 7, n: 11 }],
      [4.5, 'vote', { k: 8, n: 11 }],
      [5.1, 'vote', { k: 9, n: 11 }],
      [5.9, 'vote', { k: 10, n: 11 }],
      [7.1, 'crossed'],
      [8.7, 'fuse', { k: 12, n: 30 }],
      [10.0, 'lastCell'],
      [11.9, 'cleared'],
    ],
  },
  {
    name: '倒地到失败',
    note: '告急 → 最后 5 秒 → 一方倒地 → 另一方倒地，读秒 5 秒 → 失败',
    steps: [
      [0, 'lowTime'],
      [1.4, 'countdown', { k: 5, n: 5 }],
      [2.4, 'countdown', { k: 4, n: 5 }],
      [3.4, 'countdown', { k: 3, n: 5 }],
      [4.4, 'countdown', { k: 2, n: 5 }],
      [5.4, 'countdownLast', { k: 1, n: 5 }],
      [6.4, 'down'],
      [8.4, 'down'],
      [8.85, 'grace'],
      [9.4, 'graceTick'],
      [10.4, 'graceTick'],
      [11.4, 'graceTick'],
      [12.4, 'graceLast'],
      [13.4, 'lost'],
    ],
  },
  {
    name: '随机事件',
    note: '警报 2 秒 → 揭晓限时挑战 → 挑战成功；再来一张：警报 → 揭晓危机 → 解除',
    steps: [
      [0, 'evAlarm'],
      [2, 'evChallenge'],
      [5, 'evSuccess'],
      [8, 'evAlarm'],
      [10, 'evCrisis'],
      [13, 'evUnlock'],
    ],
  },
  {
    name: '完美过关到通关',
    note: '过线 → 倒地方复活 → 续两格 → 完美过关 → 通关',
    steps: [
      [0, 'crossed'],
      [1.4, 'revive'],
      [2.4, 'fuse', { k: 29, n: 30 }],
      [3.0, 'fuse', { k: 30, n: 30 }],
      [4.6, 'perfect'],
      [7.6, 'won'],
    ],
  },
];

const CUE_ROW = new Map<Cue, Row>();
for (const g of GROUPS) for (const r of g.rows) CUE_ROW.set(r.cue, r);
/** 归到别的行上亮灯的音效（读秒的每一秒、倒数的最后一秒） */
const TICK_ROW: Partial<Record<Cue, Cue>> = { graceTick: 'grace', graceLast: 'grace', countdownLast: 'countdown' };

/* ------------------------------------------------------------------ 设置（本机记住） */

// 换了名字：站主定了 A、来票声改成默认开，旧的设置不要了
const STORE = 'srcx-sounds-2';
interface Prefs {
  set: SetId;
  vol: number;
  votes: boolean;
}
function loadPrefs(): Prefs {
  const p: Prefs = { set: 'a', vol: 80, votes: true };
  try {
    const raw = JSON.parse(localStorage.getItem(STORE) || '{}') as Partial<Prefs>;
    if (typeof raw.set === 'string' && isSetId(raw.set)) p.set = raw.set;
    if (typeof raw.vol === 'number' && raw.vol >= 0 && raw.vol <= 100) p.vol = Math.round(raw.vol);
    if (typeof raw.votes === 'boolean') p.votes = raw.votes;
  } catch {
    /* 用默认值 */
  }
  return p;
}
function savePrefs() {
  try {
    localStorage.setItem(STORE, JSON.stringify(prefs));
  } catch {
    /* 存不了就算了 */
  }
}

const prefs = loadPrefs();
const sound = createSound(prefs.set, { volume: prefs.vol / 100, votes: prefs.votes });

/* ------------------------------------------------------------------ DOM */

type Kids = (Node | string | null | false)[];
function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: Kids): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v;
    else el.setAttribute(k, v);
  }
  for (const k of kids) if (k !== null && k !== false) el.append(k);
  return el;
}
const fasteners = () => ['tl', 'tr', 'bl', 'br'].map((c) => h('span', { class: `dz ${c}`, 'aria-hidden': 'true' }));
function panel(title: string, en: string, ...kids: Kids) {
  return h('section', { class: 'pn sd-pn' }, ...fasteners(), h('div', { class: 'pn-h' }, h('h2', { class: 'eng' }, title, h('span', { class: 'eng-en' }, en))), ...kids);
}
function key(label: Node | string, cls = '') {
  return h('button', { class: `key ${cls}`.trim(), type: 'button' }, h('span', { class: 'cap' }, label));
}

const app = document.getElementById('app') ?? document.body.appendChild(document.createElement('div'));
const root = h('main', { class: 'sd' });
app.appendChild(root);

/* ---- 抬头 + 读数屏 ---- */
const readLamp = h('span', { class: 'dot', 'aria-hidden': 'true' });
const readText = h('span', { class: 'sd-read-t' }, '待机');
const readCode = h('span', { class: 'sd-read-c' }, 'STANDBY');
root.append(
  h(
    'header',
    { class: 'pn sd-pn sd-top' },
    ...fasteners(),
    h(
      'div',
      { class: 'pn-h' },
      h('span', { class: 'stk' }, h('b', {}, 'SRCX'), h('span', { class: 'cn' }, '双人成行')),
      h('h1', { class: 'eng' }, '音效试听', h('span', { class: 'eng-en' }, 'SOUND CHECK')),
    ),
    h('p', { class: 'note' }, '大屏用 A「舱内提示」（2026-11-29 定的）：软槌敲木琴的声音，放在一个暖一点、长一点的空间里，带一点左右来回的回声。来票是三个音往上走的小琶音，一票比一票高、最高不过 B5；大事件是一小句旋律，带铺底和余音；抽题时跟着辩题屏的滚轮「嗒嗒」；发言方最后 5 秒会倒数。B、C 留着对比。声音都是现场合成的，没有音频文件。'),
    h('div', { class: 'sd-read', role: 'status', 'aria-live': 'polite' }, readLamp, readText, readCode),
  ),
);

/* ---- 选一套 ---- */
const setKeys = new Map<SetId, HTMLButtonElement>();
const setRow = h('div', { class: 'sd-sets' });
for (const s of SETS) {
  const k = key(
    h('span', { class: 'lg' }, h('span', { class: 'sd-set-n' }, h('b', {}, s.id.toUpperCase()), s.name), h('small', {}, s.note)),
    'sd-set',
  );
  k.addEventListener('click', () => pickSet(s.id));
  setKeys.set(s.id, k);
  setRow.append(k);
}
root.append(panel('选一套', 'SET', setRow));

function pickSet(id: SetId) {
  stopAll();
  prefs.set = id;
  sound.setSet(id);
  savePrefs();
  for (const [sid, k] of setKeys) {
    const on = sid === id;
    k.classList.toggle('lit', on);
    k.classList.toggle('lit-white', on);
    k.setAttribute('aria-pressed', String(on));
  }
}

/* ---- 音量、来票声 ---- */
const vol = h('input', { class: 'sd-range', type: 'range', min: '0', max: '100', step: '1', id: 'sd-vol', 'aria-label': '音量' });
vol.value = String(prefs.vol);
const volOut = h('output', { class: 'sd-num', for: 'sd-vol' }, String(prefs.vol));
vol.addEventListener('input', () => {
  prefs.vol = Number(vol.value);
  volOut.textContent = vol.value;
  sound.setVolume(prefs.vol / 100);
  savePrefs();
});
const votesKey = key(h('span', { class: 'lg' }, '来票声', h('small', {}, '默认开')), 'sd-votes');
votesKey.addEventListener('click', () => {
  prefs.votes = !prefs.votes;
  showVotes();
  savePrefs();
});
function showVotes() {
  sound.setVotes(prefs.votes);
  votesKey.classList.toggle('lit', prefs.votes);
  votesKey.classList.toggle('lit-blue', prefs.votes);
  votesKey.setAttribute('aria-pressed', String(prefs.votes));
  const small = votesKey.querySelector('small');
  if (small) small.textContent = prefs.votes ? '开着' : '关着';
}
root.append(
  panel(
    '设置',
    'CONTROL',
    h(
      'div',
      { class: 'sd-ctl' },
      h('label', { class: 'sd-vol', for: 'sd-vol' }, h('span', { class: 'sd-lbl' }, '音量'), vol, volOut),
      votesKey,
    ),
    h('p', { class: 'note' }, '来票声关着时，下面「连着听」里的来票也不响，和大屏上一样。'),
  ),
);

/* ---- 连着听 ---- */
const seqRow = h('div', { class: 'sd-seqs' });
for (const sq of SEQS) {
  const k = key(h('span', { class: 'lg' }, sq.name, h('small', {}, sq.note)), 'sd-seq');
  k.addEventListener('click', () => {
    stopAll();
    runSteps(sq.steps, true);
  });
  seqRow.append(k);
}
const stopKey = key('停', 'sd-stop');
stopKey.addEventListener('click', stopAll);
root.append(
  panel('连着听', 'SEQUENCE', h('p', { class: 'note' }, '按顺序放一段典型的过程，换一套再放一遍，方便对比。'), seqRow, h('div', { class: 'sd-stop-row' }, stopKey)),
);

/* ---- 每个事件 ---- */
const rowLamps = new Map<Cue, HTMLElement>();
for (const g of GROUPS) {
  const list = h('ul', { class: 'sd-rows' });
  for (const r of g.rows) {
    const lamp = h('span', { class: 'dot', 'aria-hidden': 'true' });
    rowLamps.set(r.cue, lamp);
    const btn = key('试听', 'key-s sd-play');
    btn.setAttribute('aria-label', `试听：${r.name}`);
    btn.addEventListener('click', () => {
      stopAll();
      runSteps(r.cue === 'grace' ? GRACE : (DEMO[r.cue] ?? [[0, r.cue]]), false);
    });
    list.append(
      h(
        'li',
        { class: 'sd-row' },
        btn,
        h('div', { class: 'sd-txt' }, h('div', { class: 'sd-name' }, lamp, h('span', {}, r.name), h('code', {}, r.code)), h('p', { class: 'sd-when' }, r.when)),
      ),
    );
  }
  root.append(panel(g.title, g.en, g.note ? h('p', { class: 'note' }, g.note) : null, list));
}

/* ---- 不出声的 ---- */
root.append(
  panel(
    '不出声',
    'SILENT',
    h('ul', { class: 'sd-silent' }, ...SILENT.map((s) => h('li', {}, s))),
    h('p', { class: 'note' }, '重连时补发的旧事件也不响：只响离现在 1.5 秒以内的。'),
  ),
);

/* ---- 大屏怎么开 ---- */
const demoLinks = h(
  'div',
  { class: 'sd-links' },
  ...SETS.map((s) =>
    h('a', { class: 'stk sd-link', href: `./screen.html?demo&sound=${s.id}`, target: '_blank', rel: 'noopener' }, h('b', {}, s.id.toUpperCase()), h('span', { class: 'cn' }, `演示 · ${s.name}`)),
  ),
);
root.append(
  panel(
    '大屏怎么开',
    'ON SCREEN',
    h(
      'ol',
      { class: 'sd-how' },
      h('li', {}, '大屏默认就用 A，来票声开着，什么都不用加。'),
      h('li', {}, '不要声音：大屏网址后面加 ', h('code', {}, '&sound=off'), '；只关来票声：加 ', h('code', {}, '&votes=0'), '；音量：加 ', h('code', {}, '&vol=60'), '（0 到 100，默认 80）；想在大屏上听 B、C：加 ', h('code', {}, '&sound=b'), '。'),
      h('li', {}, '浏览器要先有一次点按或按键才肯出声：大屏打开以后按 F 全屏（或点一下画面）就行。还没打开声音时，一动鼠标右下角会有提示。解锁之前发生的事不会补响。'),
    ),
    h('p', { class: 'note' }, '先在演示里听听（新窗口打开，进去先点一下画面）：'),
    demoLinks,
    h('p', { class: 'note' }, '手机上听不到的话：看看是不是开了静音，再把音量键调大。'),
  ),
);

/* ------------------------------------------------------------------ 播放 */

let timers: ReturnType<typeof setTimeout>[] = [];

function stopAll() {
  for (const t of timers) clearTimeout(t);
  timers = [];
  sound.stop();
  for (const l of rowLamps.values()) l.className = 'dot';
  readLamp.className = 'dot';
  readText.textContent = '待机';
  readCode.textContent = 'STANDBY';
}

/** 排一串音效。respectVotes：来票声关着时跳过来票（连着听和大屏一样） */
function runSteps(steps: Step[], respectVotes: boolean) {
  sound.unlock();
  let last = 0;
  for (const [at, cue, arg] of steps) {
    if (respectVotes && !prefs.votes && (cue === 'vote' || cue === 'fuse')) continue;
    sound.play(cue, at, arg);
    timers.push(setTimeout(() => light(cue, arg), at * 1000));
    last = Math.max(last, at);
  }
  timers.push(
    setTimeout(() => {
      readLamp.className = 'dot';
      readText.textContent = '待机';
      readCode.textContent = 'STANDBY';
    }, last * 1000 + 1600),
  );
}

function light(cue: Cue, arg?: CueArg) {
  const rc = TICK_ROW[cue] ?? cue;
  const row = CUE_ROW.get(rc);
  if (!row) return;
  const color = `dot dot-${row.lamp}`;
  readLamp.className = color;
  readText.textContent =
    cue === 'graceTick' || cue === 'graceLast' ? `${row.name} · 每秒` : rc === 'countdown' && arg?.k ? `${row.name} · ${arg.k}` : row.name;
  readCode.textContent = cue;
  const lamp = rowLamps.get(rc);
  if (lamp) {
    lamp.className = color;
    timers.push(
      setTimeout(() => {
        if (lamp.className === color) lamp.className = 'dot';
      }, 900),
    );
  }
}

// 第一次点到页面任何地方就解锁（iOS 要在点按的回调里恢复 AudioContext）
for (const type of ['pointerdown', 'keydown', 'touchend']) addEventListener(type, () => sound.unlock(), { capture: true, passive: true });

pickSet(prefs.set);
showVotes();

// 调试用：控制台里直接放
(window as unknown as { __sounds: unknown }).__sounds = { sound };
