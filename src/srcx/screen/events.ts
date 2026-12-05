/**
 * 随机事件的大屏动效（站主 2026-12-03：「做一下对应的特效，显眼一点」；方案第 12.2 节）。
 *
 * 一张事件卡在大屏上分三段：
 * - 警报（2 秒，全场停表）：辩题那一排张开一条深色玻璃带，两盏红色旋转警灯从带子里升起来，光柱扫过整台操作台，四周红光跟着一明一暗；
 *   告警板的 WARNING 跟着闪、HOLD 灯亮（render-console.ts）。最后半秒，一张卡的背面从带子里浮出来。
 * - 揭晓（6 秒，仍然停表）：卡翻过来——危机红、机遇金、挑战蓝紫；大字卡名、一句话规则、持续多久、几秒后继续；一道光环扩出去。
 *   效果当场生效：立场牌翻面、过线标记挪过去、急救包的 +60 跳在计时屏上、评委回满时一道光扫过评委板……
 *   最后 0.35 秒卡缩小，飞进票数板右上角的「事件牌」里。
 * - 生效中：票数板右上角的事件牌（卡名、现在怎样、还剩多久 / 拿到几票、一条进度），加上每张卡自己的标记：
 *   发言锁定 = 被锁那一方计时屏下面挂一块「锁定牌」（还差几票）；短兵相接 = 发言方那块牌上 15 秒的表，过了变 ×2；
 *   白金时刻 = 票数条罩一层白金框、光慢慢扫过；双倍票 = 每来一票，票数条上跳一个 ×2；引信冻结 = 引信结一层霜；
 *   改过线的卡 = 过线标记下面一块「过线 15 ↑4」。结束时事件牌盖一个章（解除 / 解锁 / 挑战成功 / 挑战失败）再收起；
 *   限时挑战的成败另外在辩题那一排拉一条横幅。
 *
 * 和 fx.ts 一样：由「状态 + 事件时刻 + 现在」算出画面，不靠定时器（定格截图、重连都对）；警报和揭晓的进度直接看引擎里的停表还剩多少（ev.cur.hold）。
 * 只动 transform 和 opacity，每个会动的元素单独一层；整层一直在、平时透明（合成层在加载时就画好）。类名不用 .on（灯的亮层叫 .on）。
 */

import {
  ALARM_MS,
  CARD_INFO,
  CARD_MS,
  CAT_EN,
  CAT_NAME,
  HOLD_MS,
  eventView,
  lastEvent,
  type Emitted,
  type EventCard,
  type EventCat,
  type Side,
  type State,
} from '../engine/index.ts';
import { ARR, CX0, CY, CH, FY, cellCx, cellEnd, markX, type Layout } from './layout.ts';
import type { Model } from './model.ts';
import { clamp, cls, ease, el, op, sty, txt } from './util.ts';
import './events.css';

const SIDES: readonly Side[] = ['pro', 'con'];
/** 警灯、光柱的中心（辩题那一排，带子两头） */
const BEACON_X = [630, 1290];
const BAND_Y = 535;
/** 卡：中心在辩题那一排，底边正好停在票数格上沿（票数条不挡） */
const CARD = { x: 400, y: 410, w: 1120, h: 250 };
/** 事件牌：票数板右上角，右边和票数格对齐 */
const PLATE = { x: 938, y: 611, w: 560, h: 42 };
/** 卡飞进事件牌：卡中心 → 牌中心 */
const FLY = { dx: PLATE.x + PLATE.w / 2 - (CARD.x + CARD.w / 2), dy: PLATE.y + PLATE.h / 2 - (CARD.y + CARD.h / 2) };
/** 两侧的「锁定牌 / 短兵相接」：在计时屏下面的中控条里（盖住装饰的滑轨） */
const SIDE_PLATE: Record<Side, { x: number; y: number }> = { pro: { x: 34, y: 398 }, con: { x: 1506, y: 398 } };
/** 计时屏玻璃的中心（急救包的 +60 从这里跳起来） */
const GLASS_C: Record<Side, number> = { pro: 463, con: 1459 };
const POPS = 6;

interface Mark {
  at: number;
  e: Emitted;
}
/** 事件表里这道题（最近一次抽题之后）的随机事件时刻 */
interface Tl {
  alarm: number;
  reveal: Mark | null;
  end: Mark | null;
  cancel: Mark | null;
  x2: { at: number; cell: number; phase: string }[];
}

export interface EvUI {
  L: Layout;
  root: HTMLElement;
  vig: HTMLElement;
  beams: HTMLElement[];
  beacons: { root: HTMLElement; spin: HTMLElement }[];
  band: HTMLElement;
  rails: HTMLElement[];
  bBig: HTMLElement;
  bSub: HTMLElement;
  ring: HTMLElement;
  card: HTMLElement;
  flip: HTMLElement;
  cTag: HTMLElement;
  cTagEn: HTMLElement;
  cName: HTMLElement;
  cEn: HTMLElement;
  cLine: HTMLElement;
  cDur: HTMLElement;
  cHold: HTMLElement;
  cSheen: HTMLElement;
  plate: HTMLElement;
  pTag: HTMLElement;
  pName: HTMLElement;
  pTxt: HTMLElement;
  pNum: HTMLElement;
  pUnit: HTMLElement;
  pBar: HTMLElement;
  pStamp: HTMLElement;
  side: Record<Side, { root: HTMLElement; title: HTMLElement; sub: HTMLElement; num: HTMLElement; bar: HTMLElement; x2: HTMLElement }>;
  aid: Record<Side, HTMLElement>;
  thr: HTMLElement;
  thrTxt: HTMLElement;
  mk: HTMLElement;
  plat: HTMLElement;
  platSheen: HTMLElement;
  frost: HTMLElement;
  refill: HTMLElement;
  pops: HTMLElement[];
  tlRef: readonly Emitted[] | null;
  tl: Tl;
  kind: string;
}

export function buildEvents(stage: HTMLElement, L: Layout): EvUI {
  const root = el(stage, 'evr');
  const vig = el(root, 'ev-vig');
  const beams = BEACON_X.map((x, i) => {
    const b = el(root, 'ev-beam');
    b.dataset.i = String(i);
    sty(b, 'left', `${x - 300}px`);
    return b;
  });
  // 票数板上的标记（在带子、卡的下面）
  const plat = el(root, 'ev-plat', `left:${CX0 - 10}px;top:${CY - 10}px;width:${cellEnd(L, L.maxCells) - CX0 + 20}px;height:${CH + 20}px`);
  const platSheen = el(plat, 'ev-plat-sheen');
  el(plat, 'ev-plat-tag').textContent = '白金时刻 PLATINUM';
  const frost = el(root, 'ev-frost', `left:${CX0 - 6}px;top:${CY - 6}px;height:${FY - CY + 16}px;width:${cellEnd(L, L.maxCells) - CX0 + 12}px`);
  el(frost, 'ev-frost-tag').textContent = '引信冻结 FROZEN';
  const mx = markX(L);
  const mk = el(root, 'ev-mk', `left:${mx - 5}px;top:${CY - 12}px;height:${FY - CY + 24}px`);
  const thr = el(root, 'ev-thr', `left:${mx}px;top:${FY + 14}px`);
  const thrTxt = el(thr, '', '', 'span');
  const refill = el(root, 'ev-refill');
  const pops = Array.from({ length: POPS }, () => {
    const p = el(root, 'ev-pop');
    p.textContent = '×2';
    return p;
  });
  const side = {} as EvUI['side'];
  const aid = {} as EvUI['aid'];
  for (const s of SIDES) {
    const g = SIDE_PLATE[s];
    const r = el(root, `ev-side ev-side-${s}`, `left:${g.x}px;top:${g.y}px`);
    el(r, 'ev-lockicon');
    const tx = el(r, 'ev-side-t');
    const title = el(tx, 'ev-side-h');
    const sub = el(tx, 'ev-side-s');
    const num = el(r, 'ev-side-n');
    const bar = el(el(r, 'ev-side-bar'), 'ev-side-fill');
    const x2 = el(r, 'ev-side-x2');
    x2.textContent = '×2';
    side[s] = { root: r, title, sub, num, bar, x2 };
    aid[s] = el(root, 'ev-aid', `left:${GLASS_C[s]}px;top:200px`);
  }
  // 事件牌
  const plate = el(root, 'ev-plate', `left:${PLATE.x}px;top:${PLATE.y}px;width:${PLATE.w}px;height:${PLATE.h}px`);
  el(plate, 'ev-plate-stripe');
  const pTag = el(plate, 'ev-plate-tag');
  const pName = el(plate, 'ev-plate-name');
  const pTxt = el(plate, 'ev-plate-txt');
  const pRead = el(plate, 'ev-plate-read');
  const pNum = el(pRead, 'ev-plate-num');
  const pUnit = el(pRead, 'ev-plate-unit');
  const pBar = el(el(plate, 'ev-plate-bar'), 'ev-plate-fill');
  const pStamp = el(plate, 'ev-stamp');
  // 光柱、红光、带子、警灯、光环、卡
  const band = el(root, 'ev-band');
  const rails = [el(band, 'ev-rail l'), el(band, 'ev-rail r')];
  const bt = el(band, 'ev-btxt');
  const bBig = el(bt, 'ev-bbig');
  const bSub = el(bt, 'ev-bsub');
  const beacons = BEACON_X.map((x) => {
    const b = el(root, 'ev-beacon', `left:${x - 56}px;top:${BAND_Y - 56}px`);
    el(b, 'ev-beacon-base');
    const dome = el(b, 'ev-beacon-dome');
    const spin = el(dome, 'ev-beacon-spin');
    el(dome, 'ev-beacon-hi');
    return { root: b, spin };
  });
  const ring = el(root, 'ev-ring');
  const card = el(root, 'ev-card', `left:${CARD.x}px;top:${CARD.y}px;width:${CARD.w}px;height:${CARD.h}px`);
  const flip = el(card, 'ev-flip');
  const back = el(flip, 'ev-face ev-back');
  el(back, 'ev-back-mark').textContent = '?';
  el(back, 'ev-back-t').textContent = '随机事件 · RANDOM EVENT';
  const front = el(flip, 'ev-face ev-front');
  const cat = el(front, 'ev-cat');
  const cTag = el(cat, 'ev-cat-cn');
  const cTagEn = el(cat, 'ev-cat-en');
  el(cat, 'ev-cat-no').textContent = 'EVENT CARD';
  const body = el(front, 'ev-body');
  const head = el(body, 'ev-head');
  const cName = el(head, 'ev-name');
  const cEn = el(head, 'ev-en');
  const cLine = el(body, 'ev-line');
  const foot = el(body, 'ev-foot');
  const cDur = el(foot, 'ev-dur');
  const cHold = el(foot, 'ev-hold');
  const cSheen = el(front, 'ev-sheen');
  return {
    L,
    root,
    vig,
    beams,
    beacons,
    band,
    rails,
    bBig,
    bSub,
    ring,
    card,
    flip,
    cTag,
    cTagEn,
    cName,
    cEn,
    cLine,
    cDur,
    cHold,
    cSheen,
    plate,
    pTag,
    pName,
    pTxt,
    pNum,
    pUnit,
    pBar,
    pStamp,
    side,
    aid,
    thr,
    thrTxt,
    mk,
    plat,
    platSheen,
    frost,
    refill,
    pops,
    tlRef: null,
    tl: { alarm: -Infinity, reveal: null, end: null, cancel: null, x2: [] },
    kind: '',
  };
}

function scan(events: readonly Emitted[]): Tl {
  const t: Tl = { alarm: -Infinity, reveal: null, end: null, cancel: null, x2: [] };
  for (const e of events) {
    switch (e.type) {
      case 'draw':
        t.alarm = -Infinity;
        t.reveal = t.end = t.cancel = null;
        t.x2 = [];
        break;
      case 'evAlarm':
        t.alarm = e.at;
        t.reveal = t.end = t.cancel = null;
        break;
      case 'evReveal':
        t.reveal = { at: e.at, e };
        break;
      case 'evEnd':
        t.end = { at: e.at, e };
        break;
      case 'evCancel':
        t.cancel = { at: e.at, e };
        break;
      case 'vote':
        if (e.x2) {
          const phase = e.phase === 'BONUS' ? 'BONUS' : 'PLAY';
          const cell = Number(phase === 'PLAY' ? e.voteCount : e.totalCells) - 1;
          t.x2.push({ at: e.at, cell, phase });
          if (t.x2.length > POPS) t.x2.shift();
        }
        break;
    }
  }
  return t;
}

/** 警报从什么时候开始响的（告警板的 WARNING 跟着闪用）；没在响是 null */
export function evAlarmAt(v: State, now: number): number | null {
  const c = lastEvent(v);
  if (!c || !c.frozen || c.applied) return null;
  return now - (HOLD_MS - c.hold);
}

const sec = (ms: number) => (Math.max(0, ms) / 1000).toFixed(1);
const catOf = (card: EventCard | null): EventCat => (card ? CARD_INFO[card].cat : 'crisis');

export function renderEvents(U: EvUI, f: { now: number; v: State; m: Model; lite: boolean }) {
  const { now, v, lite } = f;
  if (U.tlRef !== f.m.timeline) {
    U.tlRef = f.m.timeline;
    U.tl = scan(f.m.timeline);
  }
  const tl = U.tl;
  const c = lastEvent(v);
  const view = eventView(v);
  const h = c && c.frozen ? HOLD_MS - c.hold : null;
  const alarm = h !== null && !c!.applied;
  const reveal = h !== null && c!.applied;
  const card = c?.card ?? null;
  const cat = catOf(card);

  // 结束的那一下（章、成败横幅）
  const endE = tl.end && tl.end.at <= now ? tl.end : null;
  const endAge = endE ? (now - endE.at) / 1000 : Infinity;
  const why = endE ? String(endE.e.why) : '';
  const result = (why === 'success' || why === 'fail') && endAge < 2.6;
  const cancelAge = tl.cancel && tl.cancel.at <= now && tl.cancel.at >= tl.alarm ? (now - tl.cancel.at) / 1000 : Infinity;
  const cancelled = cancelAge < 0.7 && tl.cancel?.e.why !== 'none';

  const kind = alarm ? 'alarm' : reveal ? `card ${cat}` : result ? `res-${why}` : cancelled ? 'cancel' : view && view.stage !== 'ended' ? `live ${cat}` : endE && endAge < 3 ? `ended ${catOf((endE.e.card as EventCard) ?? null)}` : '';
  // 根上的类：evk-<阶段> + k-<类别>（不能和里面元素的类名撞：.ev-card 是卡本身）
  const cls0 = `evr${lite ? ' lite' : ''}${kind ? ` evk-${kind.replace(' ', ' k-')}` : ''}`;
  if (U.kind !== cls0) {
    U.root.className = cls0;
    U.kind = cls0;
  }

  /* ================================================================ 警报：光柱、红光、警灯 */
  const hh = h ?? -1;
  let beamO = 0;
  let vigO = 0;
  if (alarm && !lite) {
    beamO = 0.34 * clamp(hh / 160) * (1 - clamp((hh - 1850) / 250));
    // 一秒四下，跟着光柱扫到正前方
    const ph = (hh / 500) % 1;
    vigO = (0.32 + 0.4 * Math.exp(-((ph - 0.1) ** 2) / 0.012)) * clamp(hh / 120) * (1 - clamp((hh - 1800) / 300));
  } else if (reveal && !lite && hh < 2300) {
    vigO = 0.3 * (1 - clamp((hh - ALARM_MS) / 300));
  }
  const ang = (hh / 1000) * 540;
  U.beams.forEach((b, i) => {
    op(b, beamO);
    if (beamO > 0) sty(b, 'transform', `rotate(${(i ? 180 - ang : ang).toFixed(1)}deg) scale(4)`);
  });
  op(U.vig, vigO);
  U.beacons.forEach((b, i) => {
    let s = 0;
    if (alarm) s = ease.outBack(clamp(hh / 260), 2.2);
    else if (reveal && hh < ALARM_MS + 260) s = 1 - ease.outCubic(clamp((hh - ALARM_MS) / 260));
    op(b.root, s > 0.01 ? 1 : 0);
    if (s > 0.01) {
      sty(b.root, 'transform', `translateY(${((1 - s) * 30).toFixed(1)}px) scale(${s.toFixed(3)})`);
      sty(b.spin, 'transform', `rotate(${(i ? -ang : ang).toFixed(1)}deg)`);
    }
  });

  /* ================================================================ 带子：警报 / 揭晓时在；成败、取消时另拉一次 */
  let bandS = 0;
  let bandO = 0;
  let bandT = 0;
  let railT = 0;
  if (h !== null) {
    railT = hh / 1000;
    const open = clamp(hh / 180);
    const close = clamp((hh - (HOLD_MS - 320)) / 300);
    bandS = (0.03 + 0.97 * ease.outBack(open, 1.6)) * (1 - 0.97 * ease.outCubic(close));
    bandO = (hh < 180 ? 1 : 1) * (1 - close);
    bandT = alarm ? clamp((hh - 90) / 220) * (1 - clamp((hh - 1550) / 300)) : 0;
    txt(U.bBig, '随机事件');
    txt(U.bSub, 'RANDOM EVENT · 全场停表');
  } else if (result) {
    railT = endAge;
    const HOLD = 1.9;
    if (endAge < 0.18) bandS = 0.03 + 0.97 * ease.outBack(endAge / 0.18, 1.6);
    else if (endAge < 0.18 + HOLD) bandS = 1;
    else bandS = 1 - 0.97 * ease.outCubic(clamp((endAge - 0.18 - HOLD) / 0.28));
    bandO = endAge < 0.18 + HOLD ? 1 : 1 - clamp((endAge - 0.18 - HOLD) / 0.28);
    bandT = clamp((endAge - 0.08) / 0.3) * bandO;
    const from = Number(endE!.e.from);
    const to = Number(endE!.e.thr);
    txt(U.bBig, why === 'success' ? '挑战成功' : '挑战失败');
    txt(U.bSub, `${Number.isFinite(from) && Number.isFinite(to) ? `过线 ${from} → ${to} 票 · ` : ''}${why === 'success' ? 'CHALLENGE CLEARED' : 'CHALLENGE FAILED'}`);
  } else if (cancelled) {
    railT = cancelAge;
    bandS = cancelAge < 0.3 ? 1 : 1 - 0.97 * ease.outCubic(clamp((cancelAge - 0.3) / 0.3));
    bandO = 1 - clamp((cancelAge - 0.3) / 0.3);
    bandT = bandO;
    txt(U.bBig, tl.cancel?.e.why === 'crossed' ? '过线了' : '取消');
    txt(U.bSub, tl.cancel?.e.why === 'crossed' ? '事件作废 · EVENT VOID' : '主持人取消 · CANCELLED');
  }
  op(U.band, bandO);
  if (bandO > 0) {
    sty(U.band, 'transform', `scaleY(${bandS.toFixed(3)})`);
    op(U.bBig.parentElement!, bandT);
    const r = ((railT * 110) % 36).toFixed(1);
    sty(U.rails[0], 'transform', `translateX(${r}px)`);
    sty(U.rails[1], 'transform', `translateX(${-r}px) scaleX(-1)`);
  }

  /* ================================================================ 卡：背面浮出 → 翻面 → 飞进事件牌 */
  let cardO = 0;
  if (h !== null && hh >= 1500) {
    // 背面：警报最后半秒从带子里浮出来
    const rise = ease.outCubic(clamp((hh - 1500) / 420));
    const flipK = clamp((hh - ALARM_MS) / 560);
    const deg = c!.applied ? 180 - 180 * ease.outBack(flipK, 1.25) : 180;
    const fly = clamp((hh - (HOLD_MS - 380)) / 360);
    const fe = ease.inCubic(fly);
    const sc = (0.55 + 0.45 * rise) * (1 - 0.92 * fe);
    cardO = rise * (1 - clamp((fly - 0.75) / 0.25));
    sty(U.card, 'transform', `translate(${(FLY.dx * fe).toFixed(1)}px, ${(FLY.dy * fe + (1 - rise) * 26).toFixed(1)}px) scale(${sc.toFixed(3)})`);
    sty(U.flip, 'transform', `perspective(1800px) rotateY(${deg.toFixed(1)}deg)`);
    if (reveal && card) {
      const info = CARD_INFO[card];
      txt(U.cTag, CAT_NAME[info.cat]);
      txt(U.cTagEn, CAT_EN[info.cat]);
      txt(U.cName, info.name);
      txt(U.cEn, info.en);
      txt(U.cLine, view?.line ?? '');
      txt(U.cDur, view?.dur ?? '');
      txt(U.cHold, `全场停表 · ${Math.max(1, Math.ceil((HOLD_MS - hh) / 1000))} 秒后继续`);
      const sk = (hh - ALARM_MS - 480) / 650;
      op(U.cSheen, !lite && sk >= 0 && sk < 1 ? (sk < 0.85 ? 1 : (1 - sk) / 0.15) : 0);
      if (sk >= 0 && sk < 1) sty(U.cSheen, 'transform', `translateX(${(-300 + ease.outCubic(sk) * 1700).toFixed(0)}px) skewX(-18deg)`);
    } else op(U.cSheen, 0);
  }
  op(U.card, cardO);

  // 翻面的那一下：光环扩出去
  const rk = reveal ? (hh - ALARM_MS - 120) / 950 : -1;
  if (rk >= 0 && rk < 1 && !lite) {
    sty(U.ring, 'transform', `translate(-50%, -50%) scale(${(0.08 + 2.1 * ease.outCubic(rk)).toFixed(3)})`);
    op(U.ring, 0.85 * Math.pow(1 - rk, 1.6));
  } else op(U.ring, 0);

  /* ================================================================ 事件牌（生效中；卡飞进来时出现，结束时盖章再收起） */
  const live = !!view && (view.stage === 'on' || (view.stage === 'card' && hh > HOLD_MS - 160));
  const endShow = !live && !!endE && endAge < 2.6 && !result && view?.stage === 'ended' && view.card !== null && !['applied', 'undone', 'cancelled', 'over'].includes(why);
  let plateO = 0;
  if (live) plateO = view!.stage === 'card' ? clamp((hh - (HOLD_MS - 160)) / 160) : 1;
  else if (endShow) plateO = 1 - clamp((endAge - 1.9) / 0.6);
  op(U.plate, plateO);
  if (plateO > 0 && view && view.card) {
    const info = CARD_INFO[view.card];
    txt(U.pTag, CAT_NAME[info.cat]);
    txt(U.pName, info.name);
    const r = plateRead(view, v);
    txt(U.pTxt, r.txt);
    txt(U.pNum, r.num);
    txt(U.pUnit, r.unit);
    op(U.pBar.parentElement!, r.frac === null ? 0 : 1);
    if (r.frac !== null) sty(U.pBar, 'transform', `scaleX(${clamp(r.frac).toFixed(4)})`);
    // 章
    const stamp = endShow ? (why === 'unlocked' ? '解锁' : why === 'down' ? '解锁' : why === 'crossed' ? '过线 · 解除' : '解除') : '';
    txt(U.pStamp, stamp);
    if (endShow) {
      const k = clamp(endAge / 0.22);
      sty(U.pStamp, 'transform', `translate(-50%, -50%) rotate(-8deg) scale(${(1.8 - 0.8 * ease.outCubic(k)).toFixed(3)})`);
      op(U.pStamp, k);
    } else op(U.pStamp, 0);
  } else op(U.pStamp, 0);

  /* ================================================================ 每张卡自己的标记 */
  const on = view && (view.stage === 'on' || view.stage === 'card') ? view : null;
  const ended = (card0: EventCard) => endE && endE.e.card === card0 ? endAge : Infinity;

  // 发言锁定、短兵相接：计时屏下面的牌
  for (const s of SIDES) {
    const S = U.side[s];
    let o = 0;
    let mode = '';
    if (on && on.card === 'lock' && on.side === s) {
      mode = 'lock';
      o = 1;
      txt(S.title, '发言锁定 LOCKED');
      txt(S.sub, `${s === 'pro' ? '正方' : '反方'}不能换人：再拿 ${Math.max(0, (on.need ?? 0) - (on.got ?? 0))} 票`);
      txt(S.num, `${on.got ?? 0}/${on.need ?? 0}`);
      sty(S.bar, 'transform', `scaleX(${clamp((on.got ?? 0) / Math.max(1, on.need ?? 1)).toFixed(3)})`);
    } else if (on && on.card === 'melee' && on.stage === 'on' && on.turn && on.turn.side === s && v.speaker === s) {
      mode = on.turn.fast ? 'melee fast' : 'melee';
      o = 1;
      txt(S.title, '短兵相接 CLOSE QUARTERS');
      txt(S.sub, on.turn.fast ? '这一次发言超时：钟走双倍' : `前 ${Math.round(on.turn.of / 1000)} 秒正常计时`);
      txt(S.num, on.turn.fast ? '×2' : sec(on.turn.of - on.turn.ms));
      sty(S.bar, 'transform', `scaleX(${clamp(on.turn.ms / on.turn.of).toFixed(3)})`);
    } else if (ended('lock') < 1.6 && endE!.e.side === s) {
      mode = 'lock unlocked';
      o = 1 - clamp((ended('lock') - 1.1) / 0.5);
      txt(S.title, '发言锁定 UNLOCKED');
      txt(S.sub, why === 'down' ? '倒地，解锁' : why === 'crossed' ? '过线，解锁' : '拿够票，解锁');
      txt(S.num, '✓');
      sty(S.bar, 'transform', 'scaleX(1)');
    }
    cls(S.root, 'm-lock', mode.startsWith('lock'));
    cls(S.root, 'm-unlocked', mode === 'lock unlocked');
    cls(S.root, 'm-melee', mode.startsWith('melee'));
    cls(S.root, 'm-fast', mode === 'melee fast');
    // 出现：从中控条里滑出来
    op(S.root, o);
    if (mode === 'melee fast' && !lite) {
      const p = 0.5 + 0.5 * Math.cos(((now % 700) / 700) * Math.PI * 2);
      op(S.x2, 0.55 + 0.45 * p);
    } else op(S.x2, mode === 'melee fast' ? 1 : 0);
  }

  // 急救包：+60 从计时屏上跳起来（揭晓那一刻）
  const rv = tl.reveal && tl.reveal.e.card === 'aid' ? tl.reveal : null;
  for (const s of SIDES) {
    const a = rv && rv.e.side === s ? (now - rv.at) / 1000 - 0.25 : -1;
    if (a >= 0 && a < 2.6) {
      txt(U.aid[s], `+${Number(rv!.e.seconds) || 60} 秒`);
      const k = clamp(a / 0.35);
      sty(U.aid[s], 'transform', `translate(-50%, ${(-60 * ease.outCubic(clamp(a / 2.6))).toFixed(1)}px) scale(${(0.4 + 0.6 * ease.outBack(k, 2)).toFixed(3)})`);
      op(U.aid[s], k * (1 - clamp((a - 2) / 0.6)));
    } else op(U.aid[s], 0);
  }

  // 评委回满：一道光扫过评委板
  const rf = tl.reveal && tl.reveal.e.card === 'refill' ? (now - tl.reveal.at) / 1000 - 0.3 : -1;
  if (rf >= 0 && rf < 1.1 && !lite) {
    sty(U.refill, 'transform', `translateX(${(-420 + ease.inOutSine(clamp(rf / 1.1)) * 2340).toFixed(0)}px)`);
    op(U.refill, rf < 0.9 ? 1 : (1.1 - rf) / 0.2);
  } else op(U.refill, 0);

  // 白金时刻：票数条罩一层白金框，光慢慢扫过
  const platOn = on?.card === 'platinum';
  op(U.plat, platOn ? (on!.stage === 'card' ? clamp((hh - ALARM_MS - 300) / 400) : 1) : ended('platinum') < 0.6 ? 1 - ended('platinum') / 0.6 : 0);
  if (platOn && !lite) {
    const k = ((now / 2600) % 1) * 1.4 - 0.2;
    sty(U.platSheen, 'transform', `translateX(${(k * (U.L.maxCells * U.L.cp + 200)).toFixed(0)}px) skewX(-20deg)`);
  }

  // 引信冻结：引信结一层霜（只罩着现在有的那几格）
  const frozen = on?.card === 'freeze' && v.phase === 'BONUS';
  op(U.frost, frozen ? (on!.stage === 'card' ? clamp((hh - ALARM_MS - 300) / 500) : 0.78 + 0.22 * Math.cos(((now % 2400) / 2400) * Math.PI * 2)) : ended('freeze') < 0.8 ? 1 - ended('freeze') / 0.8 : 0);
  if (frozen) sty(U.frost, 'clip-path', `inset(0 ${Math.max(0, cellEnd(U.L, U.L.maxCells) - cellEnd(U.L, Math.max(1, v.totalCells))).toFixed(0)}px 0 0)`);

  // 过线标记：改过线的卡揭晓 / 挑战成败时，一根亮线从旧位置滑到新位置；本题过线被事件改着时，标记下面挂一块牌
  const thrMod = v.phase === 'PLAY' && v.ev?.thr !== null && v.ev?.thr !== undefined;
  const mvE = tl.reveal && (tl.reveal.e.card === 'raise' || tl.reveal.e.card === 'lower') ? tl.reveal : null;
  const mv = [mvE, endE && (why === 'success' || why === 'fail') ? endE : null].filter((x): x is Mark => !!x && x.at <= now).sort((a, b) => b.at - a.at)[0];
  const ma = mv ? (now - mv.at) / 1000 - 0.15 : -1;
  if (mv && ma >= 0 && ma < 1.4) {
    const from = Number(mv.e.from);
    const to = Number(mv.e.thr);
    const x0 = CX0 + from * U.L.cp - 2;
    const x1 = CX0 + to * U.L.cp - 2;
    const k = ease.outCubic(clamp(ma / 0.7));
    sty(U.mk, 'transform', `translateX(${(x0 + (x1 - x0) * k - markX(U.L)).toFixed(1)}px)`);
    op(U.mk, ma < 1 ? 1 : 1 - (ma - 1) / 0.4);
  } else op(U.mk, 0);
  if (thrMod) {
    const th = v.ev!.thr!;
    const base = Number(mv?.e.from);
    const d = Number.isFinite(base) ? th - base : 0;
    txt(U.thrTxt, `过线 ${th}${d > 0 ? ` ↑${d}` : d < 0 ? ` ↓${-d}` : ''}`);
    cls(U.thr, 'up', d > 0);
    op(U.thr, mv && ma < 0.5 ? clamp(ma / 0.5) : 1);
  } else op(U.thr, 0);

  // 双倍票：每来一票，票数条上跳一个 ×2
  U.pops.forEach((p, i) => {
    const x = tl.x2[tl.x2.length - 1 - i];
    const a = x ? (now - x.at - ARR) / 1000 : -1;
    if (x && a >= 0 && a < 1) {
      const cx = cellCx(U.L, Math.max(0, x.cell));
      sty(p, 'transform', `translate(${(cx - 30).toFixed(0)}px, ${(CY - 44 - 34 * ease.outCubic(a)).toFixed(1)}px) scale(${(0.6 + 0.4 * ease.outBack(clamp(a / 0.25), 2.4)).toFixed(3)})`);
      op(p, a < 0.7 ? 1 : (1 - a) / 0.3);
    } else op(p, 0);
  });
}

/** 事件牌上的一行字和读数 */
function plateRead(view: NonNullable<ReturnType<typeof eventView>>, v: State): { txt: string; num: string; unit: string; frac: number | null } {
  const ended = view.stage === 'ended';
  const side = view.side === 'pro' ? '正方' : view.side === 'con' ? '反方' : '';
  switch (view.card) {
    case 'swap':
      return { txt: '正反双方交换立场，到本题结束', num: '⇄', unit: '', frac: null };
    case 'lock':
      return { txt: ended ? `${side}解锁` : `${side}不能换人：再拿 ${Math.max(0, (view.need ?? 0) - (view.got ?? 0))} 票`, num: `${view.got ?? 0}/${view.need ?? 0}`, unit: '票', frac: (view.got ?? 0) / Math.max(1, view.need ?? 1) };
    case 'raise':
    case 'lower':
      return { txt: view.card === 'raise' ? '本题过线超过总票数的 2/3' : '本题过线降低', num: String(view.thr ?? ''), unit: '票过线', frac: null };
    case 'melee':
      return { txt: view.turn?.fast ? `${view.turn.side === 'pro' ? '正方' : '反方'}这一次发言超时：钟走双倍` : '每次发言只有前 15 秒正常计时', num: view.turn ? (view.turn.fast ? '×2' : sec(view.turn.of - view.turn.ms)) : '—', unit: view.turn?.fast ? '' : '秒', frac: view.turn ? clamp(view.turn.ms / view.turn.of) : null };
    case 'platinum':
      return { txt: `任意 ${view.winSecs} 秒发言里拿到 ${view.winNeed} 票就过线`, num: `${view.win ?? 0}/${view.winNeed ?? 0}`, unit: `近 ${view.winSecs} 秒`, frac: clamp((view.win ?? 0) / Math.max(1, view.winNeed ?? 1)) };
    case 'double':
      return { txt: '每张票算两张', num: view.left === null ? '—' : sec(view.left), unit: '秒', frac: view.left !== null && view.span ? view.left / view.span : null };
    case 'freeze':
      return { txt: v.phase === 'BONUS' ? '引信不烧，剩余时间回复照常' : '引信冻结', num: view.left === null ? '—' : sec(view.left), unit: '秒', frac: view.left !== null && view.span ? view.left / view.span : null };
    case 'challenge':
      return {
        txt: ended ? (view.end === 'success' ? '挑战成功' : view.end === 'fail' ? '挑战失败' : '解除') : `拿到 ${view.got ?? 0} / ${view.need ?? 0} 票`,
        num: view.left === null ? '—' : sec(view.left),
        unit: '秒',
        frac: view.left !== null && view.span ? view.left / view.span : null,
      };
    case 'refill':
      return { txt: '所有评委的票回满', num: '', unit: '', frac: null };
    case 'aid':
      return { txt: `${side}剩余时间加了`, num: '+', unit: '', frac: null };
    default:
      return { txt: '', num: '', unit: '', frac: null };
  }
}
