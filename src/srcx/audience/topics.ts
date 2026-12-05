/**
 * 观众页的「选题」和「投稿」（站主 2026-12-03，方案第 12.1 节）。和判决那块一样不用框架：只搭一次，之后只改字和 class。
 * - 三选一进行中：三张备选卡（倒计时、每道几票、自己投了哪道），截止前可以改；选出来以后当选的那张亮着。
 * - 平时（开了题库点赞）：剩下的题库，一行一道，右边一个「赞」键。每人同时最多点几道，可以取消再点。
 * - 投稿：写题目（≤ 40 字）和可选的立场字（各 ≤ 10 字），下面是自己投过的稿和审核到哪一步。
 * 灯色：三选一是投票 → 蓝；点赞、当选不属于哪一类 → 白光；待审是「注意」→ 琥珀；进了题库是「可用」→ 绿。
 */

import type { AudienceMe, AudienceView, PickView, PoolItem, Submission } from '../shared/protocol.ts';

export type Res = { ok: boolean; reason?: string; message?: string };

export interface TopicsIO {
  like(topic: string, on: boolean): Promise<Res>;
  pick(topic: string): Promise<Res>;
  submit(text: string, pro: string, con: string): Promise<Res>;
  /** 按成功以后：震一下、闪一下 */
  pop(el: HTMLElement): void;
}

/** 投稿的字数（和服务器一样按字算，不按 UTF-16） */
const TEXT_MAX = 40;
const STANCE_MAX = 10;
const len = (s: string) => Array.from(s).length;

type H = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => HTMLElementTagNameMap[K];

const SUB_LAMP: Record<Submission['status'], [string, string]> = {
  pending: ['amber', '待审'],
  approved: ['green', '进题库了'],
  next: ['green', '下一题用'],
  rejected: ['off', '没通过'],
};

function setLamp(el: HTMLElement, tone: string, text?: string) {
  el.className = el.className.replace(/\s?on(-\w+)?/g, '');
  if (tone !== 'off') el.classList.add('on', `on-${tone}`);
  if (text !== undefined && el.textContent !== text) el.textContent = text;
}

/** 立场字那一小行：「正方 该 · 反方 不该」 */
function stanceText(t: PoolItem): string {
  if (!t.pro && !t.con) return '';
  return `正方 ${t.pro || '—'} · 反方 ${t.con || '—'}`;
}

export function buildTopics(h: H, screws: (el: HTMLElement) => void, io: TopicsIO) {
  /* ================================================================ 三选一 */
  const pk = h('section', 'pn au-pk au-sec-topics');
  screws(pk);
  const pkHd = h('div', 'au-pk-hd');
  const pkEng = h('span', 'eng');
  pkEng.append(document.createTextNode('三选一'), h('span', 'eng-en', 'Topic pick'));
  const pkLamp = h('span', 'lamp au-pk-lamp');
  const pkClock = h('div', 'bz au-pk-clock');
  const pkGls = h('div', 'gls');
  const pkSec = h('b', 'au-pk-sec');
  pkGls.append(pkSec, h('small', 'au-pk-u', '秒'));
  pkClock.appendChild(pkGls);
  pkHd.append(pkEng, pkLamp, pkClock);
  const pkG = h('div', 'au-pk-g');
  const pkFill = h('span', 'au-pk-g-fill');
  pkG.appendChild(pkFill);
  const pkSub = h('p', 'au-pk-sub');
  const pkList = h('div', 'au-pk-list');
  const pkMsg = h('p', 'au-msg');
  pk.append(pkHd, pkG, pkSub, pkList, pkMsg);
  const cards: { el: HTMLButtonElement; t: HTMLElement; st: HTMLElement; fill: HTMLElement; n: HTMLElement; lamp: HTMLElement; tag: HTMLElement; id: string }[] = [];
  for (let i = 0; i < 3; i++) {
    const el = h('button', 'au-pk-c');
    el.type = 'button';
    const plate = h('span', 'au-pk-c-k', 'ABC'[i]);
    const body = h('span', 'au-pk-c-b');
    const t = h('span', 'au-pk-c-t');
    const meta = h('span', 'au-pk-c-m');
    const tag = h('span', 'au-tag', '观众题');
    const st = h('span', 'au-pk-c-st');
    meta.append(tag, st);
    const bar = h('span', 'au-pk-c-bar');
    const fill = h('span', 'au-pk-c-fill');
    bar.appendChild(fill);
    body.append(t, meta, bar);
    const side = h('span', 'au-pk-c-sd');
    const n = h('b', 'au-pk-c-n');
    const lamp = h('span', 'lamp au-pk-c-lamp');
    side.append(n, lamp);
    el.append(plate, body, side);
    pkList.appendChild(el);
    const card = { el, t, st, fill, n, lamp, tag, id: '' };
    el.onclick = () => void onPick(card.id);
    cards.push(card);
  }

  /* ================================================================ 题库点赞 */
  const lk = h('section', 'pn au-lk au-sec-topics');
  screws(lk);
  const lkHd = h('div', 'pn-h');
  const lkEng = h('span', 'eng');
  lkEng.append(document.createTextNode('题库点赞'), h('span', 'eng-en', 'Topic pool'));
  const lkLeft = h('span', 'au-lk-left');
  lkHd.append(lkEng, lkLeft);
  const lkNote = h('p', 'note au-lk-note');
  const lkMsg = h('p', 'au-msg');
  const lkList = h('ol', 'au-lk-list');
  const lkEmpty = h('p', 'au-lk-empty', '题库里没有题了。');
  lk.append(lkHd, lkNote, lkMsg, lkList, lkEmpty);
  const rows = new Map<string, { li: HTMLLIElement; t: HTMLElement; st: HTMLElement; tag: HTMLElement; top: HTMLElement; btn: HTMLButtonElement; n: HTMLElement; bt: HTMLElement }>();

  /* ================================================================ 投稿 */
  const sb = h('section', 'pn au-sb au-sec-submit');
  screws(sb);
  const sbHd = h('div', 'pn-h');
  const sbEng = h('span', 'eng');
  sbEng.append(document.createTextNode('投稿'), h('span', 'eng-en', 'Submit a topic'));
  const sbLeft = h('span', 'au-lk-left');
  sbHd.append(sbEng, sbLeft);
  const sbNote = h('p', 'note au-sb-note', '想看哪道题？写下来。主持人审过才进题库（大屏上标「观众题」），没审过的不会上大屏。');
  const sbField = h('label', 'au-sb-f');
  const sbText = h('textarea', 'inp au-sb-t');
  sbText.rows = 2;
  sbText.placeholder = '辩题，比如：宿舍该不该统一熄灯';
  sbText.setAttribute('enterkeyhint', 'done');
  const sbCnt = h('span', 'au-sb-cnt');
  sbField.append(sbText, sbCnt);
  const sbSt = h('div', 'au-sb-st');
  const stIn = (ph: string, cls: string) => {
    const l = h('label', `au-sb-s ${cls}`);
    l.appendChild(h('span', 'au-sb-sl', ph));
    const i = h('input', 'inp');
    i.placeholder = '选填';
    i.maxLength = STANCE_MAX * 2;
    l.appendChild(i);
    sbSt.appendChild(l);
    return i;
  };
  const sbPro = stIn('正方立场', 'is-pro');
  const sbCon = stIn('反方立场', 'is-con');
  const sbGo = h('button', 'key key-l key-wide au-sb-go');
  sbGo.type = 'button';
  const sbGoCap = h('span', 'cap', '投稿');
  sbGo.appendChild(sbGoCap);
  const sbMsg = h('p', 'au-msg');
  const sbMineH = h('p', 'au-sb-mh', '我投过的');
  const sbMine = h('ul', 'au-sb-mine');
  sb.append(sbHd, sbNote, sbField, sbSt, sbGo, sbMsg, sbMineH, sbMine);

  /* ================================================================ 状态 */
  let v: AudienceView | null = null;
  let me: AudienceMe | null = null;
  let pool: PoolItem[] = [];
  let likes: Record<string, number> = {};
  /** 收到 view.pick 的本机时刻（倒计时从这里往下数） */
  let pickAt = 0;
  let busy = '';
  let lastRound = -1;

  const pickOpen = (p: PickView | null) => !!p && !p.closed && !p.winner;
  const leftNow = (p: PickView) => (p.closed || p.winner ? 0 : p.paused ? p.left : Math.max(0, p.left - (Date.now() - pickAt)));
  const ended = () => !!v && (v.phase === 'WON' || v.phase === 'LOST');

  async function onPick(id: string) {
    if (!v || !id || busy) return;
    const p = v.pick;
    if (!pickOpen(p)) return;
    if (me?.pick?.round === p!.round && me.pick.topic === id) return;
    busy = 'pick';
    pkMsg.textContent = '';
    draw();
    const r = await io.pick(id);
    busy = '';
    if (r.ok) io.pop(pk);
    else pkMsg.textContent = r.message ?? '没投上，再按一次试试';
    draw();
  }

  async function onLike(id: string) {
    if (!v || busy) return;
    const mine = me?.likes ?? [];
    const on = !mine.includes(id);
    if (on && mine.length >= v.likesPer) {
      lkMsg.textContent = `每人同时最多点 ${v.likesPer} 道：先取消一道再点`;
      return;
    }
    busy = 'like:' + id;
    lkMsg.textContent = '';
    draw();
    const r = await io.like(id, on);
    busy = '';
    if (r.ok) {
      // 赞数每秒才推一次：先在本机加减，等服务器的数到了再对齐
      likes = { ...likes, [id]: Math.max(0, (likes[id] ?? 0) + (on ? 1 : -1)) };
      const row = rows.get(id);
      if (row && on) io.pop(row.btn);
    } else lkMsg.textContent = r.message ?? '没成功，再按一次试试';
    draw();
  }

  sbGo.onclick = async () => {
    if (!v || busy) return;
    const text = sbText.value.trim();
    const pro = sbPro.value.trim();
    const con = sbCon.value.trim();
    if (!text) return void (sbMsg.textContent = '先写题目');
    if (len(text) > TEXT_MAX) return void (sbMsg.textContent = `题目最多 ${TEXT_MAX} 个字`);
    if (len(pro) > STANCE_MAX || len(con) > STANCE_MAX) return void (sbMsg.textContent = `立场最多 ${STANCE_MAX} 个字`);
    busy = 'submit';
    sbMsg.textContent = '';
    draw();
    const r = await io.submit(text, pro, con);
    busy = '';
    if (r.ok) {
      sbText.value = sbPro.value = sbCon.value = '';
      sbMsg.textContent = '投好了，等主持人审核';
      sbMsg.classList.add('is-ok');
      io.pop(sb);
    } else {
      sbMsg.textContent = r.message ?? '没投上，再试一次';
      sbMsg.classList.remove('is-ok');
    }
    draw();
  };
  for (const i of [sbText, sbPro, sbCon]) {
    i.addEventListener('input', () => {
      sbMsg.classList.remove('is-ok');
      drawCount();
    });
  }

  function drawCount() {
    const n = len(sbText.value.trim());
    sbCnt.textContent = `${n} / ${TEXT_MAX}`;
    sbCnt.classList.toggle('is-over', n > TEXT_MAX);
    for (const i of [sbPro, sbCon]) i.classList.toggle('bad', len(i.value.trim()) > STANCE_MAX);
  }

  /* ---------------------------------------------------------------- 画 */

  function drawPick() {
    const p = v?.pick ?? null;
    pk.hidden = !p;
    if (!p || !v) return;
    if (p.round !== lastRound) {
      lastRound = p.round;
      pkMsg.textContent = '';
    }
    const open = pickOpen(p);
    const mine = me?.pick && me.pick.round === p.round ? me.pick.topic : null;
    const total = Math.max(1, p.counts.reduce((a, b) => a + b, 0));
    const max = Math.max(...p.counts);
    pk.classList.toggle('is-open', open);
    pk.classList.toggle('is-done', !!p.winner);
    if (open) setLamp(pkLamp, mine ? 'blue' : 'amber', mine ? '已投' : '投票中');
    else if (p.winner) setLamp(pkLamp, 'white', '选出来了');
    else setLamp(pkLamp, 'off', '截止');
    pkSub.textContent = p.winner
      ? p.how === 'tie'
        ? '平票：在票最多的几道里抽签，抽中了这道。'
        : p.how === 'random'
          ? '没人投票：在备选里随机抽中了这道。'
          : '票最多的这道当选，马上开始。'
      : open
        ? mine
          ? `你投了 ${'ABC'[p.cands.findIndex((c) => c.id === mine)] ?? ''}。截止前可以改：点另一张就行。`
          : `想看哪道就点哪张。每人 1 票，截止前可以改。一共 ${p.voters} 人投了。`
        : '投票截止，正在定题…';
    cards.forEach((c, i) => {
      const t = p.cands[i];
      c.el.hidden = !t;
      if (!t) return;
      c.id = t.id;
      if (c.t.textContent !== t.text) c.t.textContent = t.text;
      c.st.textContent = stanceText(t);
      c.tag.hidden = !t.aud;
      const n = p.counts[i] ?? 0;
      c.n.textContent = String(n);
      c.fill.style.transform = `scaleX(${(n / total).toFixed(4)})`;
      const isMine = mine === t.id;
      const win = p.winner === t.id;
      c.el.classList.toggle('is-mine', isMine);
      c.el.classList.toggle('is-win', win);
      c.el.classList.toggle('is-lose', !!p.winner && !win);
      c.el.classList.toggle('is-lead', open && n > 0 && n === max);
      c.el.disabled = !open || busy !== '';
      if (win) setLamp(c.lamp, 'white', '当选');
      else if (isMine) setLamp(c.lamp, 'blue', '我投的');
      else setLamp(c.lamp, 'off', '');
      c.lamp.hidden = !win && !isMine;
    });
    tick();
  }

  function drawLikes() {
    const show = !!v?.feat.likes && !pickOpen(v.pick ?? null);
    lk.hidden = !show;
    if (!show || !v) return;
    const mine = new Set(me?.likes ?? []);
    const left = Math.max(0, v.likesPer - mine.size);
    lkLeft.innerHTML = '';
    lkLeft.append('还能点 ', h('b', '', String(left)), ` / ${v.likesPer} 道`);
    lkNote.textContent = ended()
      ? '比赛结束了，谢谢参与。'
      : `赞多的题更容易被抽到。每人同时最多点 ${v.likesPer} 道，可以取消再点；题被抽走以后，赞自动退回来。`;
    // 前三名（赞数相同时按题库顺序）
    const ranked = pool
      .filter((t) => (likes[t.id] ?? 0) > 0)
      .sort((a, b) => (likes[b.id] ?? 0) - (likes[a.id] ?? 0))
      .slice(0, 3)
      .map((t) => t.id);
    const seen = new Set<string>();
    pool.forEach((t, i) => {
      seen.add(t.id);
      let r = rows.get(t.id);
      if (!r) {
        const li = h('li', 'au-lk-row');
        const tx = h('div', 'au-lk-tx');
        const tt = h('p', 'au-lk-t');
        const meta = h('p', 'au-lk-m');
        const top = h('span', 'au-top');
        const tag = h('span', 'au-tag', '观众题');
        const st = h('span', 'au-lk-st');
        meta.append(top, tag, st);
        tx.append(tt, meta);
        const btn = h('button', 'key au-lk-b');
        btn.type = 'button';
        const cap = h('span', 'cap');
        const n = h('b', 'au-lk-n');
        const bt = h('span', 'au-lk-bt', '赞');
        cap.append(bt, n);
        btn.appendChild(cap);
        li.append(tx, btn);
        const id = t.id;
        btn.onclick = () => void onLike(id);
        r = { li, t: tt, st, tag, top, btn, n, bt };
        rows.set(t.id, r);
      }
      if (r.t.textContent !== t.text) r.t.textContent = t.text;
      r.st.textContent = stanceText(t);
      r.tag.hidden = !t.aud;
      const rank = ranked.indexOf(t.id);
      r.top.hidden = rank < 0;
      r.top.textContent = rank >= 0 ? `热门 ${rank + 1}` : '';
      const on = mine.has(t.id);
      r.btn.classList.toggle('lit', on);
      r.btn.classList.toggle('lit-white', on);
      r.btn.classList.toggle('is-full', !on && left === 0);
      r.btn.disabled = ended() || busy === 'like:' + t.id;
      r.btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      r.btn.setAttribute('aria-label', `${on ? '取消赞' : '赞'}：${t.text}`);
      r.n.textContent = String(likes[t.id] ?? 0);
      r.bt.textContent = on ? '已赞' : '赞';
      r.li.classList.toggle('is-on', on);
      // 顺序跟着题库（不按赞数重排：手指下面的行不会跳走）
      if (lkList.children[i] !== r.li) lkList.insertBefore(r.li, lkList.children[i] ?? null);
    });
    for (const [id, r] of rows) {
      if (!seen.has(id)) {
        r.li.remove();
        rows.delete(id);
      }
    }
    lkEmpty.hidden = pool.length > 0;
  }

  function drawSubmit() {
    const show = !!v?.feat.submit;
    sb.hidden = !show;
    if (!show || !v) return;
    const subs = me?.subs ?? [];
    const left = Math.max(0, v.submitsPer - subs.length);
    sbLeft.innerHTML = '';
    sbLeft.append('还能投 ', h('b', '', String(left)), ` / ${v.submitsPer} 条`);
    const closed = ended() || left === 0;
    sbText.disabled = sbPro.disabled = sbCon.disabled = closed;
    sbGo.disabled = closed || busy === 'submit';
    sbGoCap.textContent = busy === 'submit' ? '发送中…' : ended() ? '比赛结束了' : left === 0 ? `${v.submitsPer} 条都投过了` : '投稿';
    drawCount();
    sbMineH.hidden = subs.length === 0;
    sbMine.innerHTML = '';
    for (const s of subs.slice().reverse()) {
      const li = h('li', `au-sb-i is-${s.status}`);
      const lamp = h('span', 'lamp');
      const [tone, text] = SUB_LAMP[s.status];
      setLamp(lamp, tone, text);
      const tx = h('div', 'au-sb-it');
      tx.appendChild(h('p', 'au-sb-itt', s.text));
      const st = stanceText({ id: '', text: '', pro: s.pro, con: s.con });
      if (st) tx.appendChild(h('p', 'au-sb-its', st));
      li.append(lamp, tx);
      sbMine.appendChild(li);
    }
  }

  /** 倒计时（每 1/4 秒），只改数字和那根条 */
  function tick() {
    const p = v?.pick;
    if (!p) return;
    const left = leftNow(p);
    const secs = Math.ceil(left / 1000 - 1e-6);
    const t = String(Math.max(0, secs));
    if (pkSec.textContent !== t) pkSec.textContent = t;
    pkClock.classList.toggle('is-low', pickOpen(p) && secs <= 5);
    pkFill.style.transform = `scaleX(${(p.secs > 0 ? Math.min(1, left / (p.secs * 1000)) : 0).toFixed(4)})`;
    pkG.classList.toggle('is-low', pickOpen(p) && secs <= 5);
  }
  setInterval(() => {
    if (v?.pick && pickOpen(v.pick)) tick();
  }, 250);

  function draw() {
    drawPick();
    drawLikes();
    drawSubmit();
  }

  return {
    sections: [pk, lk, sb],
    setView(nv: AudienceView, nme: AudienceMe | null) {
      if (nv.pick) pickAt = Date.now();
      v = nv;
      if (nme) me = nme;
      draw();
    },
    setPool(p: PoolItem[]) {
      pool = p;
      draw();
    },
    setLikes(l: Record<string, number>) {
      likes = l;
      draw();
    },
    /** 有没有正在进行的三选一（主页面用它自动切到「选题」） */
    pickOpen: () => !!v && pickOpen(v.pick ?? null),
    /** 观众「选题」这一页有没有什么要看的（标签上亮一盏灯） */
    attention: () => !!v && pickOpen(v.pick ?? null) && !(me?.pick && me.pick.round === v.pick!.round),
    draw,
  };
}
