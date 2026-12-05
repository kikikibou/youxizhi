/**
 * 大屏上的观众选题（站主 2026-12-03，方案第 12.1 节）。
 * - 限时三选一：抽题阶段开了一轮，票数板上盖一块「观众三选一」面板：三张备选卡片（题目、几票、蓝色票数槽），
 *   上面一条琥珀色倒计时（最后 5 秒变红），右边二维码（联网才有）。票数是服务器的实况（AudienceLive.pick），
 *   倒计时看引擎状态（每帧推进的 pick.left，暂停时停住）。R 换一组：卡片重新进场。
 * - 定了：得票最多的那张亮白（当选），其余变暗。平票、没人投：白光先在几张之间跳，越跳越慢，
 *   和辩题屏的滚轮（reel.ts）同时停下；辩题屏照常滚一下停在新题上。面板再停一会儿收起，二维码牌回来。
 * - 抽到观众投稿的题：辩题屏右上角贴一张「观众题」标签（滚轮停下以后）。
 * 和别的动效一样由「事件时刻 + 现在」算出画面，定格、重连都对；动的只有 transform / opacity。
 */

import { renderSVG } from 'uqr';
import type { State } from '../engine/index.ts';
import { pageUrl } from '../transport/remote.ts';
import type { Idx } from './idx.ts';
import type { Model } from './model.ts';
import { ROLL_MS } from './reel.ts';
import './topicvote.css';
import { clamp, cls, ease, el, op, sty, txt } from './util.ts';

const ABC = 'ABC';
/** 定下来以后面板再停多久（毫秒，从停下的那一刻算） */
const STAY = 1900;
/** 卡片进场：每张错开多少、多长 */
const IN_GAP = 90;
const IN_MS = 280;

interface Card {
  root: HTMLElement;
  inn: HTMLElement;
  box: HTMLElement;
  tx: HTMLElement;
  tag: HTMLElement;
  lit: HTMLElement;
  litTx: HTMLElement;
  fill: HTMLElement;
  n: HTMLElement;
}

export interface TvUI {
  root: HTMLElement;
  pnl: HTMLElement;
  round: HTMLElement;
  vN: HTMLElement;
  vU: HTMLElement;
  st: HTMLElement;
  clkD: HTMLElement;
  barF: HTMLElement;
  cards: Card[];
  qr: HTMLElement;
  qrFor: string;
  /** 辩题屏上的「观众题」标签 */
  tag: HTMLElement;
  /** 卡片现在排的是哪一轮、哪几道 */
  candKey: string;
  /** 事件时刻的缓存：哪份时刻表、哪一轮 */
  tl: readonly unknown[] | null;
  tlRound: number;
  startAt: number;
  resAt: number;
}

export function buildTopicVote(stage: HTMLElement): TvUI {
  const root = el(stage, 'ly tv');
  const pnl = el(root, 'tv-pnl');
  for (const c of ['tl', 'tr', 'bl', 'br']) el(pnl, `tv-scr ${c}`);
  const main = el(pnl, 'tv-main');
  const h = el(main, 'tv-h');
  const t = el(h, 'tv-t');
  el(t, '', '', 'b').textContent = '观众三选一';
  el(t, '', '', 'span').textContent = 'AUDIENCE PICK';
  const round = el(h, 'tv-r', '', 'span');
  el(h, 'tv-sp');
  const st = el(h, 'tv-st', '', 'span');
  const v = el(h, 'tv-v', '', 'span');
  const vN = el(v, '', '', 'b');
  const vU = el(v, '', '', 'span');
  const clk = el(h, 'tv-clk');
  const clkD = el(clk, 'tv-clk-d');
  el(clk, 'tv-clk-u', '', 'span').textContent = '秒';
  const bar = el(main, 'tv-bar');
  const barF = el(bar, 'tv-bar-f');
  const row = el(main, 'tv-cards');
  const cards: Card[] = [0, 1, 2].map((i) => {
    const root = el(row, 'tv-c');
    const inn = el(root, 'tv-c-in');
    const box = el(inn, 'tv-c-g');
    const tx = el(el(box, 'tv-c-tx'), 'tv-c-s', '', 'span');
    const tag = el(box, 'tv-c-tag', '', 'span');
    tag.textContent = '观众题';
    // 当选：玻璃整块亮白，字换成深色（叠一层亮的，只动它的透明度）
    const lit = el(box, 'tv-c-lit');
    el(lit, 'tv-c-lw', '', 'span').textContent = '当选';
    const litTx = el(el(lit, 'tv-c-tx'), 'tv-c-s', '', 'span');
    const f = el(inn, 'tv-c-f');
    el(f, 'tv-c-k', '', 'span').textContent = ABC[i];
    const gg = el(f, 'tv-c-gg');
    const fill = el(gg, 'tv-c-gf');
    const n = el(f, 'tv-c-n', '', 'b');
    return { root, inn, box, tx, tag, lit, litTx, fill, n };
  });
  const qrBox = el(pnl, 'tv-qr');
  const qr = el(qrBox, 'tv-qr-c');
  el(qrBox, 'tv-qr-t', '', 'span').textContent = '扫码投票';

  const tag = el(root, 'tv-tag');
  el(tag, '', '', 'b').textContent = 'AUD';
  el(tag, '', '', 'span').textContent = '观众题';

  const T: TvUI = { root, pnl, round, vN, vU, st, clkD, barF, cards, qr, qrFor: '', tag, candKey: '', tl: null, tlRound: -1, startAt: -Infinity, resAt: -Infinity };
  // 题目的字是按需加载的分片：每到一批，卡片按新字形重新量一次字号
  const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
  fonts?.addEventListener?.('loadingdone', () => {
    T.candKey = '';
  });
  return T;
}

/** 卡片里的题目：从 25px 往下缩，直到放得进玻璃（最多三行） */
function fitText(tx: HTMLElement, box: HTMLElement, copy: HTMLElement) {
  const maxH = box.clientHeight - 10;
  let fs = 25;
  tx.style.fontSize = fs + 'px';
  while (fs > 16 && tx.offsetHeight > maxH) {
    fs -= 1;
    tx.style.fontSize = fs + 'px';
  }
  copy.style.fontSize = fs + 'px';
}

/** 这一轮开始、定下来的时刻（从时刻表里找；找不到 = 很久以前） */
function times(T: TvUI, tl: readonly { type: string; at: number; round?: unknown }[], round: number) {
  if (T.tl === tl && T.tlRound === round) return;
  T.tl = tl;
  T.tlRound = round;
  T.startAt = -Infinity;
  T.resAt = -Infinity;
  for (let i = tl.length - 1; i >= 0; i--) {
    const e = tl[i];
    if (e.round !== round) continue;
    if (e.type === 'pickResult' && !Number.isFinite(T.resAt)) T.resAt = e.at;
    else if (e.type === 'pickStart' && !Number.isFinite(T.startAt)) T.startAt = e.at;
    if (Number.isFinite(T.startAt) && Number.isFinite(T.resAt)) break;
  }
}

const HOW: Record<string, string> = { votes: '得票最多', tie: '平票 · 抽签', random: '没人投 · 随机' };

/**
 * 每帧。返回面板这会儿是不是盖着票数板（盖着的时候观众模块的二维码牌先收起来）。
 */
export function renderTopicVote(T: TvUI | null, f: { now: number; v: State; m: Model; idx: Idx }): boolean {
  if (!T) return false;
  const { now, v, m, idx } = f;

  // 辩题屏上的「观众题」标签：题目在屏上、滚轮停下以后
  const tp = v.topic;
  const tagOn = !!tp?.audience && (v.phase === 'PLAY' || v.phase === 'BONUS' || (v.phase === 'DRAW' && now >= idx.drawAt + ROLL_MS));
  cls(T.tag, 'tv-show', tagOn);

  const pk = v.phase === 'DRAW' ? (v.pick ?? null) : null;
  if (!pk) {
    cls(T.pnl, 'tv-show', false);
    return false;
  }
  times(T, m.timeline as readonly { type: string; at: number; round?: unknown }[], pk.round);
  const done = !!pk.winner;
  const wi = done ? pk.cands.findIndex((t) => t.id === pk.winner) : -1;
  const hop = done && (pk.how === 'tie' || pk.how === 'random');
  const landAt = done ? T.resAt + (hop ? ROLL_MS : 0) : Infinity;
  const show = !done || now < landAt + STAY;
  cls(T.pnl, 'tv-show', show);
  if (!show) return false;

  // 二维码（联网才有）
  const live = m.aud;
  const url = live && m.roomId ? pageUrl('audience.html', { room: m.roomId, a: live.key }) : '';
  if (url !== T.qrFor) {
    T.qrFor = url;
    T.qr.innerHTML = url ? renderSVG(url, { border: 1, whiteColor: '#FFFFFF', blackColor: '#15191C' }) : '';
  }
  cls(T.pnl, 'no-qr', !url);

  // 卡片的字：换了一轮才重排
  const n = pk.cands.length;
  const key = pk.round + '|' + pk.cands.map((t) => t.id).join(',');
  if (key !== T.candKey) {
    T.candKey = key;
    T.cards.forEach((C, i) => {
      const t = pk.cands[i];
      cls(C.root, 'is-none', !t);
      if (!t) return;
      C.tx.textContent = t.text;
      C.litTx.textContent = t.text;
      cls(C.tag, 'is-none', !t.audience);
    });
    T.cards.forEach((C, i) => {
      if (pk.cands[i]) fitText(C.tx, C.box, C.litTx);
    });
  }

  // 票数：定了用引擎记下的，之前用服务器的实况
  const lp = live?.pick && live.pick.round === pk.round ? live.pick : null;
  const counts = pk.cands.map((t, i) => (pk.tally ? (pk.tally[i] ?? 0) : (lp?.counts[t.id] ?? 0)));
  const total = counts.reduce((a, b) => a + b, 0);
  const voters = pk.tally ? total : (lp?.voters ?? 0);

  txt(T.round, `第 ${pk.round} 轮`);
  txt(T.vN, String(voters));
  txt(T.vU, done ? ' 人投了' : ' 人已投');
  const secs = Math.max(0, Math.ceil(pk.left / 1000 - 1e-6));
  txt(T.clkD, String(secs).padStart(2, '0'));
  txt(T.st, done ? (HOW[pk.how ?? ''] ?? '') : pk.closed ? '统计中' : v.paused ? '暂停中' : '');
  cls(T.pnl, 'is-done', done);
  cls(T.pnl, 'is-low', !done && !pk.closed && secs <= 5);
  const rest = done || pk.closed ? 0 : clamp(pk.left / Math.max(1, pk.secs * 1000));
  sty(T.barF, 'transform', `scaleX(${rest.toFixed(4)})`);

  // 白光：票最多的那张直接亮；平票、没人投时先在几张之间跳，越跳越慢，停在抽中的那张
  let hi = -1;
  let landed = false;
  if (done && wi >= 0) {
    const a = now - T.resAt;
    if (hop && a < ROLL_MS) {
      const ids = pk.how === 'tie' && pk.among && pk.among.length > 1 ? pk.among : pk.cands.map((t) => t.id);
      const pool = ids.map((id) => pk.cands.findIndex((t) => t.id === id)).filter((i) => i >= 0);
      const L = Math.max(1, pool.length);
      const H = L * 3 + 1;
      const k = Math.min(H, Math.floor(H * (1 - Math.pow(1 - clamp(a / ROLL_MS), 2))));
      const w0 = Math.max(0, pool.indexOf(wi));
      hi = pool[(((w0 - (H - k)) % L) + L) % L] ?? wi;
    } else {
      hi = wi;
      landed = true;
    }
  }
  const dim = landed ? clamp((now - landAt) / 260) : 0;

  T.cards.forEach((C, i) => {
    if (i >= n) return;
    // 进场：每张错开一点，从下面浮上来
    const k = clamp((now - T.startAt - i * IN_GAP) / IN_MS);
    const e = ease.outCubic(k);
    op(C.inn, k < 1 ? e : 1);
    sty(C.inn, 'transform', k < 1 ? `translateY(${((1 - e) * 16).toFixed(1)}px)` : 'none');
    sty(C.fill, 'transform', `scaleX(${(total ? counts[i] / total : 0).toFixed(4)})`);
    txt(C.n, String(counts[i]));
    op(C.lit, i === hi ? 1 : 0);
    cls(C.root, 'is-won', landed && i === hi);
    op(C.root, landed && i !== hi ? 1 - 0.62 * dim : 1);
  });
  return true;
}
