/**
 * 每帧画一次：view（advance 推到「现在」的状态）给连续量（钟、引信、回票、读秒），
 * 事件时刻表（Idx）给动效的年龄。灯的语言照样张 13：点亮过冲、余辉、顿帧、保护罩、灯测试。
 *
 * 暂停时「正在走的灯」全部定住：火头闪烁、交输光导、发言光点、冒号、最后一格的闪烁都用状态里的量
 * （剩余时间、已烧时间、读秒已走时间）当时钟，这些量暂停时不动，画面也就不动。
 */

import {
  clockText,
  graceRemaining,
  inGrace,
  isDown,
  isLowTime,
  other,
  stanceSwapped,
  type Side,
  type State,
} from '../engine/index.ts';
import type { UI } from './build.ts';
import type { Idx } from './idx.ts';
import type { ReelUI } from './reel.ts';
import {
  AFT_TEST,
  OFF,
  Switch,
  aftArr,
  guardK,
  igWarm,
  ignite,
  lamp,
  mx2,
  pressLatch,
  press,
  setGuard,
  setSeg,
  setTest,
  testLevel,
  type Lv,
} from './lamps.ts';
import { ARR, FINAL_MS, GLASS_H } from './layout.ts';
import type { Model } from './model.ts';
import { renderConsole } from './render-console.ts';
import { att, clamp, cls, digitSize, ease, lerp, op, sty, txt } from './util.ts';

export interface Frame {
  now: number;
  v: State;
  idx: Idx;
  m: Model;
  lite: boolean;
  mode: 'demo' | 'remote' | 'local';
}

const SIDES: Side[] = ['pro', 'con'];
/** 掉电时屏幕闪两下 */
const BO: [number, number][] = [
  [0.06, 1.32],
  [0.09, 0.22],
  [0.12, 0.92],
  [0.15, 0.3],
  [0.19, 0.8],
  [0.25, 0.42],
];
/** 倒地后只剩暗灰的待机字（再叠 12% 读数白） */
const DOWN = 0.12;
/** 有人发言时，另一方的读数压到这个亮度（读数白 × 0.68 对玻璃黑约 7.8:1，仍高于 7:1） */
const QUIET = 0.68;

const fin = (x: number) => Number.isFinite(x);
const maxFin = (...xs: number[]) => {
  let m = -Infinity;
  for (const x of xs) if (x > m) m = x;
  return m;
};

interface IdState {
  key: string;
  from: string;
  at: number;
  init: boolean;
}

export class Renderer {
  readonly sw = {
    spk: { pro: new Switch(), con: new Switch() },
    low: { pro: new Switch(), con: new Switch() },
    dn: { pro: new Switch(), con: new Switch() },
    quiet: { pro: new Switch(), con: new Switch() },
    skipG: { pro: new Switch(), con: new Switch() },
    skipU: { pro: new Switch(), con: new Switch() },
    ring: { pro: new Switch(), con: new Switch() },
    up: { pro: new Switch(), con: new Switch() },
  };
  /** 这一帧算好的复活时刻（drawScreen 算，drawId 用） */
  readonly rev: Record<Side, { at: number; manual: boolean }> = {
    pro: { at: -Infinity, manual: false },
    con: { at: -Infinity, manual: false },
  };

  /**
   * 复活的时刻。引擎把 revive 事件的时刻记在那一段推进的末尾（可能晚到下一个到点时刻，最多晚 20 秒），
   * 所以：看得到「倒地 → 有时间」这一下就用看到的时刻；刚打开页面（或定格截图）时按回血速度倒推。
   */
  private reviveAt(side: Side, f: Frame) {
    const { now, v, idx } = f;
    const down = isDown(v, side) && v.phase !== 'LOBBY';
    const sw = this.sw.up[side].set(!down, now);
    const e = idx.revive[side];
    const r = this.rev[side];
    if (e.manual && fin(e.at) && (!fin(sw.at) || e.at >= sw.at - 1500)) {
      r.at = e.at;
      r.manual = true;
    } else if (sw.on && fin(sw.at)) {
      r.at = sw.at;
      r.manual = false;
    } else if (fin(e.at)) {
      let at = e.at;
      if (v.phase === 'BONUS' && v.speaker === other(side) && v.params.healRate > 0) at = Math.min(at, now - v[side].remaining / v.params.healRate);
      r.at = at;
      r.manual = false;
    } else {
      r.at = -Infinity;
      r.manual = false;
    }
    return r;
  }
  readonly idState: Record<Side, IdState> = {
    pro: { key: '', from: '', at: -Infinity, init: false },
    con: { key: '', from: '', at: -Infinity, init: false },
  };
  /** 控制台其他部分的开关（render-console.ts 用） */
  readonly cs: Record<string, Switch> = {};
  sw2(name: string): Switch {
    return (this.cs[name] ??= new Switch());
  }
  rosterVer = -1;
  /** 辩题屏 */
  topic = { key: '', l1: '', l2: '', prev1: '', prev2: '', at: -Infinity, init: false, shown: '' };
  /** 抽题的滚轮（第一次抽题时才搭） */
  reel: ReelUI | null = null;
  lvShown = '';
  lvAt = -Infinity;

  constructor(readonly ui: UI) {}

  render(f: Frame) {
    const { now, v, idx } = f;
    const ui = this.ui;

    /* ---- 灯测试：过关、通关时整台所有灯一起亮 ---- */
    setTest(this.testLv(f));

    /* ---- 计时屏 ---- */
    for (const side of SIDES) this.drawScreen(side, f);

    /* ---- 身份位 ---- */
    if (this.rosterVer !== f.m.rosterVer) {
      this.rosterVer = f.m.rosterVer;
      this.applyRoster(f);
    }
    for (const side of SIDES) this.drawId(side, f);

    /* ---- 其余：告警板、中控条、票数条、评委、辩题、关卡 ---- */
    renderConsole(this, f);

    /* ---- 横梁灯带：过线从中间向两边亮开；完美过关再来一次；通关后常亮 ---- */
    const testB = testLevel()[0];
    let lipO = 0;
    let lipS = 1;
    const pulse = (t0: number) => {
      const a = now - t0;
      if (a >= 0 && a < 1000) {
        lipS = ease.outExpo(clamp(a / 420));
        lipO = Math.max(lipO, a < 300 ? 1 : 1 - (a - 300) / 700);
        return true;
      }
      return false;
    };
    const crossPulse = fin(idx.crossedAt) && pulse(idx.crossedAt + ARR);
    if (!crossPulse && idx.perfect && fin(idx.clearedAt)) pulse(idx.clearedAt + 700);
    if (v.phase === 'WON' && fin(idx.wonAt) && now > idx.wonAt + 900) {
      lipO = Math.max(lipO, 0.55 * ease.outCubic(clamp((now - idx.wonAt - 900) / 600)));
      lipS = 1;
    } else if (v.phase === 'WON' && !fin(idx.wonAt)) {
      lipO = 0.55;
    }
    if (testB > 0.01 && lipO < testB * 0.8) {
      lipO = testB * 0.8;
      lipS = 1;
    }
    sty(ui.lip, 'transform', `scaleX(${lipS.toFixed(3)})`);
    op(ui.lip, lipO);

    // 两块玻璃上扫过一道斜光（过线）
    const a = now - (idx.crossedAt + ARR);
    if (fin(idx.crossedAt) && a >= 0 && a < 600 && !f.lite) {
      const k = ease.outCubic(clamp(a / 600));
      const so = 1 - (a / 600) * (a / 600);
      sty(ui.scr.pro.swp, 'transform', `translateX(${lerp(762, -360, k).toFixed(1)}px)`);
      sty(ui.scr.con.swp, 'transform', `translateX(${lerp(-360, 762, k).toFixed(1)}px)`);
      op(ui.scr.pro.swp, so);
      op(ui.scr.con.swp, so);
    } else {
      op(ui.scr.pro.swp, 0);
      op(ui.scr.con.swp, 0);
    }
  }

  /** 灯测试的亮度。过关：顿 0.06 秒后 0.6 秒（完美过关先让引信满格走一遍，再测 0.7 秒）；通关：0.8 秒 */
  testWindows(idx: Idx): [number, number][] {
    const w: [number, number][] = [];
    if (fin(idx.clearedAt)) {
      const t0 = idx.clearedAt + (idx.perfect ? 700 : 60);
      w.push([t0, t0 + (idx.perfect ? 700 : 600)]);
    }
    if (fin(idx.wonAt)) w.push([idx.wonAt + 100, idx.wonAt + 900]);
    return w;
  }

  private testLv(f: Frame): Lv {
    let r: Lv = OFF;
    for (const [a, b] of this.testWindows(f.idx)) {
      if (f.now >= a && f.now < b) r = mx2(r, [ignite((f.now - a) / 1000), igWarm((f.now - a) / 1000)]);
      else if (f.now >= b) r = mx2(r, aftArr((f.now - b) / 1000, AFT_TEST));
    }
    return r;
  }

  /* ================================================================ 计时屏 */

  private drawScreen(side: Side, f: Frame) {
    const { now, v, idx } = f;
    const S = this.ui.scr[side];
    const P = v.params;
    const rem = v[side].remaining;
    const secs = Math.ceil(Math.round(Math.max(0, rem) * 1000) / 1e6);
    // 显示到 99:59 为止（spec §5.4）
    const str = secs > 5999 ? '99:59' : clockText(rem);
    const voting = v.phase === 'PLAY' || v.phase === 'BONUS';
    const running = v.phase === 'PLAY' && v.speaker === side && !v.paused && rem > 0;
    const healing = v.phase === 'BONUS' && v.speaker === other(side) && !v.paused && P.healRate > 0;
    const down = isDown(v, side) && v.phase !== 'LOBBY';

    // 写字（变了才写）
    if (S.shown !== str) {
      for (let k = 0; k < 5; k++) {
        if (k === 2) continue;
        const ch = str[k];
        if (S.shown[k] !== ch) {
          S.lit[k].textContent = ch;
          S.dim[k].textContent = ch;
        }
      }
      S.shown = str;
    }

    // 跳秒：变了的那一位从 40% 爬回全亮，不滚动不位移
    let age = Infinity;
    let prev: string | null = null;
    if (running) {
      age = secs * 1000 - rem;
      prev = clockText((secs + 1) * 1000);
    } else if (healing && secs > 0) {
      age = (rem - (secs - 1) * 1000) / P.healRate;
      prev = clockText((secs - 1) * 1000);
    }
    const tickA = age < 100 ? 0.4 + 0.6 * ease.outCubic(age / 100) : 1;
    for (let k = 0; k < 5; k++) {
      let a = 1;
      if (k === 2) {
        if (running) a = (secs * 1000 - rem) % 1000 < 500 ? 1 : 0.5;
      } else if (prev && age < 100 && prev[k] !== str[k]) {
        a = tickA;
      }
      op(S.lit[k], a);
    }

    // 掉电（倒地）、开机（复活）
    const dm = idx.down[side];
    const rv = this.reviveAt(side, f);
    let M = 1;
    if (down) {
      const a = (now - dm.at) / 1000;
      M = DOWN;
      if (!dm.manual && a >= 0 && a < 0.25) for (const [x, val] of BO) if (a < x) {
        M = val;
        break;
      }
    }
    // 剩余时间回复中（奖励时间里对方在说）：数字换成橙色、不压暗，一眼看出这一方的时间在涨（站主 2026-11-29）
    cls(S.litL, 'heal', healing && !down);
    // 发言方之外的那一方（双方都有时间时）压暗一点，谁在说一眼分得清；正在回复时间的那一方除外
    const quietOn = voting && v.speaker !== 'none' && v.speaker !== side && !down && !healing;
    const q = this.sw.quiet[side].set(quietOn, now, fin(idx.speakerAt) ? idx.speakerAt : undefined);
    const qa = clamp((now - q.at) / 250);
    const qk = q.on ? lerp(1, QUIET, qa) : lerp(QUIET, 1, qa);
    op(S.litL, clamp(M) * (down ? 1 : qk));

    let B: { h: number; ln: number; k: number } | null = null;
    if (!down && !rv.manual && fin(rv.at)) {
      const a = (now - rv.at) / 1000;
      if (a >= 0 && a < 0.5) {
        if (a < 0.05) B = { h: 0.5, ln: a / 0.05, k: 0 };
        else {
          const k = ease.outCubic(clamp((a - 0.05) / 0.24));
          B = { h: 0.5 * (1 - k), ln: 1 - clamp((a - 0.18) / 0.22), k };
        }
      }
    }
    if (B) {
      sty(S.litL, 'clip-path', `inset(${(B.h * 100).toFixed(2)}% 0 ${(B.h * 100).toFixed(2)}% 0)`);
      sty(S.b1, 'top', ((0.5 - 0.5 * B.k) * GLASS_H).toFixed(1) + 'px');
      sty(S.b2, 'top', ((0.5 + 0.5 * B.k) * GLASS_H).toFixed(1) + 'px');
      op(S.b1, B.ln);
      op(S.b2, B.k > 0 ? B.ln : 0);
    } else {
      sty(S.litL, 'clip-path', 'none');
      op(S.b1, 0);
      op(S.b2, 0);
    }

    // 玻璃：闪白（过线）、闪红（掉电）、开机余光、灯测试
    const testB = testLevel()[0];
    let ww = 0.035 * clamp(testB);
    let wr = 0;
    const ac = now - (idx.crossedAt + ARR);
    if (fin(idx.crossedAt) && ac >= 0 && ac < 1200) ww = Math.max(ww, ac < 70 ? 0.3 : 0.3 * Math.exp(-(ac - 70) / 160));
    if (B) ww = Math.max(ww, 0.16 * (1 - B.k));
    if (M > 1) ww = Math.max(ww, 0.2 * (M - 1));
    if (down && !dm.manual) {
      const ak = (now - dm.at) / 1000;
      if (ak >= 0 && ak < 1) wr = ak < 0.25 ? (M > 0.6 ? 0.46 : 0.2) : 0.46 * Math.exp(-(ak - 0.25) / 0.12);
    }
    op(S.wash, ww);
    op(S.washR, wr);

    // 剩余时间回复：每到一秒，回复的那一方屏边缘亮一圈橙
    let eg = 0;
    if (v.phase === 'BONUS' && v.speaker === other(side) && P.healRate > 0) {
      const b = v.burned;
      const j = Math.floor(b / 1000);
      if (j >= 1) eg = 0.95 * Math.exp(-(b - j * 1000) / 160);
    } else if (v.phase === 'CLEARED' && fin(idx.clearedAt) && now - idx.clearedAt < 500) {
      eg = 0;
    }
    op(S.edge, eg);

    // 最后 5 秒倒数（站主 2026-11-29）：发言方的时间走到 5 秒以内，数字变红，每过一秒「跳」一下，屏边缘的光换成红色
    const final = running && rem <= FINAL_MS;
    cls(S.litL, 'final', final);
    cls(S.edgeA, 'fin', final);
    const pop = final ? Math.exp(-age / 180) : 0;
    // 三层数字（亮字、暗字、88 底纹）一起放大，不然底下的暗字会从边上露出来
    const popT = pop > 0.01 ? `scale(${(1 + 0.07 * pop).toFixed(3)})` : 'none';
    sty(S.litL, 'transform', popT);
    sty(S.dimL, 'transform', popT);
    sty(S.ghost, 'transform', popT);

    // 时间告急：走字时每一秒，屏边缘亮一圈琥珀（最后 5 秒是红的，更亮）
    let ea = 0;
    if (running && (isLowTime(v, side) || final)) ea = final ? 0.5 + 0.5 * Math.exp(-age / 260) : 0.25 + 0.7 * Math.exp(-age / 320);
    op(S.edgeA, ea);

    op(S.ghost, 0.045 + 0.05 * clamp(testB));
    // 环境：玻璃上那道斜向反光极慢地来回移动
    if (!f.lite) sty(S.refl, 'transform', `translateX(${(70 * Math.sin((2 * Math.PI * now) / 40000) + (side === 'pro' ? 0 : 40)).toFixed(1)}px)`);

    // 屏幕外框的发言光导 + 屏上沿「发言中」
    const spOn = voting && v.speaker === side;
    const sp = this.sw.spk[side].set(spOn, now, fin(idx.speakerAt) ? idx.speakerAt : undefined);
    const spL = sp.lv(now);
    // 暂停时发言方的边框慢慢呼吸（2.4 秒一次），别的灯都定住
    let br = 1;
    if (spOn && v.paused && fin(idx.pauseAt)) br = 0.55 + 0.45 * Math.cos((2 * Math.PI * (now - idx.pauseAt)) / 2400);
    else if (spOn && v.paused) br = 0.75;
    op(S.spkr, clamp(spL[0]) * 0.95 * br);
    op(S.spke, clamp(spL[0]) * 0.92 * br);
    setSeg(S.spk.s[0], spL);

    // 告急
    const lowOn = isLowTime(v, side) && v.phase !== 'LOBBY' && v.phase !== 'WON' && v.phase !== 'LOST';
    const lowHint = running ? now - (P.lowTimeSeconds * 1000 - rem) : undefined;
    setSeg(S.low.s[0], this.sw.low[side].set(lowOn, now, lowHint).lv(now));

    // 倒地（改时间引起的只更新显示，不播动效）
    const dsw = this.sw.dn[side].set(down, now, fin(dm.at) ? dm.at : undefined);
    const dLv: Lv = dm.manual ? (down ? [1, 0] : OFF) : dsw.lv(now, 1.45, 0.06);
    setSeg(S.dn.s[0], dLv);
    // 复活：绿灯亮 2.6 秒
    let rLv: Lv = OFF;
    if (!rv.manual && fin(rv.at) && now >= rv.at) rLv = lamp(now < rv.at + 2600, now < rv.at + 2600 ? rv.at : rv.at + 2600, now, 1.4, 0.05);
    setSeg(S.rv.s[0], rLv);
    // 身份板的 FAULT / AVAIL
    const I = this.ui.id[side];
    setSeg(I.st.s[0], dLv);
    const avail = !down && voting && fin(rv.at) && rv.at >= dm.at && rv.at >= idx.drawAt;
    setSeg(I.st.s[1], avail ? (rv.manual ? [1, 0] : lamp(true, rv.at, now, 1.4, 0.05)) : OFF);
  }

  /* ================================================================ 身份位 */

  private applyRoster(f: Frame) {
    const R = f.m.roster;
    for (const side of SIDES) {
      const I = this.ui.id[side];
      const p = R[side];
      txt(I.nm, p?.name || (side === 'pro' ? '正方' : '反方'));
      if (p?.photo) {
        if (I.img.getAttribute('src') !== p.photo) I.img.src = p.photo;
        I.img.style.display = '';
        I.npl.style.display = 'none';
      } else {
        I.img.removeAttribute('src');
        I.img.style.display = 'none';
        I.npl.style.display = '';
      }
    }
    this.ui.judges.forEach((J, i) => {
      const p = R.judges[i];
      if (J.nm) {
        const name = p?.name || `评委 ${i + 1}`;
        txt(J.nm, name);
        const n = [...name].length;
        J.nm.style.fontSize = (n <= 3 ? 18 : Math.max(11, Math.floor(64 / n))) + 'px';
        J.nm.style.letterSpacing = n <= 3 ? '.06em' : '0';
      }
      if (J.img && J.npl) {
        if (p?.photo) {
          if (J.img.getAttribute('src') !== p.photo) J.img.src = p.photo;
          J.img.style.display = '';
          J.npl.style.display = 'none';
        } else {
          J.img.removeAttribute('src');
          J.img.style.display = 'none';
          J.npl.style.display = '';
        }
      }
    });
  }

  private drawId(side: Side, f: Frame) {
    const { now, v, idx } = f;
    const I = this.ui.id[side];
    const st = this.idState[side];
    const voting = v.phase === 'PLAY' || v.phase === 'BONUS';
    const grace = inGrace(v);
    const stance = v.topic ? f.m.stances[v.topic.id] : undefined;
    // 随机事件「立场互换」：立场牌对调；这道题没有立场字时写「反方立场 / 正方立场」
    const swapped = stanceSwapped(v);
    const sText = stance ? stance[(side === 'pro') !== swapped ? 0 : 1] : swapped ? (side === 'pro' ? '反方立场' : '正方立场') : '';
    const showStance = !!sText && (v.phase === 'DRAW' || voting || v.phase === 'CLEARED');
    const key = grace ? 'grace' : showStance ? 'stance:' + sText : 'photo';

    // 换内容：白色盖板滑下来盖住，再收上去露出新内容
    if (key !== st.key) {
      const hint = maxFin(idx.drawAt, idx.graceAt, idx.graceCancelAt, idx.lostAt, idx.startAt);
      st.from = st.init ? st.key : 'photo';
      st.at = !st.init ? (fin(hint) && hint <= now ? hint : -Infinity) : fin(hint) && hint > st.at && hint <= now && now - hint < 600 ? hint : now;
      st.key = key;
      st.init = true;
    }
    const a = (now - st.at) / 1000;
    let shc = 0;
    if (a >= 0 && a < 0.16) shc = (a / 0.16) * (a / 0.16);
    else if (a >= 0.16 && a < 0.3) {
      const k = a - 0.16;
      shc = k < 0.09 ? 1 - 0.045 * Math.sin((Math.PI * k) / 0.09) : 1;
    } else if (a >= 0.3 && a < 0.48) shc = 1 - ease.outCubic((a - 0.3) / 0.18);
    const showKey = a >= 0 && a < 0.16 ? st.from : st.key;
    sty(I.shut, 'transform', `translateY(${((shc - 1) * 100).toFixed(2)}%)`);
    const mode = showKey === 'grace' ? 'grace' : showKey.startsWith('stance:') ? 'stance' : 'photo';
    const c = I as unknown as { _mode?: string };
    if (c._mode !== showKey) {
      c._mode = showKey;
      I.plq.style.display = mode === 'stance' ? 'block' : 'none';
      I.grd.style.display = mode === 'grace' ? 'block' : 'none';
      if (mode === 'stance') {
        const t = showKey.slice(7);
        const n = Math.max(1, [...t].length);
        I.pOff.textContent = t;
        I.pOff.style.fontSize = Math.min(92, Math.floor(208 / n) - 6) + 'px';
        const crew = I.plq.querySelector('.crew');
        if (crew) crew.textContent = swapped ? '立场互换 · SWAPPED' : side === 'pro' ? 'CREW A' : 'CREW B';
      }
    }

    // 读秒读数
    if (mode === 'grace') {
      const gr = graceRemaining(v);
      const n = gr === null ? 0 : Math.ceil(Math.round(gr * 1000) / 1e6);
      const t = String(n);
      txt(I.grdD, t);
      digitSize(I.grdD, t.length > 1);
      const el = v.graceElapsed ?? 0;
      const age = el % 1000;
      op(I.grdD, gr === null ? 0.5 : age < 100 ? 0.4 + 0.6 * ease.outCubic(age / 100) : 1);
    }

    // 倒地：照片压暗 55%；复活：慢慢亮回来
    const down = isDown(v, side) && v.phase !== 'LOBBY';
    const dm = idx.down[side];
    const rv = this.rev[side];
    let dv = 0;
    if (mode !== 'grace') {
      if (down) dv = dm.manual || !fin(dm.at) ? 0.55 : 0.55 * clamp((now - dm.at) / 180);
      else if (!rv.manual && fin(rv.at) && now - rv.at < 500 && now >= rv.at) dv = 0.55 * (1 - ease.outCubic((now - rv.at) / 500));
    }
    op(I.dim, dv);

    // 跳题：SKIP 键按下、闪一下，保护罩扣上，「已用」亮
    const P = v.params;
    const sAt = idx.skip[side];
    const closeAt = fin(sAt) ? sAt + 350 : -Infinity;
    const used = v[side].skipsLeft <= 0 && v.phase !== 'LOBBY';
    const closed = v[side].skipsLeft <= 0 && (!fin(sAt) || now >= closeAt);
    const g = this.sw.skipG[side].set(closed, now, closed ? closeAt : undefined);
    setGuard(I.gd, guardK(g.on, g.at, now, -0.12));
    let skL: Lv = OFF;
    if (fin(sAt) && now >= sAt && now < sAt + 1600) skL = lamp(now < sAt + 1200, now < sAt + 1200 ? sAt : sAt + 1200, now, 1.6, 0.12);
    setSeg(I.sk.s[0], skL);
    press(I.sk, fin(sAt) && now >= sAt ? (now < sAt + 300 ? pressLatch(true, sAt, now) : pressLatch(false, sAt + 300, now)) : 0);
    const u = this.sw.skipU[side].set(used && P.skipsPerSide > 0 && (!fin(sAt) || now >= closeAt), now, fin(closeAt) ? closeAt : undefined);
    setSeg(I.used.s[0], u.lv(now));

    // 外圈光导：发言方亮着，一颗很淡的光点慢慢绕着走；通关时两圈一起亮；立场字揭开时光沿那一圈跑一遍
    const O = this.ui.og[side];
    const ringOn = (voting && v.speaker === side) || v.phase === 'WON';
    const rs = this.sw.ring[side].set(ringOn, now, v.phase === 'WON' ? idx.wonAt + 900 : fin(idx.speakerAt) ? idx.speakerAt : undefined);
    const sp = clamp(rs.lv(now)[0]);
    let core = sp * 0.6;
    let glow = sp * 0.3;
    let dash = 'none';
    if (mode === 'stance') {
      const ad = (now - st.at) / 1000 - (side === 'pro' ? 0.54 : 0.62);
      if (ad >= 0 && ad < 1.5) {
        const k = ease.outCubic(clamp(ad / 0.55));
        const fz = ad < 0.6 ? 1 : Math.exp(-(ad - 0.6) / 0.3);
        dash = `${(O.L * k).toFixed(1)} ${(O.L + 20).toFixed(0)}`;
        core = Math.max(core, fz);
        glow = Math.max(glow, fz * 0.8);
      }
    }
    att(O.core, 'stroke-dasharray', dash);
    att(O.glow, 'stroke-dasharray', dash);
    op(O.core, core);
    op(O.glow, glow);
    if (sp > 0.01) {
      // 光点的时钟：闯关时是这一方已经说了多久，奖励时间是已烧时间——暂停时一起停
      const hold = idx.holdOffset(now);
      const clock = v.phase === 'PLAY' ? -v[side].remaining : v.phase === 'BONUS' ? v.burned - hold : now;
      const pt = O.core.getPointAtLength(((((clock / 10000) % 1) + 1) % 1) * O.L);
      att(O.dot, 'cx', pt.x.toFixed(1));
      att(O.dot, 'cy', pt.y.toFixed(1));
      op(O.dot, sp * 0.9);
    } else op(O.dot, 0);
  }
}
