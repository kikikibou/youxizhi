/**
 * 「双人成行」规则引擎的类型。规则以 docs/shuangrenchengxing-spec.md（v0.2）为准，注释里的 §x 指那份文档的章节。
 *
 * 单位约定：参数（Params）和文档一样用「秒」；状态里所有时间量一律用毫秒（§5.1：内部毫秒、连续累计）。
 * 时刻（now / at）是同一条时间轴上的毫秒数，由调用方给（服务器时钟或单机模式的浏览器时钟），引擎自己不读时钟。
 */

export type Side = 'pro' | 'con';
export type Speaker = Side | 'none';

/** §4.1 房间状态 */
export type Phase = 'LOBBY' | 'DRAW' | 'PLAY' | 'BONUS' | 'CLEARED' | 'WON' | 'LOST';

/** §3 参数表。都是房间参数。 */
export interface Params {
  /** 每方初始时间（秒） */
  initialTime: number;
  /** 需要过关的题数 */
  targetLevels: number;
  /** 评委人数，3–9 */
  judgeCount: number;
  /** 每位评委手里最多持有的票数 */
  maxVotes: number;
  /** 一格引信烧多少秒 */
  cellSeconds: number;
  /** 奖励时间里每隔多少秒回 1 票 */
  rechargeSeconds: number;
  /** 单题引信总格数上限（含起步格数） */
  maxCells: number;
  /** 奖励时间里每发言 1 秒，对方加多少秒 */
  healRate: number;
  /** 每方跳题次数 */
  skipsPerSide: number;
  /** 双方都归零后的读秒（秒）；0 = 关闭 */
  graceSeconds: number;
  /** 剩余时间低于此值时大屏告急（秒） */
  lowTimeSeconds: number;
  /** 大屏评委面板 */
  judgePanel: 'named' | 'anonymous' | 'hidden';
  /** §6.5 观众模式：judges_plus_audience = 评委 + 观众投票（站主 2026-11-29 定的做法，见方案第 11 节）。只在联网房间里能开 */
  judgingMode: 'judges_only' | 'judges_plus_audience';
  /** 观众票一共几张（每道题） */
  audienceVotes: number;
  /** 第 k 张观众票要「准备好的观众里有多少比例投了」，0–1，长度 = audienceVotes，不递减 */
  audienceRatios: number[];
  /** 准备投票的人少于这个数，这道题不开观众票 */
  audienceMinReady: number;
  /** 观众票算在哪里：both = 和评委票一样；fuse = 只续引信（奖励时间）；cross = 只帮过线（闯关阶段，含读秒） */
  audienceScope: AudienceScope;
}

export type AudienceScope = 'both' | 'fuse' | 'cross';

/** 这道题的观众票（开始本题时定下来；没开观众模式时 State.aud 是 null） */
export interface AudienceTopic {
  /** 这是第几道开始的题（State.topicSeq）。服务器上观众的「准备」和「投了」按它记 */
  seq: number;
  /** 本题开没开观众票（准备的人够 audienceMinReady） */
  on: boolean;
  /** 开始本题时准备好的人数（比例的分母） */
  ready: number;
  /** 已经给出的观众票张数（含因为引信满了没计入的） */
  awarded: number;
  /** 计入了票数或引信的张数 */
  counted: number;
  /** 最近一次报上来的已投人数 */
  voters: number;
  /** 本题的过线票数（开始本题时定） */
  threshold: number;
}

/** 一道题。§15-3：每道题带 speechForm，v1 只用 alternate。 */
export interface Topic {
  id: string;
  text: string;
  speechForm: 'alternate' | 'duel';
  /** 主控手动输入的题 */
  manual?: boolean;
}

export interface SideState {
  /** 剩余时间（毫秒）。倒地 = 0（§4.2 推导状态） */
  remaining: number;
  skipsLeft: number;
}

export interface JudgeState {
  /** 座位号，1 起 */
  seat: number;
  /** 手里的票，0–maxVotes */
  votes: number;
  /** 回票进度（毫秒），只在奖励时间里有人发言时累积（§6.4） */
  recharge: number;
  /** 在线状态只给主控台看，不影响任何规则（§10.2） */
  online: boolean;
  /** 本题这位评委投出、还没被减掉的票数（减票用：§10.1「撤掉指定评委最近的一票」） */
  cast: number;
}

/** 可撤销的操作（§10.1）：只保留最近 1 步。 */
export type UndoEntry =
  | { kind: 'skip' | 'forceClear'; snapshot: TopicSnapshot }
  | { kind: 'proxyVote'; seat: number }
  | { kind: 'manualVote' }
  /** cast：减票之后那位评委累计投出的票数。撤销时多了，说明退回的票又投出去了 → 拒绝（方案第 6 节第 6 条） */
  | { kind: 'reduceVote'; seat: number | null; cast?: number }
  | { kind: 'setRemaining'; side: Side; delta: number }
  | { kind: 'redraw' | 'setTopic'; previous: Topic | null };

/** 跳题和强制过关撤销时要恢复的字段。时间（双方 remaining）不在里面：撤销不倒流时间。 */
export interface TopicSnapshot {
  phase: Phase;
  topic: Topic | null;
  voteCount: number;
  totalCells: number;
  burned: number;
  manualCast: number;
  clearedCount: number;
  lastClear: ClearInfo | null;
  judges: JudgeState[];
  skipsLeft: { pro: number; con: number };
  aud?: AudienceTopic | null;
}

export interface ClearInfo {
  /** 完美过关：满格且自然烧完（§6.4） */
  perfect: boolean;
  /** 主控强制过关（§10.1） */
  forced: boolean;
}

export interface State {
  params: Params;
  phase: Phase;
  /** 状态已经推进到的时刻 */
  now: number;
  paused: boolean;
  speaker: Speaker;
  /** 发言方的变化记录（只留最近几条），用来查「3 秒前的发言方」（§12） */
  speakerLog: { at: number; speaker: Speaker }[];
  pro: SideState;
  con: SideState;
  judges: JudgeState[];

  topic: Topic | null;
  /** 题库里还没用过的题（§8：用过的本场不再出现） */
  pool: Topic[];
  /** 用过的题号 */
  used: string[];
  /** 抽题用的随机数状态（mulberry32），让引擎保持纯函数 */
  rng: number;
  /** 下一道手动输入题的编号 */
  manualSeq: number;

  /** 闯关阶段的票数（§4.2） */
  voteCount: number;
  /** 引信累计格数 */
  totalCells: number;
  /** 引信已烧时间（毫秒） */
  burned: number;
  /** 本题还没被减掉的手动票（不属于任何评委） */
  manualCast: number;
  /** 读秒：已经走了多少毫秒；不在读秒时是 null（读秒本身由 remaining 推导，见 inGrace） */
  graceElapsed: number | null;
  /** 最后一格告警是否亮着（用来在跨过阈值时发出事件） */
  lastCellOn: boolean;

  clearedCount: number;
  /** 最近一次过关的信息（CLEARED 过场里用） */
  lastClear: ClearInfo | null;

  /** 开始过几道题（每次开始本题 +1）。观众的准备和投票按它对上是哪一道 */
  topicSeq: number;
  /** 这道题的观众票；没开观众模式、或者还没开始本题时是 null */
  aud: AudienceTopic | null;

  /** 见过的 voteId（§6.1：同一个 voteId 只计一次） */
  seenVotes: Record<string, true>;
  undo: UndoEntry | null;
}

/* ------------------------------------------------------------------ 事件（意图） */

export type Event =
  | { type: 'tick' }
  | { type: 'startMatch' }
  /** audienceReady：准备投票的观众人数（联网房间由服务器填，主控台发来的值不算） */
  | { type: 'startTopic'; audienceReady?: number }
  | { type: 'next' }
  | { type: 'setSpeaker'; speaker: Speaker }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'vote'; seat: number; voteId: string }
  | { type: 'proxyVote'; seat: number; voteId: string }
  | { type: 'manualVote'; voteId: string }
  /** 观众票：准备好的人里投了的到了第 k 张的比例（服务器数人头，引擎再核一遍） */
  | { type: 'audienceVote'; k: number; voters: number; ready: number }
  | { type: 'reduceVote'; seat: number | null }
  | { type: 'setRemaining'; side: Side; ms: number }
  | { type: 'forceClear' }
  | { type: 'skip'; side: Side }
  | { type: 'redraw' }
  | { type: 'setTopic'; text: string }
  | { type: 'setJudgeCount'; judgeCount: number }
  | { type: 'setParams'; params: Partial<Params> }
  | { type: 'setPool'; topics: string[] }
  | { type: 'setOnline'; seat: number; online: boolean }
  | { type: 'undo' };

/* ------------------------------------------------------------------ 引擎发出的事件（写日志、驱动动效） */

export interface Emitted {
  type: string;
  at: number;
  /** 主控手动兜底产生的事件（§10.1）。改时间引起的倒地 / 复活带这个标记，大屏只更新显示、不播动效 */
  manual?: boolean;
  [key: string]: unknown;
}

export type Rejection = { ok: false; reason: string; message: string };

export interface Applied {
  ok: boolean;
  state: State;
  emitted: Emitted[];
  reason?: string;
  message?: string;
  warnings?: string[];
}
