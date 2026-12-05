/**
 * 主控台的热键和操作（spec §10.1：所有操作都要有键盘热键）。纯函数，不碰 DOM，方便单独测。
 *
 * 一次按键的路线：keyToAction(按键) → Action → intentFor(Action, 状态) → 引擎事件 / 打开对话框 / 提示。
 * 按键一律认 e.code（物理键位），所以中文输入法开着时也能用（那时 e.key 是 "Process"）。
 */

import {
  alarming,
  curEvent,
  eligibleCards,
  eventsOn,
  fuseRemaining,
  inGrace,
  isDown,
  lastEvent,
  lockedSide,
  platinumOn,
  type Event,
  type Side,
  type Speaker,
  type State,
} from '../engine/index.ts';

export type Action =
  | { kind: 'primary' }
  | { kind: 'speaker'; speaker: Speaker }
  /** 换人：正方在说就换反方，反方在说就换正方；没人在说时，让上一位发言人的对方开始 */
  | { kind: 'swap' }
  | { kind: 'pause' }
  | { kind: 'proxy'; seat: number }
  | { kind: 'manualVote' }
  | { kind: 'reduce'; seat: number | null }
  | { kind: 'skip'; side: Side }
  | { kind: 'forceClear' }
  | { kind: 'setTime'; side?: Side }
  | { kind: 'redraw' }
  | { kind: 'topic' }
  | { kind: 'judgeCount' }
  | { kind: 'undo' }
  | { kind: 'screen' }
  | { kind: 'legend' }
  /** 随机事件：立刻来一张（方案第 12.2 节）；警报响着时 Esc 取消 */
  | { kind: 'event' }
  | { kind: 'escape' };

export interface KeyLike {
  key: string;
  code: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}

/** 按键 → 操作。不认识的键返回 null（交给浏览器）。 */
export function keyToAction(e: KeyLike): Action | null {
  if (e.altKey) return null;
  if (e.ctrlKey || e.metaKey) {
    return e.code === 'KeyZ' && !e.shiftKey ? { kind: 'undo' } : null;
  }
  const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
  if (digit) {
    const seat = Number(digit[1]);
    return e.shiftKey ? { kind: 'reduce', seat } : { kind: 'proxy', seat };
  }
  const sh = e.shiftKey;
  switch (e.code) {
    case 'Enter':
    case 'NumpadEnter':
      return sh ? null : { kind: 'primary' };
    // 发言键照常用计时器的习惯（站主定的）：逗号正方、句号反方、空格换人、P 暂停。
    // 早先排练用过的 A / L 留着当别名，键帽和热键表上只印新的。
    case 'Space':
      return sh ? null : { kind: 'swap' };
    case 'Comma':
    case 'KeyA':
      return sh ? { kind: 'skip', side: 'pro' } : { kind: 'speaker', speaker: 'pro' };
    case 'Period':
    case 'KeyL':
      return sh ? { kind: 'skip', side: 'con' } : { kind: 'speaker', speaker: 'con' };
    case 'KeyN':
      return sh ? null : { kind: 'speaker', speaker: 'none' };
    case 'KeyP':
      return sh ? null : { kind: 'pause' };
    case 'KeyM':
      return sh ? { kind: 'reduce', seat: null } : { kind: 'manualVote' };
    case 'KeyG':
      return sh ? null : { kind: 'forceClear' };
    case 'KeyT':
      return sh ? null : { kind: 'setTime' };
    case 'KeyR':
      return sh ? null : { kind: 'redraw' };
    case 'KeyI':
      return sh ? null : { kind: 'topic' };
    case 'KeyJ':
      return sh ? null : { kind: 'judgeCount' };
    case 'KeyB':
      return sh ? null : { kind: 'screen' };
    case 'KeyH':
      return sh ? null : { kind: 'legend' };
    case 'KeyE':
      return sh ? null : { kind: 'event' };
    case 'Slash':
      return sh ? { kind: 'legend' } : null;
    case 'Escape':
      return { kind: 'escape' };
  }
  return null;
}

/** 键帽上印的热键（和 keyToAction 对得上，测试里逐个核对） */
export function hotkeyLabel(a: Action): string {
  switch (a.kind) {
    case 'primary':
      return 'Enter';
    case 'speaker':
      return a.speaker === 'pro' ? ',' : a.speaker === 'con' ? '.' : 'N';
    case 'swap':
      return 'Space';
    case 'pause':
      return 'P';
    case 'proxy':
      return String(a.seat);
    case 'manualVote':
      return 'M';
    case 'reduce':
      return a.seat === null ? '⇧M' : `⇧${a.seat}`;
    case 'skip':
      return a.side === 'pro' ? '⇧ ,' : '⇧ .';
    case 'forceClear':
      return 'G';
    case 'setTime':
      return a.side === 'pro' ? 'T ,' : a.side === 'con' ? 'T .' : 'T';
    case 'redraw':
      return 'R';
    case 'topic':
      return 'I';
    case 'judgeCount':
      return 'J';
    case 'undo':
      return 'Ctrl Z';
    case 'screen':
      return 'B';
    case 'legend':
      return 'H';
    case 'event':
      return 'E';
    case 'escape':
      return 'Esc';
  }
}

/* ------------------------------------------------------------------ 要确认的操作：2 秒内按两下 */

export const CONFIRM_MS = 2000;

export interface Armed {
  id: string;
  until: number;
  /** 告示条上的提示（「再按一次 ⇧, 确认正方跳题」） */
  text?: string;
}

/** 跳题、强制过关要按两下（spec §10.1 的破坏性操作）。改时间、新建房间走对话框。 */
export function needsDoublePress(a: Action): boolean {
  return a.kind === 'skip' || a.kind === 'forceClear';
}

export function armId(a: Action): string {
  return a.kind === 'skip' ? `skip:${a.side}` : a.kind;
}

/** 第一下：上膛；2 秒内同一个操作的第二下：执行。返回这次是否执行，以及新的上膛状态。 */
export function pressTwice(armed: Armed | null, a: Action, now: number): { fire: boolean; armed: Armed | null } {
  const id = armId(a);
  if (armed && armed.id === id && now <= armed.until) return { fire: true, armed: null };
  return { fire: false, armed: { id, until: now + CONFIRM_MS } };
}

/* ------------------------------------------------------------------ 操作 → 引擎事件 */

export type Dialog = 'start' | 'time' | 'topic' | 'judges';

export type Intent =
  | { to: 'engine'; event: Event }
  | { to: 'dialog'; dialog: Dialog; side?: Side }
  | { to: 'screen' }
  | { to: 'legend' }
  | { to: 'escape' }
  | { to: 'hint'; message: string };

/** 换人键这一下该让谁说：正方 ↔ 反方；没人在说时，让上一位发言人（本题内）的对方开始。不知道上一位时返回 null。 */
export function swapTarget(s: State, last: Side | null): Side | null {
  if (s.speaker === 'pro') return 'con';
  if (s.speaker === 'con') return 'pro';
  return last === 'pro' ? 'con' : last === 'con' ? 'pro' : null;
}

/**
 * 一个操作在当前状态下变成什么。voteId 由调用方生成（代投和手动票要一个唯一编号，spec §6.1）。
 * last：本题里上一位发言的是谁（主控台自己记，给换人键用）。
 */
export function intentFor(a: Action, s: State, voteId: string, last: Side | null = null): Intent {
  const engine = (event: Event): Intent => ({ to: 'engine', event });
  switch (a.kind) {
    case 'primary':
      if (s.phase === 'LOBBY') return { to: 'dialog', dialog: 'start' };
      // 限时三选一还在投：Enter 提前截止（服务器报票数定题）；选出来以后再按 Enter 开始本题（方案第 12.1 节）
      if (s.phase === 'DRAW' && s.pick && !s.pick.winner) return engine({ type: 'pickTopic' });
      if (s.phase === 'DRAW') return engine({ type: 'startTopic' });
      if (s.phase === 'CLEARED') return engine({ type: 'next' });
      if (s.phase === 'WON' || s.phase === 'LOST') return { to: 'hint', message: '比赛已经结束：可以导出日志，或者新建房间' };
      return { to: 'hint', message: 'Enter 在抽题后开始本题、过关后进入下一题；闯关中用 , 让正方说、. 让反方说，空格换人' };
    case 'speaker':
      return engine({ type: 'setSpeaker', speaker: a.speaker });
    case 'swap': {
      if (s.phase !== 'PLAY' && s.phase !== 'BONUS') return { to: 'hint', message: '空格换人只在闯关和奖励时间里用' };
      const to = swapTarget(s, last);
      if (!to) return { to: 'hint', message: '现在没人在说：按 , 让正方开始，按 . 让反方开始；之后空格换人' };
      return engine({ type: 'setSpeaker', speaker: to });
    }
    case 'pause':
      return engine({ type: s.paused ? 'resume' : 'pause' });
    case 'proxy':
      return engine({ type: 'proxyVote', seat: a.seat, voteId });
    case 'manualVote':
      return engine({ type: 'manualVote', voteId });
    case 'reduce':
      return engine({ type: 'reduceVote', seat: a.seat });
    case 'skip':
      return engine({ type: 'skip', side: a.side });
    case 'forceClear':
      return engine({ type: 'forceClear' });
    case 'setTime': {
      const side: Side = a.side ?? (s.speaker === 'con' ? 'con' : 'pro');
      return { to: 'dialog', dialog: 'time', side };
    }
    case 'redraw':
      return engine({ type: 'redraw' });
    case 'topic':
      if (s.phase !== 'DRAW') return { to: 'hint', message: '只能在开始本题之前手动输入题目' };
      return { to: 'dialog', dialog: 'topic' };
    case 'judgeCount':
      if (s.phase !== 'LOBBY' && s.phase !== 'DRAW') return { to: 'hint', message: '只能在入场阶段或题与题之间改评委人数' };
      return { to: 'dialog', dialog: 'judges' };
    case 'undo':
      return engine({ type: 'undo' });
    case 'screen':
      return { to: 'screen' };
    case 'legend':
      return { to: 'legend' };
    case 'event':
      if (!eventsOn(s)) return { to: 'hint', message: '这场没有开随机事件（建房时在「随机事件」里打开）' };
      return engine({ type: 'triggerEvent' });
    case 'escape':
      // 随机事件的警报正在响：Esc 取消这张（方案第 12.2 节）
      if (alarming(s)) return engine({ type: 'cancelEvent' });
      return { to: 'escape' };
  }
}

/** 键帽是否「可用」（只决定画成亮还是灰；按下去仍然交给引擎，由引擎说明为什么不行）。 */
export function available(a: Action, s: State, last: Side | null = null): boolean {
  const live = s.phase === 'PLAY' || s.phase === 'BONUS';
  const full = s.phase === 'BONUS' && s.totalCells >= s.params.maxCells;
  switch (a.kind) {
    case 'primary':
      return s.phase === 'LOBBY' || (s.phase === 'DRAW' && (!!s.topic || (!!s.pick && !s.pick.winner))) || s.phase === 'CLEARED';
    case 'speaker': {
      if (!live) return false;
      if (a.speaker === 'none') return s.speaker !== 'none';
      const lk = lockedSide(s); // 随机事件「发言锁定」：只能是被锁的这一方
      if (lk && a.speaker !== lk) return false;
      return s.phase === 'BONUS' || !isDown(s, a.speaker);
    }
    case 'swap': {
      if (!live) return false;
      const to = swapTarget(s, last);
      const lk = lockedSide(s);
      if (lk && to !== lk) return false;
      return !!to && (s.phase === 'BONUS' || !isDown(s, to));
    }
    case 'pause':
      return s.phase !== 'LOBBY' && s.phase !== 'WON' && s.phase !== 'LOST';
    case 'proxy': {
      const j = s.judges.find((x) => x.seat === a.seat);
      return live && !full && !!j && (j.votes > 0 || platinumOn(s));
    }
    case 'manualVote':
      return live && !full;
    case 'reduce': {
      if (!live) return false;
      const cast = a.seat === null ? s.manualCast : (s.judges.find((x) => x.seat === a.seat)?.cast ?? 0);
      if (cast <= 0) return false;
      return s.phase === 'PLAY' || fuseRemaining(s) >= s.params.cellSeconds * 1000 - 1e-6;
    }
    case 'skip':
      return s.phase === 'PLAY' && !inGrace(s) && s[a.side].skipsLeft > 0;
    case 'forceClear':
      return live;
    case 'setTime':
      return s.phase !== 'WON' && s.phase !== 'LOST';
    case 'redraw':
      return s.phase === 'DRAW' && s.pool.length > 0;
    case 'topic':
      return s.phase === 'DRAW';
    case 'judgeCount':
      return s.phase === 'LOBBY' || s.phase === 'DRAW';
    case 'event': {
      if (!live || !eventsOn(s)) return false;
      const c = lastEvent(s);
      if (c?.frozen || curEvent(s)) return false;
      return eligibleCards(s, true).length > 0;
    }
    case 'undo': {
      // 和引擎的撤销条件对齐：撤销代投 / 手动票 = 减票，撤销减票 = 再投一票；随机事件警报响着时 = 取消
      if (alarming(s)) return true;
      const u = s.undo;
      if (!u) return false;
      switch (u.kind) {
        case 'skip':
        case 'forceClear':
          return s.phase === 'DRAW' || s.phase === 'CLEARED' || s.phase === 'WON';
        case 'redraw':
        case 'setTopic':
          return s.phase === 'DRAW';
        case 'proxyVote':
          return available({ kind: 'reduce', seat: u.seat }, s);
        case 'manualVote':
          return available({ kind: 'reduce', seat: null }, s);
        case 'reduceVote':
          return available(u.seat === null ? { kind: 'manualVote' } : { kind: 'proxy', seat: u.seat }, s);
        case 'setRemaining':
          return s.phase !== 'WON' && s.phase !== 'LOST';
        case 'event': {
          const c = lastEvent(s);
          return !!c && c.applied && s.ev?.seq === u.seq && c.end !== 'undone' && c.end !== 'over';
        }
      }
      return true;
    }
    default:
      return true;
  }
}

/* ------------------------------------------------------------------ 时间输入 */

/** "mm:ss"、"m:ss"、"ss"（纯秒数）→ 毫秒。最多 99:59。不合法返回 null。 */
export function parseClock(text: string): number | null {
  const t = text.trim().replace('：', ':');
  let m: RegExpExecArray | null;
  if ((m = /^(\d{1,2}):(\d{1,2})$/.exec(t))) {
    const min = Number(m[1]);
    const sec = Number(m[2]);
    if (sec >= 60) return null;
    return (min * 60 + sec) * 1000;
  }
  if ((m = /^(\d{1,4})$/.exec(t))) {
    const sec = Number(m[1]);
    if (sec > 99 * 60 + 59) return null;
    return sec * 1000;
  }
  return null;
}

/** 秒 → "mm:ss"（参数表单里显示初始时间用） */
export function secondsText(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
