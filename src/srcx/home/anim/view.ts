/**
 * 小动画的画面：一台缩小、简化的操作台（13 白色飞船操作台的零件）。只看引擎状态画，不自己算规则。
 * 双方计时屏、谁在发言（白框）、30 格票数条（蓝 = 票，琥珀 = 引信，红 = 最后一格）、评委票位、几盏状态灯、字幕。
 */

import { clockText, graceRemaining, inGrace, isDown, threshold, type Side } from '../../engine/index.ts';
import type { Sim, Tone } from './sim.ts';

const SIDES: Side[] = ['pro', 'con'];
const NAME: Record<Side, [string, string]> = { pro: ['正方', 'PRO'], con: ['反方', 'CON'] };
/** 复活灯亮多久（演示时间，毫秒） */
const REVIVE_MS = 2600;
/** 来票时那一格、那位评委闪一下 */
const HIT_MS = 320;
/** 发言方最后几秒数字变红 */
const LAST_SECONDS = 5000;

type Kids = (Node | string | null | false)[];
function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', ...kids: Kids): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  for (const k of kids) if (k !== null && k !== false) el.append(k);
  return el;
}
const lamp = (text: string) => h('span', 'lamp', text);

/** 只在值变了的时候才碰 DOM */
function setText(el: HTMLElement, v: string) {
  if (el.textContent !== v) el.textContent = v;
}
function setClass(el: HTMLElement, v: string) {
  if (el.className !== v) el.className = v;
}

interface SideUI {
  box: HTMLElement;
  glass: HTMLElement;
  digits: HTMLElement;
  spk: HTMLElement;
  down: HTMLElement;
  rev: HTMLElement;
  skip: HTMLElement | null;
}

export class View {
  readonly root: HTMLElement;
  readonly play: HTMLButtonElement;
  readonly again: HTMLButtonElement;
  private sides: Record<Side, SideUI>;
  private topic: HTMLElement;
  private lamps: { bonus: HTMLElement; last: HTMLElement; grace: HTMLElement; full: HTMLElement; clear: HTMLElement; perfect: HTMLElement; lost: HTMLElement };
  private bar: HTMLElement;
  private cells: HTMLElement[] = [];
  private judges: { box: HTMLElement; slots: HTMLElement[] }[] = [];
  private capDot: HTMLElement;
  private capText: HTMLElement;
  private prog: HTMLElement;
  private ff: HTMLElement;

  constructor(host: HTMLElement, sim: Sim) {
    const sc = sim.scene;
    const s = sim.s;
    const n = s.params.maxCells;

    this.play = h('button', 'key key-s mc-btn', h('span', 'cap', '暂停'));
    this.play.type = 'button';
    this.again = h('button', 'key key-s mc-btn', h('span', 'cap', '重放'));
    this.again.type = 'button';
    this.ff = h('span', 'stk stk-y mc-ff', h('b', '', '▶▶'), h('span', 'cn', '快进'));
    // 有快进的场景先留好位置（看不见），快进时再亮出来，免得标题栏换行、下面的内容跳
    if (!sc.steps.some((st) => (st.speed ?? 0) > 1.5)) this.ff.hidden = true;

    const side = (sd: Side): SideUI => {
      const digits = h('span', 'mc-dg', '00:00');
      const glass = h('div', 'mc-glass', digits);
      const spk = lamp('发言中');
      const down = lamp('倒地');
      const rev = lamp('复活');
      const skip = sc.showSkip ? lamp('跳题已用') : null;
      const box = h(
        'div',
        `mc-side mc-${sd}`,
        h('div', 'mc-name', NAME[sd][0], h('span', 'eng-en', NAME[sd][1])),
        glass,
        h('div', 'mc-sl', spk, down, rev, skip),
      );
      return { box, glass, digits, spk, down, rev, skip };
    };
    this.sides = { pro: side('pro'), con: side('con') };

    this.topic = h('span', 'mc-topic-t');
    this.lamps = {
      bonus: lamp('奖励时间'),
      last: lamp('最后一格'),
      grace: lamp('读秒'),
      full: lamp('已满'),
      clear: lamp('过关'),
      perfect: lamp('完美'),
      lost: lamp('失败'),
    };
    this.lamps.grace.classList.add('mc-l-grace');

    this.bar = h('div', 'mc-bar');
    this.bar.style.setProperty('--n', String(n));
    this.bar.style.setProperty('--th', String(threshold(s.params)));
    for (let i = 0; i < n; i++) {
      const c = h('i', 'c');
      this.cells.push(c);
      this.bar.append(c);
    }
    const th = threshold(s.params);
    const thLabel = h('span', 'mc-th', `过线 ${th}`);
    thLabel.style.setProperty('--th', String(th));
    thLabel.style.setProperty('--n', String(n));
    const scale = h('div', 'mc-scale', h('span', '', '1'), thLabel, h('span', '', String(n)));

    const jrow = h('div', 'mc-judges', h('span', 'eng', '评委'));
    for (const j of s.judges) {
      const slots = Array.from({ length: s.params.maxVotes }, () => h('i', 'sl'));
      const box = h('span', 'mc-j', h('b', '', String(j.seat)), ...slots);
      this.judges.push({ box, slots });
      jrow.append(box);
    }

    this.capDot = h('span', 'dot');
    this.capText = h('span', 'mc-cap-t');
    this.prog = h('i', '');

    const fast = (d: string) => h('span', `dz ${d}`);
    this.root = h(
      'div',
      'pn mc-pn',
      fast('tl'),
      fast('tr'),
      fast('bl'),
      fast('br'),
      h('div', 'mc-head', h('span', 'eng mc-title', sc.title, h('span', 'eng-en', 'Demo')), this.ff, h('span', 'mc-sp'), this.play, this.again),
      h('div', 'mc-clocks', this.sides.pro.box, this.sides.con.box),
      h('div', 'mc-topic', this.topic),
      h('div', 'mc-lamps', this.lamps.bonus, this.lamps.last, this.lamps.grace, this.lamps.full, this.lamps.clear, this.lamps.perfect, this.lamps.lost),
      h('div', 'mc-barw', this.bar, scale),
      jrow,
      h('div', 'mc-cap', this.capDot, this.capText),
      h('div', 'mc-prog', this.prog),
      h('p', 'note mc-note', `${sc.note}。演示用的时间缩短了，规则和正式比赛一样，由真的规则引擎算出来。`),
    );
    this.capText.setAttribute('aria-live', 'polite');
    host.replaceChildren(this.root);
  }

  setPlaying(on: boolean) {
    setText(this.play.firstElementChild as HTMLElement, on ? '暂停' : '播放');
    this.play.setAttribute('aria-pressed', String(!on));
  }

  render(sim: Sim) {
    const s = sim.s;
    const t = sim.t;
    const p = s.params;
    const cellMs = p.cellSeconds * 1000;

    /* ---- 双方计时屏 ---- */
    for (const sd of SIDES) {
      const ui = this.sides[sd];
      const rem = s[sd].remaining;
      const down = isDown(s, sd);
      const speaking = s.speaker === sd && (s.phase === 'PLAY' || s.phase === 'BONUS');
      // 剩余时间回复：奖励时间里有人在说，不说的这一方在回复
      const healing = s.phase === 'BONUS' && s.speaker !== 'none' && s.speaker !== sd && !s.paused;
      const lastSecs = s.phase === 'PLAY' && s.speaker === sd && rem > 0 && rem <= LAST_SECONDS;
      const tone = down && !healing ? 'is-down' : healing ? 'is-heal' : lastSecs ? 'is-last' : '';
      setText(ui.digits, clockText(rem));
      setClass(ui.glass, `mc-glass ${tone} ${speaking ? 'is-spk' : ''}`);
      setClass(ui.spk, speaking ? 'lamp on on-white' : 'lamp');
      setClass(ui.down, down ? 'lamp on on-red' : 'lamp');
      const rv = sim.fx.revive[sd];
      setClass(ui.rev, rv !== undefined && t - rv < REVIVE_MS && !down ? 'lamp on on-green' : 'lamp');
      if (ui.skip) setClass(ui.skip, s[sd].skipsLeft < p.skipsPerSide ? 'lamp on on-white' : 'lamp');
    }

    setText(this.topic, s.topic?.text ?? '—');

    /* ---- 状态灯 ---- */
    const L = this.lamps;
    const grace = inGrace(s) ? graceRemaining(s) : null;
    setClass(L.bonus, s.phase === 'BONUS' ? 'lamp on on-amber' : 'lamp');
    setClass(L.last, s.lastCellOn ? 'lamp on on-red blink' : 'lamp');
    setText(L.grace, grace !== null ? `读秒 ${Math.ceil(grace / 1000)}` : '读秒');
    setClass(L.grace, grace !== null ? 'lamp mc-l-grace on on-red' : 'lamp mc-l-grace');
    setClass(L.full, s.phase === 'BONUS' && s.totalCells >= p.maxCells ? 'lamp on on-amber' : 'lamp');
    const cleared = s.phase === 'CLEARED' || s.phase === 'WON';
    setClass(L.clear, cleared ? 'lamp on on-orange' : 'lamp');
    setClass(L.perfect, cleared && s.lastClear?.perfect ? 'lamp on on-orange' : 'lamp');
    setClass(L.lost, s.phase === 'LOST' ? 'lamp on on-red' : 'lamp');

    /* ---- 票数条 / 引信 ---- */
    const th = threshold(p);
    const hit = t - sim.fx.cell < HIT_MS;
    setClass(this.bar, `mc-bar ${t - sim.fx.crossed < 700 ? 'is-crossed' : ''}`);
    if (s.phase === 'BONUS' || cleared) {
      const burnt = Math.min(s.burned, s.totalCells * cellMs) / cellMs;
      const whole = Math.floor(burnt + 1e-9);
      const frac = burnt - whole;
      for (let i = 0; i < this.cells.length; i++) {
        let c = 'c e';
        if (i < s.totalCells) {
          if (i < whole) c = 'c o';
          else if (i === whole && frac > 0.001) c = 'c b';
          else c = 'c f';
          if (s.lastCellOn && i >= whole) c += ' r';
        }
        if (hit && s.phase === 'BONUS' && i === s.totalCells - 1) c += ' hit';
        setClass(this.cells[i], c);
        if (c.startsWith('c b')) this.cells[i].style.setProperty('--p', frac.toFixed(3));
      }
    } else {
      for (let i = 0; i < this.cells.length; i++) {
        let c = i < s.voteCount ? 'c v' : i < th ? 'c e' : 'c x';
        if (hit && s.phase === 'PLAY' && i === s.voteCount - 1) c += ' hit';
        setClass(this.cells[i], c);
      }
    }

    /* ---- 评委票位：亮蓝 = 有票，慢慢变亮 = 回充中，暗 = 用掉了 ---- */
    for (let k = 0; k < this.judges.length; k++) {
      const j = s.judges[k];
      const ui = this.judges[k];
      if (!j) continue;
      const v = sim.fx.vote[j.seat];
      setClass(ui.box, `mc-j ${v !== undefined && t - v < HIT_MS ? 'hit' : ''}`);
      ui.slots.forEach((el, i) => {
        if (i < j.votes) setClass(el, 'sl on');
        else if (i === j.votes && s.phase === 'BONUS' && j.recharge > 0) {
          setClass(el, 'sl chg');
          el.style.setProperty('--p', Math.min(1, j.recharge / (p.rechargeSeconds * 1000)).toFixed(3));
        } else setClass(el, 'sl');
      });
    }

    /* ---- 字幕、进度、快进 ---- */
    setClass(this.capDot, `dot ${toneDot(sim.caption.tone)}`);
    setText(this.capText, sim.caption.text);
    this.prog.style.transform = `scaleX(${Math.min(1, t / sim.scene.end).toFixed(4)})`;
    if (!this.ff.hidden) {
      const ff = sim.speed > 1.5;
      setClass(this.ff, `stk stk-y mc-ff ${ff ? '' : 'is-idle'}`);
      setText(this.ff.lastElementChild as HTMLElement, `快进 ×${ff ? sim.speed : 4}`);
    }
  }
}

function toneDot(t: Tone): string {
  return t === 'off' ? '' : `dot-${t}`;
}

