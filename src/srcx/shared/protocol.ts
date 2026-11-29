/**
 * 联网模式：各端和房间服务器之间的消息（spec §11：服务器说了算，各端只发意图）。
 *
 * 建房：POST {API}/api/rooms，body = CreateRoomRequest，回 CreateRoomResponse。
 * 连接：WebSocket {API}/api/rooms/{roomId}/ws?role=…
 *   - 主控台：role=control&key={controlKey}&device={本机编号}
 *   - 大屏：  role=screen&key={screenKey}
 *   - 评委：  role=judge&seat={座位号}&token={座位 token}&device={本机编号}
 *   - 观众：  role=audience&a={观众口令}&device={本机编号}（只在开了观众投票的房间；方案第 11 节）
 * 连上后服务器先发 hello，再发一份完整的状态；之后有变化就推。任何时候发 sync 都会收到完整状态（重连即全量）。
 */

import type { AudienceScope, Params, Phase, State } from '../engine/index.ts';
import type { LogEntry, Roster, Stances } from '../room/doc.ts';
import type { HostEvent } from '../transport/host.ts';
import type { Emitted } from '../engine/index.ts';

export type Role = 'control' | 'screen' | 'judge' | 'audience';

/**
 * 观众投票的实况（服务器数人头），发给主控台和大屏。
 * win：ready = 题与题之间（入场、抽题、过关），观众按「准备投票」报名下一题；topic = 本题进行中，准备了的人可以投；closed = 比赛结束。
 */
export interface AudienceLive {
  /** 观众链接里的口令（a=…），大屏拿它出二维码 */
  key: string;
  win: 'ready' | 'topic' | 'closed';
  /** 这一轮对应第几道开始的题（State.topicSeq 的编号） */
  seq: number;
  /** ready：已经准备的人数；topic：开始本题时准备好的人数（比例的分母） */
  ready: number;
  /** topic：已经投了的人数 */
  voters: number;
  /** topic：已经给出的观众票张数 / 计入了的张数 */
  awarded: number;
  counted: number;
  /** topic：本题开没开观众票（人数够不够）；ready 窗口里还不知道，是 null */
  on: boolean | null;
  /** 第 k 张观众票要几个人投（topic 按分母算；ready 窗口按现在准备的人数估） */
  needs: number[];
  /** 连着的观众手机 */
  online: number;
}

/** 观众手机看到的东西：只有实况和几项公开的状态，不给完整状态、不给题库 */
export interface AudienceView {
  live: Omit<AudienceLive, 'key'>;
  phase: Phase;
  paused: boolean;
  /** 当前的辩题（大屏上也看得到的那道） */
  topic: string | null;
  /** 第几关 / 一共几关 */
  level: number;
  targetLevels: number;
  /** 观众票规则 */
  votes: number;
  ratios: number[];
  minReady: number;
  scope: AudienceScope;
  /** 奖励时间里引信已经满了（投不进去） */
  full: boolean;
  /** 比赛名 */
  title: string;
}

/** 这台观众手机自己：对 seq 这一道题准备了没有、投了没有 */
export interface AudienceMe {
  seq: number;
  ready: boolean;
  voted: boolean;
}

export interface CreateRoomRequest {
  params?: Partial<Params>;
  /** 题库文本：一行一道题，可写成「辩题｜正方立场｜反方立场」 */
  topicsText?: string;
}

export interface SeatLink {
  seat: number;
  token: string;
}

export type CreateRoomResponse =
  | {
      ok: true;
      roomId: string;
      /** 主控口令：任何设备凭它打开主控台、接管操作权（spec §10.1）。主席应另存一份 */
      controlKey: string;
      /** 大屏只读口令 */
      screenKey: string;
      /** 每个座位一个专属链接（spec §10.2） */
      seats: SeatLink[];
      warnings: string[];
      /** 房间实际所在的机房 */
      colo: string;
    }
  | { ok: false; message: string };

export interface SeatStatus {
  seat: number;
  /** 已经有手机绑定了这个座位 */
  bound: boolean;
  online: boolean;
  /** 这个座位的专属 token（只发给主控台，用来拼座位链接和二维码；评委人数改多了也能拿到新座位的） */
  token?: string;
}

/** 评委手机看到的东西：去掉了题库、voteId 这些不该给它的字段的状态，加上自己是几号座位。 */
export interface JudgeView {
  seat: number;
  name: string;
  /** 已经去掉题库（还没抽的题）和其他评委不需要的字段 */
  state: State;
  /** 当前题的立场字 */
  stance: [string, string] | null;
}

/* ------------------------------------------------------------------ 客户端 → 服务器 */

export type ClientMsg =
  | { t: 'ping'; c: number }
  | { t: 'sync' }
  /** 主控台：一个意图（引擎事件，或贴题库文本） */
  | { t: 'intent'; id: number; event: HostEvent }
  /** 主控台：改名单 */
  | { t: 'roster'; id: number; roster: Roster }
  /** 主控台：只读的那台用口令接管操作权 */
  | { t: 'takeover'; id: number }
  /** 主控台：重置座位，让另一台手机重新绑定（spec §10.2） */
  | { t: 'resetSeat'; id: number; seat: number }
  /** 评委：投一票。voteId 由手机生成，重发不重复计（spec §6.1） */
  | { t: 'vote'; id: number; voteId: string }
  /** 观众：准备投票（报名下一道题） */
  | { t: 'ready'; id: number }
  /** 观众：投一票（每人每题 1 次） */
  | { t: 'avote'; id: number };

/* ------------------------------------------------------------------ 服务器 → 客户端 */

/** s = 服务器当前时间（毫秒），各端用它和 ping/pong 估算时钟差 */
export type ServerMsg =
  | { t: 'pong'; c: number; s: number }
  | {
      t: 'hello';
      s: number;
      role: Role;
      roomId: string;
      colo: string;
      /** 主控台：本机是否拿着操作权 */
      canControl?: boolean;
      /** 主控台：大屏口令（凭主控口令从别的电脑接管时也能打开大屏、复制大屏链接） */
      screenKey?: string;
      /** 评委：自己的座位号 */
      seat?: number;
      /** 服务器重启后恢复，处于暂停（spec §11） */
      restored?: boolean;
    }
  /**
   * 主控台和大屏：状态。full = 完整一份（连上时、sync 后），否则是增量。
   * roster / stances 只在完整一份或者有变化时才带。大屏拿到的 state 已经去掉了题库。
   */
  | { t: 'feed'; s: number; full: boolean; state: State; events: Emitted[]; roster?: Roster; stances?: Stances }
  /** 主控台：日志。full = 完整一份，否则是新追加的 */
  | { t: 'log'; full: boolean; entries: LogEntry[] }
  /** 主控台：座位绑定和在线情况 */
  | { t: 'seats'; seats: SeatStatus[] }
  /** 主控台：操作权变化（被别的设备接管了，或者自己接管成功） */
  | { t: 'control'; canControl: boolean }
  /** 评委：自己的视图 */
  | { t: 'judge'; s: number; view: JudgeView; events: Emitted[] }
  /** 主控台和大屏：观众投票实况（开了观众投票的房间才有；每秒最多 4 次） */
  | { t: 'aud'; live: AudienceLive }
  /** 观众：看到的东西。me 只在连上、同步、自己按了以后带 */
  | { t: 'audience'; s: number; view: AudienceView; me?: AudienceMe }
  /** 对 intent / roster / takeover / resetSeat / vote 的回话 */
  | { t: 'result'; id: number; ok: boolean; reason?: string; message?: string; warnings?: string[] }
  /** 服务器要断开这条连接（房间不存在、口令不对、座位被别的手机占了……） */
  | { t: 'bye'; code: 'no-room' | 'bad-key' | 'seat-taken' | 'seat-reset' | 'bad-request' | 'no-audience' | 'busy'; message: string };

/** 给不需要题库的端（大屏、评委）的状态：去掉还没抽的题、voteId 记录、随机数种子和撤销信息。 */
export function publicState(s: State): State {
  return { ...s, pool: [], used: [], seenVotes: {}, rng: 0, undo: null };
}
