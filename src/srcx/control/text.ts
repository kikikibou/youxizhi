/** 主控台上的中文：状态名、事件日志的说明、撤销说明。纯函数。 */

import { CARD_INFO, clockText, type EventCard, type Phase, type Side, type Speaker, type State, type UndoEntry } from '../engine/index.ts';
import type { LogEntry } from '../room/doc.ts';

export const PHASE_NAME: Record<Phase, string> = {
  LOBBY: '入场',
  DRAW: '抽题',
  PLAY: '闯关',
  BONUS: '奖励',
  CLEARED: '过关',
  WON: '成功',
  LOST: '失败',
};

export const sideName = (s: Side) => (s === 'pro' ? '正方' : '反方');
export const speakerName = (s: Speaker) => (s === 'pro' ? '正方' : s === 'con' ? '反方' : '无人');

/** Enter 在这个状态下做什么（键帽上的字） */
export function primaryLabel(s: State): string {
  switch (s.phase) {
    case 'LOBBY':
      return '开始比赛';
    case 'DRAW':
      return s.pick && !s.pick.winner ? '截止选题' : '开始本题';
    case 'CLEARED':
      return s.clearedCount >= s.params.targetLevels ? '确认通关' : '下一题';
    default:
      return '下一步';
  }
}

const seatName = (seat: unknown) => (typeof seat === 'number' ? `${seat} 号评委` : '手动票');

const UNDO_KIND: Record<string, string> = {
  skip: '跳题',
  forceClear: '强制过关',
  proxyVote: '代投',
  manualVote: '手动票',
  reduceVote: '减票',
  setRemaining: '改时间',
  redraw: '重抽',
  setTopic: '手动输题',
  event: '随机事件',
};

/** 随机事件卡的名字（方案第 12.2 节） */
const cardName = (c: unknown) => (typeof c === 'string' && c in CARD_INFO ? CARD_INFO[c as EventCard].name : '事件');

/** 「撤销会撤掉什么」的说明 */
export function undoText(u: UndoEntry | null): string | null {
  if (!u) return null;
  switch (u.kind) {
    case 'skip':
      return '跳题（回到原题）';
    case 'forceClear':
      return '强制过关（回到原题）';
    case 'proxyVote':
      return `代投 ${u.seat} 号`;
    case 'manualVote':
      return '手动票';
    case 'reduceVote':
      return u.seat === null ? '减掉的手动票' : `给 ${u.seat} 号的减票`;
    case 'setRemaining': {
      const sec = Math.round(u.delta / 1000);
      return `改${sideName(u.side)}时间（${sec >= 0 ? '+' : '−'}${Math.abs(sec)} 秒）`;
    }
    case 'redraw':
      return '重抽（换回上一题）';
    case 'setTopic':
      return '手动输题（换回上一题）';
    case 'event':
      return '随机事件（恢复它改过的）';
  }
}

/**
 * 日志里一条记录的中文说明。intent（主控的原始意图）不显示：它的结果已经由引擎事件说清楚了。
 * topicText：题号 → 题目文字（主控台一路记下来的，没见过的题只显示题号）。
 */
export function describe(e: LogEntry, topicText: (id: string) => string | undefined): string | null {
  const p = e.payload;
  const manual = p.manual === true;
  const side = (p.side === 'pro' || p.side === 'con' ? sideName(p.side) : '');
  switch (e.type) {
    case 'intent':
      return null;
    case 'roomCreated':
      return '建房';
    case 'roster':
      return '名单已更新';
    case 'vote': {
      if (typeof p.audience === 'number') {
        const who = `观众第 ${p.audience} 张（${p.voters} / ${p.ready} 人投了）`;
        return typeof p.totalCells === 'number' ? `${who} · 引信 ${p.totalCells} 格` : `${who} · 票 ${p.voteCount}`;
      }
      const who = typeof p.seat === 'number' ? `${p.seat} 号${manual ? '（代投）' : ''}` : '手动票';
      return typeof p.totalCells === 'number' ? `${who} 投票 · 引信 ${p.totalCells} 格` : `${who} 投票 · 票 ${p.voteCount}`;
    }
    case 'crossed':
      return `过线 · 奖励时间，引信 ${p.totalCells} 格`;
    case 'audience':
      return p.on ? `观众准备 ${p.ready} 人：本题开观众票，过线 ${p.threshold} 票` : `观众准备 ${p.ready} 人，不到 ${p.min} 人：本题不开观众票`;
    case 'audienceFull':
      return `观众第 ${p.k} 张：引信已满，没有计入`;
    case 'down':
      return `${side}倒地${manual ? '（改时间）' : ''}`;
    case 'revive':
      return `${side}复活${manual ? '（改时间）' : ''}`;
    case 'grace':
      return `双方归零 · 读秒 ${p.seconds} 秒`;
    case 'graceCancel':
      return '读秒取消';
    case 'lost':
      return '挑战失败';
    case 'lastCell':
      return '引信只剩最后一格';
    case 'lastCellClear':
      return '最后一格解除';
    case 'recharge':
      return `${p.seat} 号回 1 票（现有 ${p.votes}）`;
    case 'cleared':
      return `过关${p.perfect ? '（完美）' : ''}${p.forced ? '（强制）' : ''} · 已过 ${p.clearedCount} 关`;
    case 'won':
      return `挑战成功 · ${p.clearedCount} 关`;
    case 'skip':
      return `${side}跳题`;
    case 'draw': {
      const id = String(p.topicId ?? '');
      const t = topicText(id);
      // 观众选题（方案第 12.1 节）：三选一定下来的、「下一题用它」的、观众题
      const how = manual ? '手动输题' : p.pick ? '三选一' : p.forced ? '下一题用它' : '抽题';
      return `${how}：${t ? clip(t, 22) : id}${p.audience ? '（观众题）' : ''}`;
    }
    case 'pickStart':
      return `三选一第 ${p.round} 轮：${Array.isArray(p.ids) ? p.ids.length : 3} 道备选，${p.seconds} 秒`;
    case 'pickClosed':
      return '三选一截止';
    case 'pickResult': {
      const tally = (p.tally ?? {}) as Record<string, number>;
      const id = String(p.topicId ?? '');
      const t = topicText(id);
      const how = p.how === 'tie' ? '平票，抽签' : p.how === 'random' ? '没人投，随机' : `${tally[id] ?? 0} 票最多`;
      return `三选一结果（${how}）：${t ? clip(t, 18) : id} · ${Object.values(tally).join(' / ') || '0'} 票`;
    }
    case 'topicAdded': {
      const t = topicText(String(p.topicId ?? ''));
      return `观众投稿进题库${p.next ? '，下一题用它' : ''}：${t ? clip(t, 20) : String(p.topicId)}`;
    }
    case 'subReject':
      return `投稿没通过：${clip(String(p.text ?? ''), 20)}`;
    case 'poolEmpty':
      return '题库已抽空';
    case 'topicStart':
      return '开始本题';
    case 'matchStart':
      return '比赛开始';
    case 'speaker':
      return `发言：${speakerName(p.speaker as Speaker)}`;
    case 'pause':
      return '暂停';
    case 'resume':
      return '继续';
    case 'reduce':
      return `减票：${seatName(p.seat)}`;
    case 'setRemaining':
      return `改时间：${side} → ${clockText(Number(p.ms))}`;
    case 'undo':
      return p.kind === 'event' ? `撤销随机事件「${cardName(p.card)}」` : `撤销：${UNDO_KIND[String(p.kind)] ?? String(p.kind)}`;
    // 随机事件（方案第 12.2 节）
    case 'evAlarm':
      return p.host ? '随机事件警报（主持人按 E）' : '随机事件警报';
    case 'evReveal': {
      const more =
        p.card === 'lock' || p.card === 'aid'
          ? `：${side}`
          : p.card === 'raise' || p.card === 'lower'
            ? `：过线 ${p.from} → ${p.thr} 票`
            : p.card === 'platinum'
              ? `：窗口里 ${p.need} 票过线`
              : p.card === 'refill'
                ? `：回了 ${p.votes} 票`
                : '';
      return `事件揭晓「${cardName(p.card)}」${more}`;
    }
    case 'evLive':
      return null;
    case 'evCancel':
      return p.why === 'crossed' ? '随机事件作废（警报时过线了）' : p.why === 'none' ? '随机事件作废（揭晓时没有满足条件的卡）' : '取消随机事件';
    case 'evFast':
      return `短兵相接：${side}这一次发言过了正常计时，钟走双倍`;
    case 'evEnd': {
      const why: Record<string, string> = {
        expired: '时间到，解除',
        unlocked: '拿够票，解锁',
        down: '被锁的一方倒地，解锁',
        success: `挑战成功${typeof p.thr === 'number' ? `，过线 ${p.thr} 票` : ''}`,
        fail: `挑战失败${typeof p.thr === 'number' ? `，过线 ${p.thr} 票` : ''}`,
        crossed: '过线，解除',
      };
      return `「${cardName(p.card)}」${why[String(p.why)] ?? '解除'}`;
    }
    case 'judgeCount':
      return `评委改为 ${p.judgeCount} 位，过线 ${p.threshold} 票`;
    case 'params':
      return '参数已更新';
    case 'pool':
      return `题库已更新：${p.count} 题`;
    default:
      return e.type;
  }
}

/** 事件的「灯色」：日志列表里每条前面一颗小灯，颜色按 DESIGN.md 的意思 */
export function eventTone(type: string, manual: boolean): 'blue' | 'amber' | 'green' | 'red' | 'orange' | 'white' | 'off' {
  if (manual && (type === 'down' || type === 'revive')) return 'white';
  switch (type) {
    case 'vote':
    case 'reduce':
      return 'blue';
    case 'crossed':
    case 'grace':
    case 'audienceFull':
      return 'amber';
    case 'recharge':
    case 'revive':
      return 'green';
    case 'down':
    case 'lastCell':
    case 'lost':
    case 'evAlarm':
      return 'red';
    case 'evReveal':
    case 'evEnd':
    case 'evFast':
      return 'amber';
    case 'evCancel':
      return 'white';
    case 'cleared':
    case 'won':
      return 'orange';
    case 'speaker':
    case 'pause':
    case 'resume':
    case 'topicStart':
    case 'matchStart':
    case 'draw':
    case 'pickStart':
    case 'pickClosed':
    case 'pickResult':
    case 'topicAdded':
    case 'skip':
    case 'undo':
    case 'setRemaining':
    case 'audience':
      return 'white';
    default:
      return 'off';
  }
}

export function clip(s: string, n: number): string {
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

/** 墙上时间 hh:mm:ss */
export function wallTime(ms: number): string {
  const d = new Date(ms);
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map((x) => String(x).padStart(2, '0')).join(':');
}

/** 秒数带一位小数（引信、读秒、回票进度用） */
export function secs1(ms: number): string {
  return (Math.max(0, ms) / 1000).toFixed(1);
}
