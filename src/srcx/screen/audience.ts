/**
 * 大屏上的观众投票（方案第 11 节）：只在开了观众投票的联网房间里有。
 * - 评委板最右边一块「观众」模块：题与题之间显示二维码和已准备人数；本题进行中显示几张观众票亮了几张、已投 / 准备、下一张还差几人。
 *   模块的竖光导接在评委总线上，观众票的光从这里跑到票数条（build.ts 的 votePath）。
 * - 入场和抽题时（票数条空着），票数板右半边夹一张大一点的二维码牌，方便台下扫。
 * 人数（准备了几人、投了几人）只有服务器知道，从 AudienceLive 来；张数、开没开、过线票数从引擎状态来（每帧推进的那份）。
 * 只开了观众选题（方案第 12.1 节，没开观众判决）：模块一直是二维码，读数是在线人数（三选一时是投了几人），二维码牌写「扫码选题」。
 * 三选一进行中票数板被备选卡片盖住（topicvote.ts，卡片自己带二维码），这块二维码牌先收起来。
 * 只改变了的字和 class；动的只有 transform / opacity（大屏的性能规则，见 style.css 开头）。
 */

import { renderSVG } from 'uqr';
import type { State } from '../engine/index.ts';
import type { AudienceLive } from '../shared/protocol.ts';
import { pageUrl } from '../transport/remote.ts';
import './audience.css';
import { JLY, type Layout } from './layout.ts';
import { ink } from './parts.ts';
import { cls, el, sty, txt } from './util.ts';

export interface AudUI {
  root: HTMLElement;
  box: HTMLElement;
  qr: HTMLElement;
  lamps: HTMLElement[];
  cap: HTMLElement;
  num: HTMLElement;
  of: HTMLElement;
  gauge: HTMLElement;
  fill: HTMLElement;
  ticks: HTMLElement;
  st: HTMLElement;
  card: HTMLElement;
  cardQr: HTMLElement;
  cardN: HTMLElement;
  cardH: HTMLElement;
  cardE: HTMLElement;
  cardP: HTMLElement;
  cardL: HTMLElement;
  /** 开没开观众判决（没开 = 只开了观众选题） */
  judge: boolean;
  /** 二维码现在画的是哪个链接 */
  qrFor: string;
  ticksFor: string;
}

/** 在大屏上建观众模块（L.aud 为 null 时不建） */
export function buildAudience(stage: HTMLElement, L: Layout): AudUI | null {
  const g = L.aud;
  if (!g) return null;
  const root = el(stage, 'ly aq');
  ink(root, g.rx + 16, 858, '观众', { fs: 15, css: 'letter-spacing:.2em;color:#15191C' });
  ink(root, g.rx + 62, 860, 'AUDIENCE', { lat: true, fs: 10, dim: true });

  const top = JLY - 4;
  const box = el(root, `aq-box${g.judge ? '' : ' aq-tp'}`, `left:${g.gx}px;top:${top}px;width:${g.w}px`);
  // 左边：二维码（题与题之间）/ 观众票的灯（本题进行中）
  const left = el(box, 'aq-left');
  const qr = el(left, 'aq-qr');
  const lampBox = el(left, 'aq-lamps');
  const n = g.n;
  const cols = n <= 3 ? 1 : 3;
  lampBox.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
  const lamps: HTMLElement[] = [];
  for (let i = 0; i < n; i++) {
    const l = el(lampBox, `aq-l ${cols > 1 ? 'aq-l-s' : ''}`);
    el(l, 'aq-l-lit');
    const t = el(l, 'aq-l-t');
    el(t, '', '', 'b').textContent = String(i + 1);
    el(t, '', '', 'small');
    lamps.push(l);
  }
  // 右边：读数
  const right = el(box, 'aq-right');
  const cap = el(right, 'aq-cap');
  const read = el(right, 'aq-read');
  const num = el(read, 'aq-num');
  const of = el(read, 'aq-of');
  const gauge = el(right, 'aq-g');
  const fill = el(gauge, 'aq-g-fill');
  const ticks = el(gauge, 'aq-g-ticks');
  const st = el(right, 'aq-st');

  // 票数板上的大二维码牌（入场、抽题时）
  const card = el(root, 'aq-card');
  for (const c of ['tl', 'tr', 'bl', 'br']) el(card, `aq-scr ${c}`);
  const cardQr = el(card, 'aq-card-qr');
  const cardT = el(card, 'aq-card-t');
  const cardHd = el(cardT, 'aq-card-h', '', 'div');
  const cardH = el(cardHd, '', '', 'b');
  const cardE = el(cardHd, '', '', 'span');
  const cardP = el(cardT, 'aq-card-p', '', 'p');
  const cardRow = el(cardT, 'aq-card-r');
  const cardL = el(cardRow, 'aq-card-l', '', 'span');
  const cardN = el(cardRow, 'aq-card-n', '', 'b');
  el(cardRow, 'aq-card-u', '', 'span').textContent = '人';

  return { root, box, qr, lamps, cap, num, of, gauge, fill, ticks, st, card, cardQr, cardN, cardH, cardE, cardP, cardL, judge: g.judge, qrFor: '', ticksFor: '' };
}

/** 二维码牌上的说明：开了哪些观众功能就说哪几句（每句一行） */
function cardLines(p: State['params'], judge: boolean): string[] {
  const out: string[] = [];
  if (judge) out.push('每道题开始前按「准备投票」，', '开始后听到好内容投 1 票。');
  const more = [p.topicLikes ? '点赞' : '', p.topicPick ? '三选一' : '', p.topicSubmit ? '投稿' : ''].filter(Boolean);
  if (judge) {
    if (more.length) out.push(`还能给题目${more.join('、')}。`);
    return out;
  }
  if (p.topicLikes) out.push('给想听的题点赞，赞多的更容易抽到。');
  if (p.topicPick) out.push('每道题先抽 3 道，大家投票选。');
  if (p.topicSubmit) out.push('想辩什么题？可以投稿。');
  return out;
}

const qrSvg = (text: string) => renderSVG(text, { border: 1, whiteColor: '#FFFFFF', blackColor: '#15191C' });

/** 每帧：v = 推进到现在的状态，live = 服务器最近发来的观众实况。hideCard = 三选一的卡片正盖着票数板（topicvote.ts） */
export function renderAudience(A: AudUI | null, v: State, live: AudienceLive | null, roomId: string, lite: boolean, hideCard = false) {
  if (!A) return;
  const p = v.params;
  const playing = v.phase === 'PLAY' || v.phase === 'BONUS';
  const a = v.aud;
  const win = playing ? 'topic' : v.phase === 'WON' || v.phase === 'LOST' ? 'closed' : 'ready';
  cls(A.root, 'aq-lite', lite);

  // 二维码（观众链接）：拿到口令才有
  const url = live && roomId ? pageUrl('audience.html', { room: roomId, a: live.key }) : '';
  if (url !== A.qrFor) {
    A.qrFor = url;
    A.qr.innerHTML = url ? qrSvg(url) : '';
    A.cardQr.innerHTML = url ? qrSvg(url) : '';
  }

  // 入场、抽题：票数板上夹一张大二维码牌
  const showCard = !!url && (v.phase === 'LOBBY' || v.phase === 'DRAW') && !hideCard;
  cls(A.card, 'aq-show', showCard);
  txt(A.cardN, String(A.judge ? (live && live.win === 'ready' ? live.ready : 0) : (live?.online ?? 0)));
  txt(A.cardH, A.judge ? '观众投票' : '扫码选题');
  txt(A.cardE, A.judge ? 'AUDIENCE VOTE' : 'AUDIENCE PICKS');
  txt(A.cardL, A.judge ? '已准备' : '在线');
  const lines = cardLines(p, A.judge).join('\n');
  if (A.cardP.dataset.k !== lines) {
    A.cardP.dataset.k = lines;
    A.cardP.textContent = '';
    lines.split('\n').forEach((x, i) => {
      if (i) A.cardP.appendChild(document.createElement('br'));
      A.cardP.append(x);
    });
  }

  // 只开了观众选题：模块一直放二维码，读数是在线人数；三选一进行中是投了几人
  if (!A.judge) {
    cls(A.box, 'is-ready', true);
    cls(A.box, 'is-topic', false);
    cls(A.box, 'is-off', false);
    const pk = v.phase === 'DRAW' && v.pick && !v.pick.winner ? v.pick : null;
    const pl = pk && live?.pick && live.pick.round === pk.round ? live.pick : null;
    txt(A.cap, pk ? '三选一 · 已投' : '观众扫码 · 选题');
    txt(A.num, String(pk ? (pl?.voters ?? 0) : (live?.online ?? 0)));
    txt(A.of, pk ? '人' : '人在线');
    const can = [p.topicLikes ? '点赞' : '', p.topicSubmit ? '投稿' : ''].filter(Boolean);
    txt(A.st, pk ? '扫码投三选一' : can.length ? `扫码${can.join('、')}` : '抽题时扫码投票');
    return;
  }

  cls(A.box, 'is-ready', win === 'ready');
  cls(A.box, 'is-topic', win !== 'ready');
  cls(A.box, 'is-off', win === 'topic' && !!a && !a.on);

  const R = win === 'topic' ? (a?.ready ?? live?.ready ?? 0) : (live?.ready ?? 0);
  const voters = win === 'topic' && live && live.win === 'topic' ? live.voters : 0;
  const counted = a?.counted ?? 0;
  const awarded = a?.awarded ?? 0;
  const needs = live?.needs ?? [];

  if (win === 'ready') {
    txt(A.cap, '观众扫码 · 准备投票');
    txt(A.num, String(R));
    txt(A.of, '人已准备');
    txt(A.st, R < p.audienceMinReady ? `满 ${p.audienceMinReady} 人才开` : `${needs.join('/')} 人各一张`);
  } else if (win === 'topic' && a && !a.on) {
    txt(A.cap, '本题没开观众票');
    txt(A.num, String(a.ready));
    txt(A.of, '人准备');
    txt(A.st, `不到 ${p.audienceMinReady} 人，下一题再来`);
  } else {
    txt(A.cap, win === 'closed' ? '观众票' : '观众 · 已投');
    txt(A.num, String(voters));
    txt(A.of, `/ ${R}`);
    const need = needs[awarded];
    txt(
      A.st,
      win === 'closed'
        ? `本题给出 ${awarded} 张`
        : awarded >= p.audienceVotes
          ? `${p.audienceVotes} 张都给出了`
          : need !== undefined
            ? `第 ${awarded + 1} 张还差 ${Math.max(0, need - voters)} 人`
            : '',
    );
  }

  // 刻度：每张观众票的门槛在准备人数里的位置
  const tk = `${needs.join(',')}|${R}|${win}`;
  if (tk !== A.ticksFor) {
    A.ticksFor = tk;
    A.ticks.innerHTML = '';
    if (win !== 'ready' && R > 0) {
      for (const nd of needs) el(A.ticks, 'aq-g-tk', `left:${Math.min(100, (nd / R) * 100).toFixed(2)}%`);
    }
  }
  sty(A.fill, 'transform', `scaleX(${(R > 0 ? Math.min(1, voters / R) : 0).toFixed(3)})`);
  for (let i = 0; i < A.ticks.children.length; i++) cls(A.ticks.children[i], 'got', i < awarded);

  // 灯：计入了的亮蓝；给出了但引信已满没计入的亮白
  A.lamps.forEach((l, i) => {
    const got = i < counted;
    const lost = !got && i < awarded;
    cls(l, 'lost', lost);
    cls(l, 'aq-lit-on', win !== 'ready' && (got || lost));
    const small = l.querySelector('small');
    if (small) txt(small, `${Math.round((p.audienceRatios[i] ?? 0) * 100)}%`);
  });
}
