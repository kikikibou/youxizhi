/**
 * 大屏的数据：最近一份 Feed、最近两分钟的事件（环形缓冲），以及每帧的「现在」。
 *
 * 每帧：view = advance(基准状态, 现在).state —— 钟、引信、回票、读秒这些连续量都由它算。
 * 本机推进时如果先算出了到点事件（倒地、回票、烧完……），主控台的广播还没到，就先把这些「预知」的事件
 * 并进时刻表，动效准时开始；广播到了，基准状态跟上，预知的就自然换成收到的那份（时刻完全一样）。
 */

import { advance, createRoom, type Emitted, type State } from '../engine/index.ts';
import type { Roster, Stances } from '../room/doc.ts';
import type { AudienceLive } from '../shared/protocol.ts';
import type { Feed } from '../transport/host.ts';
import { Idx } from './idx.ts';

const KEEP = 125_000;

export type Link = 'none' | 'connecting' | 'open' | 'reconnecting' | 'closed';

/** advance 只需要会随时间变的部分；题库、见过的票号这些大字段每帧拷贝没必要 */
function slim(s: State): State {
  return { ...s, pool: [], used: [], seenVotes: {}, speakerLog: s.speakerLog.slice(-4) };
}

export class Model {
  base: State;
  roster: Roster;
  stances: Stances = {};
  roomId = '';
  offset = 0;
  /** 还没收到任何数据 */
  waiting = true;
  link: Link = 'none';
  linkMsg = '';
  /** 观众投票实况（开了观众投票的联网房间才有） */
  aud: AudienceLive | null = null;
  /** 名单变了（照片、名字）就加一，render 据此重写 */
  rosterVer = 0;
  private ring: Emitted[] = [];
  private ringVer = 0;
  private idxVer = -1;
  private predKey = '';
  idx: Idx;
  /** idx 用的那份事件表（收到的 + 本机预知的到点事件）。音效看它（sound.ts） */
  timeline: readonly Emitted[] = [];

  constructor() {
    const r = createRoom({ now: Date.now() });
    if (!r.ok) throw new Error(r.message);
    this.base = r.state;
    this.roster = { pro: { name: '正方' }, con: { name: '反方' }, judges: [] };
    this.idx = new Idx([], this.base.params.maxCells, this.base.params.judgeCount);
  }

  onFeed(f: Feed) {
    this.waiting = false;
    this.roomId = f.roomId;
    this.offset = f.offset || 0;
    this.base = slim(f.state);
    if (f.roster !== this.roster) {
      this.roster = f.roster;
      this.rosterVer++;
    }
    this.stances = f.stances ?? {};
    this.aud = f.aud ?? null;
    if (f.full) this.ring = f.events.slice();
    else if (f.events.length) this.ring.push(...f.events);
    const cut = this.base.now - KEEP;
    let k = 0;
    while (k < this.ring.length && this.ring[k].at < cut) k++;
    if (k) this.ring.splice(0, k);
    this.ringVer++;
  }

  setLink(link: Link, msg = '') {
    this.link = link;
    this.linkMsg = msg;
  }

  /** 这一帧的状态和时刻表 */
  frame(now: number): State {
    const adv = advance(this.base, now);
    const p = this.base.params;
    let pred: Emitted[] | null = null;
    if (adv.emitted.length) {
      const t0 = this.base.now;
      // revive 的时刻引擎记在这一段推进的末尾（本机每帧推进，它就每帧都是「现在」），复活改由画面自己观察 remaining 的变化
      for (const e of adv.emitted) if (e.at > t0 && e.type !== 'revive') (pred ??= []).push(e);
    }
    if (pred) {
      let key = String(this.ringVer);
      for (const e of pred) key += '|' + e.type + e.at;
      if (key !== this.predKey) {
        this.predKey = key;
        this.timeline = this.ring.concat(pred);
        this.idx = new Idx(this.timeline, p.maxCells, p.judgeCount);
        this.idxVer = -1;
      }
    } else if (this.idxVer !== this.ringVer) {
      this.idxVer = this.ringVer;
      this.predKey = '';
      this.timeline = this.ring;
      this.idx = new Idx(this.ring, p.maxCells, p.judgeCount);
    }
    return adv.state;
  }
}
