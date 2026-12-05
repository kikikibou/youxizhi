/**
 * 每帧画操作台的其余部分：告警板、中控条、票数条 / 引信、一票的光路、交输光导、评委、辩题屏、关卡窗。
 */

import { ALARM_MS, holding, inGrace, lastCellWarning, other, type Side } from '../engine/index.ts';
import { evAlarmAt } from './events.ts';
import { votePath } from './build.ts';
import {
  AFT,
  AFT_BURN,
  OFF,
  aftArr,
  clipSeg,
  flash,
  guardK,
  igWarm,
  ignite,
  lamp,
  mx2,
  popUp,
  press,
  pressLatch,
  pressMom,
  setGuard,
  setSeg,
  testLevel,
  type Aft,
  type Lv,
} from './lamps.ts';
import { ARR, CX0, cellEnd, cellX, FINAL_MS } from './layout.ts';
import type { Frame, Renderer } from './render.ts';
import { buildReel, renderReel } from './reel.ts';
import { att, clamp, cls, digitSize, ease, lerp, op, rnd, sty, txt } from './util.ts';

const fin = (x: number) => Number.isFinite(x);
const maxFin = (...xs: number[]) => {
  let m = -Infinity;
  for (const x of xs) if (x > m) m = x;
  return m;
};
const hintOf = (x: number) => (fin(x) ? x : undefined);

let frameNo = 0;
let lastDir = 0;

export function renderConsole(R: Renderer, f: Frame) {
  frameNo++;
  const { now, v, idx } = f;
  const ui = R.ui;
  const L = ui.L;
  const P = v.params;
  const phase = v.phase;
  const voting = phase === 'PLAY' || phase === 'BONUS';
  const bonus = phase === 'BONUS';
  const clearedPhase = phase === 'CLEARED' || phase === 'WON';
  const grace = inGrace(v);
  const cellMs = P.cellSeconds * 1000;
  const hold = idx.holdOffset(now);
  const lastOn = lastCellWarning(v);
  const crossed = fin(idx.crossedAt);
  const testB = testLevel()[0];

  /* ================================================================ 告警板 C&W */
  // WARNING：倒地闪 1.5 秒；读秒时、发言方最后 5 秒倒数时每一秒闪一下；挑战失败后常亮
  let mwL: Lv = OFF;
  for (const side of ['pro', 'con'] as Side[]) {
    const rem = v[side].remaining;
    if (phase === 'PLAY' && v.speaker === side && !v.paused && rem > 0 && rem <= FINAL_MS) {
      const a = (Math.ceil(rem / 1000) * 1000 - rem) / 1000;
      mwL = mx2(mwL, a < 0.3 ? [ignite(a, 1.15, 0), igWarm(a)] : aftArr(a - 0.3));
    }
  }
  for (const side of ['pro', 'con'] as Side[]) {
    const dm = idx.down[side];
    if (!dm.manual && fin(dm.at) && now >= dm.at && now < dm.at + 2200) mwL = mx2(mwL, flash(dm.at, dm.at + 1500, now));
  }
  if (grace && v.graceElapsed !== null) {
    const a = (v.graceElapsed % 1000) / 1000;
    const first = v.graceElapsed < 1000;
    mwL = mx2(mwL, a < 0.3 ? [ignite(a, first ? 1.4 : 1.15, first ? 0.05 : 0), igWarm(a)] : aftArr(a - 0.3));
  }
  mwL = mx2(mwL, R.sw2('lost').set(phase === 'LOST', now, hintOf(idx.lostAt)).lv(now, 1.45, 0.1));
  // 随机事件的警报（方案第 12.2 节）：跟着警灯一秒闪四下
  const evAl = evAlarmAt(v, now);
  if (evAl !== null) mwL = mx2(mwL, flash(evAl, evAl + ALARM_MS, now, 0.25, 0.14));
  setSeg(ui.mw.s[0], mwL);

  // CAUTION：最后一格时和那一格同步闪（用已烧时间当时钟，暂停时定住）
  let mcL: Lv = OFF;
  if (lastOn) {
    let a = v.burned - (v.totalCells - 1) * cellMs;
    if (a < 0) a = fin(idx.lastCellAt) ? now - idx.lastCellAt : 0;
    const s = a / 1000;
    const ph = s % 0.55;
    const first = s < 0.55;
    mcL = ph < 0.42 ? [ignite(ph, first ? 1.4 : 1.15, first ? 0.05 : 0), igWarm(ph)] : aftArr(ph - 0.42);
  }
  setSeg(ui.mc.s[0], mcL);

  // HOLD 暂停：亮着，不闪
  // 随机事件的警报 + 揭晓（8 秒全场停表）也亮
  const evHold = holding(v);
  setSeg(ui.hold.s[0], R.sw2('hold').set(v.paused || evHold, now, v.paused ? hintOf(idx.pauseAt) : evHold ? undefined : hintOf(idx.resumeAt)).lv(now));

  // LAMP TEST 拨杆
  let dir = 0;
  for (const [a0, a1] of R.testWindows(idx)) {
    const s = a0 - 50;
    if (now >= s && now < a1) dir = -Math.min(1.12, ease.outBack(clamp((now - s) / 50), 2.6));
    else if (now >= a1 && now < a1 + 200) dir = -1 + ease.outBack(clamp((now - a1) / 60), 2.6);
  }
  const dy = (39 + dir * 22).toFixed(1);
  att(ui.anL, 'y2', dy);
  att(ui.anB, 'cy', dy);

  /* ================================================================ 中控条 */
  setSeg(ui.grace.s[0], R.sw2('grace').set(grace, now, hintOf(grace ? idx.graceAt : maxFin(idx.graceCancelAt, idx.lostAt, idx.crossedAt))).lv(now, 1.4, 0.05));
  setSeg(ui.last.s[0], R.sw2('last').set(lastOn, now, hintOf(lastOn ? idx.lastCellAt : maxFin(idx.lastCellClearAt, idx.clearedAt))).lv(now));

  const waveEnd = crossed ? idx.waveEnd() : -Infinity;
  const bonusAt = crossed ? waveEnd + 120 : -Infinity;
  const bOn = bonus && now >= bonusAt;
  setSeg(ui.bonus.s[0], R.sw2('bonus').set(bOn, now, hintOf(bOn ? bonusAt : idx.clearedAt)).lv(now));

  // 交输阀：过线后转通，过关后关上
  const valveAt = crossed ? waveEnd + 100 : -Infinity;
  const vOpen = bonus && P.healRate > 0 && now >= valveAt;
  const vs = R.sw2('valve').set(vOpen, now, hintOf(vOpen ? valveAt : maxFin(idx.clearedAt, idx.lostAt)));
  const va = clamp((now - vs.at) / 220);
  const ang = vs.on ? 90 * (1 - ease.outBack(va, 2.4)) : 90 * ease.outBack(va, 2.4);
  att(ui.valve, 'transform', `rotate(${ang.toFixed(2)})`);
  const oOn = vOpen && now >= valveAt + 240;
  setSeg(ui.open.s[0], R.sw2('open').set(oOn, now, hintOf(oOn ? valveAt + 240 : idx.clearedAt)).lv(now));

  // 过关：保护罩掀开，按键按下亮橙；完美过关：旁边第二只保护罩也掀开
  const clearedOn = clearedPhase && (fin(idx.clearedAt) || phase === 'WON');
  const gc = R.sw2('gClear').set(!clearedOn, now, hintOf(clearedOn ? idx.clearedAt : idx.drawAt + 120));
  setGuard(ui.gClear, guardK(gc.on, gc.at, now, -0.38));
  const TT0 = idx.clearedAt + 60;
  const cOn = clearedOn && (!fin(idx.clearedAt) || now >= TT0);
  setSeg(ui.clear.s[0], R.sw2('clear').set(cOn, now, hintOf(cOn ? TT0 : idx.drawAt)).lv(now));
  press(ui.clear, fin(TT0) && now >= TT0 - 50 ? (now < TT0 + 120 ? pressLatch(true, TT0 - 50, now) : pressLatch(false, TT0 + 120, now)) : 0);

  const perfOn = clearedOn && idx.perfect;
  const PG = idx.clearedAt + 700;
  const gp = R.sw2('gPerf').set(!(perfOn && now >= PG), now, hintOf(perfOn ? PG : idx.drawAt + 120));
  setGuard(ui.gPerfect, guardK(gp.on, gp.at, now, -0.38));
  const pOn = perfOn && now >= PG + 60;
  setSeg(ui.perfect.s[0], R.sw2('perf').set(pOn, now, hintOf(pOn ? PG + 60 : idx.drawAt)).lv(now, 1.4, 0.06));
  press(ui.perfect, perfOn && now >= PG + 10 ? (now < PG + 180 ? pressLatch(true, PG + 10, now) : pressLatch(false, PG + 180, now)) : 0);

  /* ================================================================ 票数条 / 引信 */
  const total = v.totalCells;
  const bt = bonus ? v.burned / cellMs : 0;
  const bI = bonus ? Math.floor(bt + 1e-9) : -1;
  const fr = bonus ? bt - bI : 0;
  const sinceB = bonus ? v.burned - bI * cellMs : Infinity;
  const dip = sinceB < 300 ? 1 - 0.3 * Math.exp(-sinceB / 60) : 1; // 每烧完一格，整排引信灯一沉
  const skipDrainOn = phase === 'DRAW' && fin(idx.skipAt) && idx.skipAt >= idx.drawAt - 1 && idx.skipDrain > 0;
  const chase0 = idx.perfect && fin(idx.clearedAt) ? idx.clearedAt + 60 : NaN;
  const fuseOn = (i: number) => (crossed && i < idx.crossedCells ? idx.wave(i) + 20 : idx.fuseArr[i]);
  let emb = 0;
  for (let i = 0; i < ui.cells.length; i++) {
    const C = ui.cells[i];
    const act = i < L.threshold || ((bonus || clearedPhase) && i < total && now >= idx.fuseArr[i] - ARR);
    cls(C.lp, 'spare', !act);

    // 下段 VOTE（蓝）
    let vOn = false;
    let vSince = -Infinity;
    if (phase === 'PLAY' || phase === 'LOST') {
      if (i < v.voteCount) {
        vOn = now >= idx.voteArr[i];
        vSince = idx.voteArr[i];
      }
    } else if (bonus || clearedPhase) {
      if (crossed && i < idx.crossedCells) {
        const w = idx.wave(i);
        vOn = now < w;
        vSince = vOn ? idx.voteArr[i] : w;
      } else if (clearedPhase && !crossed && i < v.voteCount) {
        vSince = idx.clearedAt;
      }
    } else if (skipDrainOn && i < idx.skipDrain) {
      const off = idx.skipAt + 100 + (idx.skipDrain - 1 - i) * 35;
      vOn = now < off;
      vSince = vOn ? -Infinity : off;
    }
    const crossing = crossed && vSince === idx.crossedAt + ARR;
    const fresh = vOn && fin(vSince);
    setSeg(C.s[1], lamp(vOn, vSince, now, fresh ? (crossing ? 1.85 : 1.6) : 1.12, fresh ? (crossing ? 0.1 : 0.06) : 0, fresh));

    // 上段 FUSE（琥珀）
    const fs = C.s[0];
    const lit0 = fuseOn(i);
    if (bonus && i === bI && i < total && now >= lit0) {
      // 火头：琥珀转红，微微闪；只剩最后一格时整格红色一明一暗
      const te = (v.burned - hold) / 1000;
      let fl = 0.8 + 0.2 * rnd(Math.floor(te * 13) * 101 + i * 7);
      if (sinceB < 120) fl = Math.max(fl, 1.45 - (3.5 * sinceB) / 1000);
      let rk = 0.3 + 0.55 * fr;
      if (lastOn) {
        fl = 0.12 + 0.88 * clamp(mcL[0]);
        rk = 1;
      }
      setSeg(fs, [fl, 0.3 + 0.42 * fr], lastOn ? 1 : 1 - fr * 0.25);
      if (fs.alt) op(fs.alt, clamp(fl) * rk);
      clipSeg(fs, fr);
      emb = lastOn ? 0 : clamp(fl);
    } else {
      clipSeg(fs, 0);
      if (fs.alt) op(fs.alt, 0);
      let fOn = false;
      let fSince = -Infinity;
      let aft: Aft = AFT;
      let peak = 1.12;
      let hl = 0;
      let fast = false;
      if (bonus && i < total) {
        if (i < bI) {
          fSince = now - (v.burned - (i + 1) * cellMs);
          aft = AFT_BURN;
        } else {
          fOn = now >= lit0;
          fSince = lit0;
          if (fin(lit0)) {
            peak = 1.6;
            hl = 0.03;
            fast = true;
          }
        }
      } else if (clearedPhase && Number.isFinite(chase0)) {
        // 完美过关：满格的引信从左到右再亮一遍
        const c0 = chase0 + i * 20;
        if (now >= c0) {
          fOn = now < c0 + 260;
          fSince = fOn ? c0 : c0 + 260;
          peak = 1.5;
        }
      } else if (clearedPhase && fin(idx.clearedAt) && i < total) {
        fSince = idx.forced ? idx.clearedAt : idx.clearedAt - (total - 1 - i) * cellMs;
        aft = AFT_BURN;
      }
      setSeg(fs, lamp(fOn, fSince, now, peak, hl, fast, aft), fOn && bonus ? dip : 1);
    }
    let ty = 0;
    if ((bonus || clearedPhase) && i >= idx.crossedCells && fin(idx.fuseArr[i])) ty += pressMom((now - (idx.fuseArr[i] - ARR)) / 1000, ARR / 1000);
    if (bonus && i < bI) ty += popUp((v.burned - (i + 1) * cellMs) / 1000);
    press(C, ty);
  }
  const headLit = bonus && bI >= 0 && bI < total && now >= fuseOn(bI);
  if (headLit && !f.lite) {
    sty(ui.ember, 'transform', `translateX(${(CX0 + bI * L.cp + 3 + fr * (L.cw - 6) - 1.5).toFixed(1)}px)`);
    op(ui.ember, emb);
  } else op(ui.ember, 0);

  // 引信光导：票数条下面那根光导亮成琥珀，火头在烧到的地方
  let fo = 0;
  let f0 = CX0;
  let f1 = CX0;
  if (crossed && (bonus || (clearedPhase && now - idx.clearedAt < 250))) {
    let endN = idx.crossedCells;
    for (let i = idx.crossedCells; i < total; i++) if (!fin(idx.fuseArr[i]) || now >= idx.fuseArr[i]) endN = i + 1;
    f1 = cellEnd(L, endN);
    for (let i = idx.crossedCells; i < total; i++) {
      const t0 = idx.fuseArr[i];
      if (fin(t0) && now >= t0 && now < t0 + 120) f1 = lerp(cellEnd(L, i), cellEnd(L, i + 1), ease.outCubic((now - t0) / 120));
    }
    if (now >= waveEnd) {
      fo = 1;
      if (now < waveEnd + 420) f1 = CX0 + ease.outCubic((now - waveEnd) / 420) * (idx.crossedCells * L.cp - 4);
    }
    f0 = bonus ? CX0 + bt * L.cp : f1;
    if (clearedPhase) fo = clamp(1 - (now - idx.clearedAt) / 200);
  } else if (bonus) {
    fo = 1;
    f0 = CX0 + bt * L.cp;
    f1 = cellEnd(L, total);
  }
  for (const e of [ui.fuseG, ui.fuseC]) {
    att(e, 'x1', f0.toFixed(1));
    att(e, 'x2', Math.max(f0, f1).toFixed(1));
  }
  op(ui.fuseG, f.lite ? 0 : fo * 0.5);
  op(ui.fuseC, fo);
  // 整像素移动：引信每秒只烧几个像素，带 9px 模糊的这片光逐帧改小数像素会每帧重画
  sty(ui.bloomA, 'transform', `translateX(${Math.round(f0 - CX0 - 6)}px)`);
  sty(ui.bloomA, 'width', `${Math.max(0, Math.round(f1 - f0 + 12))}px`);
  op(ui.bloomA, fo * 0.85);
  if (headLit && fo > 0) {
    const fl = sinceB < 180 ? 1 - sinceB / 180 : 0;
    const hx = (CX0 + bt * L.cp).toFixed(1);
    att(ui.sparkC, 'cx', hx);
    att(ui.sparkG, 'cx', hx);
    att(ui.sparkC, 'r', (3.6 + fl * 2.6).toFixed(2));
    att(ui.sparkG, 'r', (9 + fl * 11).toFixed(1));
    op(ui.sparkC, 0.9 + 0.1 * emb);
    op(ui.sparkG, f.lite ? 0 : (0.45 + 0.45 * fl) * (0.6 + 0.4 * emb));
  } else {
    op(ui.sparkC, 0);
    op(ui.sparkG, 0);
  }

  // 过线：标记的竖光导亮白；整排后面的白面板闪一片冷光
  const ax = now - (idx.crossedAt + ARR);
  const mk = crossed && ax >= 0 && ax < 1600 ? (ax < 100 ? 1 : Math.exp(-(ax - 100) / 400)) : 0;
  op(ui.mkG, f.lite ? 0 : mk * 0.9);
  op(ui.mkC, mk);
  const qx = ax - 100;
  op(ui.bloomX, crossed && qx >= 0 && qx < 1400 ? (qx < 70 ? 1 : Math.exp(-(qx - 70) / 280)) : 0);

  /* ================================================================ 一票：光从评委的票位沿光导跑到票数条 */
  for (const ev of idx.votes) {
    const a = now - ev.at;
    if (a < 30 || a > 1400 || ev.at < idx.drawAt) continue;
    let Pth = ui.paths.find((p) => p.key === ev.key);
    if (!Pth) {
      Pth = ui.paths.find((p) => p.stamp < frameNo - 1 || p.key === null);
      if (!Pth) continue;
      Pth.key = ev.key;
      const d = votePath(ui, ev.seat, ev.cell, ev.aud > 0);
      att(Pth.core, 'd', d);
      att(Pth.glow, 'd', d);
      Pth.L = Pth.core.getTotalLength();
      sty(Pth.bloom, 'left', `${cellX(L, ev.cell) - 14}px`);
    }
    Pth.stamp = frameNo;
    if (a < ARR) {
      const k = (a - 30) / (ARR - 30);
      const h = Pth.L * (0.15 * k + 0.85 * k * k);
      const da = `${h.toFixed(1)} ${(Pth.L + 40).toFixed(0)}`;
      att(Pth.core, 'stroke-dasharray', da);
      att(Pth.glow, 'stroke-dasharray', da);
      op(Pth.core, 1);
      op(Pth.glow, f.lite ? 0 : 0.9);
      const pt = Pth.core.getPointAtLength(h);
      att(Pth.head, 'cx', pt.x.toFixed(1));
      att(Pth.head, 'cy', pt.y.toFixed(1));
      op(Pth.head, 1);
    } else {
      att(Pth.core, 'stroke-dasharray', 'none');
      att(Pth.glow, 'stroke-dasharray', 'none');
      const h = ev.crossing ? 100 : 60;
      const g = a < ARR + h ? 1 : Math.exp(-(a - ARR - h) / 260);
      op(Pth.core, g);
      op(Pth.glow, f.lite ? 0 : g * 0.8);
      op(Pth.head, 0);
    }
    const q = a - ARR;
    const h = ev.crossing ? 100 : 60;
    op(Pth.bloom, q >= 0 && q < 1200 ? (q < h ? 1 : Math.exp(-(q - h) / 220)) : 0);
  }
  for (const Pth of ui.paths) {
    if (Pth.stamp !== frameNo && Pth.key !== null) {
      Pth.key = null;
      op(Pth.core, 0);
      op(Pth.glow, 0);
      op(Pth.head, 0);
      op(Pth.bloom, 0);
    }
  }

  /* ================================================================ 回血：交输光导里的绿光从发言方流向另一方 */
  const flowing = vOpen && v.speaker !== 'none';
  if (flowing) lastDir = v.speaker === 'con' ? 1 : 0;
  const fsw = R.sw2('flow').set(flowing, now, hintOf(flowing ? maxFin(valveAt + 250, idx.speakerAt) : maxFin(idx.clearedAt, idx.speakerAt)));
  const dIn = fsw.on ? clamp((now - fsw.at) / 300) : 1 - clamp((now - fsw.at) / 150);
  const bEff = (v.burned - hold) / 1000;
  for (let d = 0; d < 2; d++) {
    const X = ui.xf[d];
    const act = d === lastDir ? dIn : 0;
    op(X.dots, act * 0.8);
    op(X.edge, f.lite ? 0 : act * 0.22);
    if (act > 0) att(X.dots, 'stroke-dashoffset', (-bEff * 60).toFixed(1));
    let pk = 0;
    if (flowing && d === lastDir) {
      const b = v.burned;
      const k = Math.floor(b / 1000) + 1;
      const dist = k * 1000 - b;
      if (dist < 700) {
        const pos = X.L * (1 - dist / 700);
        const len = 38;
        att(X.pc, 'stroke-dasharray', `${len} ${(X.L + 60).toFixed(0)}`);
        att(X.pg, 'stroke-dasharray', `${len} ${(X.L + 60).toFixed(0)}`);
        const off = (-(pos - len)).toFixed(1);
        att(X.pc, 'stroke-dashoffset', off);
        att(X.pg, 'stroke-dashoffset', off);
        pk = 1;
      }
    }
    op(X.pc, pk);
    op(X.pg, f.lite ? 0 : pk * 0.85);
  }
  for (const side of ['pro', 'con'] as Side[]) {
    let h = 0;
    if (flowing && other(v.speaker as Side) === side) {
      const j = Math.floor(v.burned / 1000);
      const s = v.burned - j * 1000;
      if (j >= 1 && s < 350) h = 0.85 * Math.exp(-s / 100);
    }
    op(ui.xfHit[side], f.lite ? 0 : h);
  }

  /* ================================================================ 评委 */
  const rechargeMs = P.rechargeSeconds * 1000;
  const boundary = maxFin(idx.clearedAt, idx.lostAt, idx.drawAt, idx.wonAt);
  ui.judges.forEach((J, i) => {
    const js = v.judges[i];
    if (!js) return;
    const seat = js.seat;
    const max = L.maxVotes;
    const votes = Math.min(js.votes, max);
    const spent = max - votes;
    const lastVote = idx.judgeVoteAt[seat] ?? -Infinity;
    const rch = idx.rechargeAt[seat] ?? -Infinity;
    const startSt = fin(idx.startAt) ? idx.startAt + 300 + i * 30 : -Infinity;
    J.slots.forEach((S, k) => {
      // 票位：有票亮蓝；投出去那一下灯熄、键帽按下锁住，光从这里出发；回票时渐亮，回满一票「叮」地亮起弹回
      const isSpent = k < spent;
      const st0 = startSt + k * 12;
      const on = voting && !isSpent && now >= st0;
      const hint = on ? (rch > st0 && k === spent ? rch : st0) : maxFin(isSpent ? lastVote : -Infinity, boundary);
      const sw = R.sw2(`j${seat}s${k}`).set(on, now, hintOf(hint));
      const ding = sw.on && sw.at === rch;
      let lv = sw.lv(now, ding ? 1.4 : 1.12, ding ? 0.05 : 0);
      // 回充渐亮：分成 48 级（20 秒的回票约 0.4 秒升一级），肉眼看是连续的；逐帧改透明度会让集显每帧重画这几盏带模糊光晕的灯
      if (bonus && isSpent && k === spent - 1) lv = mx2(lv, [0.05 + 0.6 * (Math.floor(clamp(js.recharge / rechargeMs) * 48) / 48), 0]);
      setSeg(S.s[0], lv);
      const pressed = isSpent && phase !== 'DRAW' && phase !== 'LOBBY';
      const ps = R.sw2(`j${seat}p${k}`).set(pressed, now, hintOf(pressed ? lastVote : maxFin(rch, idx.drawAt)));
      press(S, pressLatch(ps.on, ps.at, now));
    });
    const uOn = votes === 0 && (voting || phase === 'CLEARED' || phase === 'LOST');
    setSeg(J.usedL.s[0], R.sw2(`j${seat}u`).set(uOn, now, hintOf(uOn ? lastVote : boundary)).lv(now));
    // 保护罩：闯关阶段票用完就扣下来；过线后掀开（开始回票）；下一题掀开
    const closed = votes === 0 && (phase === 'PLAY' || phase === 'LOST' || (phase === 'CLEARED' && !crossed));
    const gh = closed ? lastVote : crossed && bonus ? waveEnd + 200 + i * 40 : idx.drawAt + i * 40;
    const g = R.sw2(`j${seat}g`).set(closed, now, hintOf(gh));
    setGuard(J.gd, guardK(g.on, g.at, now, -0.09));
    if (J.flash) {
      const a = (now - lastVote) / 1000;
      op(J.flash, a >= 0 && a < 1.6 ? (a < 0.12 ? 1 : Math.exp(-(a - 0.12) / 0.34)) * 0.5 : 0);
    }
  });

  /* 不显示评委时：关卡排灯 */
  if (ui.levels.length) {
    const cleared = phase === 'CLEARED' && fin(idx.clearedAt) && now < idx.clearedAt + 660 ? v.clearedCount - 1 : v.clearedCount;
    ui.levels.forEach((Lm, i) => {
      const done = i < cleared;
      const lit = R.sw2(`lv${i}`).set(done, now, hintOf(done && i === cleared - 1 ? idx.clearedAt + 660 : NaN));
      setSeg(Lm.s[0], lit.lv(now, 1.4, 0.05));
      const cur = i === v.clearedCount && (voting || phase === 'DRAW');
      setSeg(Lm.s[1], R.sw2(`lc${i}`).set(cur, now, hintOf(cur ? idx.drawAt : boundary)).lv(now));
    });
  }

  /* 联网时连接断了：角上的 LINK 灯亮琥珀（不打扰画面，钟照常走） */
  if (ui.link) {
    const bad = f.m.link !== 'open';
    setSeg(ui.link.s[0], R.sw2('link').set(bad, now).lv(now));
  }

  /* ================================================================ 辩题屏 */
  drawTopic(R, f);

  /* ================================================================ 关卡窗：第 [4] /8 关 */
  const target = P.targetLevels;
  let lvl = Math.min(v.clearedCount + 1, target);
  const testEnd = fin(idx.clearedAt) ? idx.clearedAt + (idx.perfect ? 1400 : 660) : -Infinity;
  if (phase === 'CLEARED') lvl = now < testEnd ? v.clearedCount : Math.min(v.clearedCount + 1, target);
  if (phase === 'WON') lvl = target;
  const ls = String(lvl);
  if (R.lvShown !== ls) {
    R.lvAt = R.lvShown === '' ? -Infinity : now;
    R.lvShown = ls;
    txt(ui.lvD, ls);
    digitSize(ui.lvD, ls.length > 1);
  }
  const la = (now - R.lvAt) / 1000;
  const lvA = la >= 0 && la < 0.1 ? 0.4 + 0.6 * ease.outCubic(la / 0.1) : 1;
  op(ui.lvD, lvA * clamp(1 - testB * 1.3));
  op(ui.lvT, clamp(testB) * 0.92);
}

/* ------------------------------------------------------------------ 辩题屏：题目，或者这台机器此刻的状态 */

function mmss(sec: number) {
  const s = Math.max(0, Math.round(sec));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function topicTarget(f: Frame): [string, string, number] {
  const { now, v, idx, m } = f;
  const P = v.params;
  const t = v.topic?.text ?? '';
  if (m.waiting) return ['双人成行', f.mode === 'remote' ? `正在连接房间 ${m.roomId || ''}`.trim() : '等待主控台', -Infinity];
  switch (v.phase) {
    case 'LOBBY':
      // 比赛名（主控台名单里填的）；没填就是「双人成行」
      return [m.roster.title || '双人成行', `等待开始 · 共 ${P.targetLevels} 关 · 每方 ${mmss(P.initialTime)}`, -Infinity];
    case 'DRAW':
      if (fin(idx.skipAt) && idx.skipAt >= idx.drawAt - 1 && now < idx.skipAt + 1500) {
        return [`${idx.skipSide === 'con' ? '反方' : '正方'}跳题`, '换一道题', idx.skipAt];
      }
      // 观众三选一进行中（方案第 12.1 节）：备选在票数板上（topicvote.ts），这里说一声；定了以后照常滚到新题
      if (v.pick && !v.pick.winner) return ['观众正在选题', v.paused ? '暂停中' : v.pick.closed ? '统计中' : '三选一 · 扫码投票', NaN];
      if (!v.topic) return ['题库已抽空', '等主控台输入一道题', idx.drawAt];
      return [t, v.paused ? '暂停中' : `第 ${v.clearedCount + 1} 关 · 准备开始`, fin(idx.skipAt) && idx.skipAt >= idx.drawAt - 1 ? idx.skipAt + 1500 : idx.drawAt];
    case 'PLAY':
    case 'BONUS':
      return [t, v.paused ? '暂停中' : '', idx.drawAt];
    case 'CLEARED': {
      const at = idx.clearedAt + (idx.perfect ? 1400 : 660);
      if (fin(idx.clearedAt) && now < at) return [t, '', idx.drawAt];
      return [`第 ${v.clearedCount} 关 · ${v.lastClear?.perfect ? '完美过关' : '过关'}`, t, at];
    }
    case 'WON':
      return ['挑战成功', `${P.targetLevels} 关全部过关`, idx.wonAt];
    case 'LOST':
      return ['挑战失败', `已过关 ${v.clearedCount} / ${P.targetLevels}`, idx.lostAt];
  }
}

function setTopicText(R: Renderer, l1: string, l2: string) {
  const { box, l1: e, l2: e2 } = R.ui.topic;
  e.textContent = l1;
  e2.textContent = l2;
  e.style.whiteSpace = 'nowrap';
  e.style.removeProperty('text-wrap');
  let fs = l2 ? 32 : 34;
  e.style.fontSize = fs + 'px';
  const maxW = box.clientWidth;
  while (fs > 27 && e.scrollWidth > maxW + 1) {
    fs -= 1;
    e.style.fontSize = fs + 'px';
  }
  if (e.scrollWidth > maxW + 1 && !l2) {
    // 实在放不下：折成均衡的两行
    e.style.whiteSpace = 'normal';
    e.style.setProperty('text-wrap', 'balance');
    e.style.fontSize = '30px';
  }
}

function drawTopic(R: Renderer, f: Frame) {
  const { now } = f;
  const T = R.topic;
  const [l1, l2, hint] = topicTarget(f);
  const key = l1 + '\n' + l2;
  if (key !== T.key) {
    // 只是下面那行小字变了（暂停、准备开始）：直接换，题目不闪
    const same = T.init && l1 === T.l1;
    T.prev1 = T.l1;
    T.prev2 = T.l2;
    T.l1 = l1;
    T.l2 = l2;
    T.key = key;
    T.at = !T.init || same ? -Infinity : fin(hint) && hint > T.at && hint <= now && now - hint < 600 ? hint : now;
    T.init = true;
  }
  // 换字：旧字熄掉（余辉），新字在 0.22 秒后亮起
  const a = (now - T.at) / 1000;
  let s1 = T.l1;
  let s2 = T.l2;
  let o = 1;
  if (a >= 0 && a < 0.17) {
    s1 = T.prev1;
    s2 = T.prev2;
    o = clamp(aftArr(a)[0] / 0.8);
  } else if (a >= 0.17 && a < 0.22) o = 0;
  else if (a >= 0.22) o = clamp(ignite(a - 0.22));
  // 抽到新题：辩题屏先滚一下再停在新题上（reel.ts）。新题就是这一刻的 l1，开始滚的时刻就是换字的时刻
  const v = f.v;
  const rollAt = v.phase === 'DRAW' && v.topic && T.l1 === v.topic.text && fin(T.at) ? T.at : NaN;
  if (Number.isFinite(rollAt) && now - rollAt < 1600) {
    // 滚的时候直接排好新题（滚轮的最后一张照抄它的字号）
    s1 = T.l1;
    s2 = T.l2;
  }
  const sk = s1 + '\n' + s2;
  if (T.shown !== sk) {
    T.shown = sk;
    setTopicText(R, s1, s2);
  }
  if (Number.isFinite(rollAt) || R.reel) {
    R.reel ??= buildReel(R.ui.topic.box);
    const r = renderReel(R.reel, now, rollAt, [T.prev1, T.prev2], [T.l1, T.l2], R.ui.topic.l1);
    if (r.hideBox) {
      op(R.ui.topic.box, r.boxOp);
      return;
    }
  }
  op(R.ui.topic.box, o);
}
