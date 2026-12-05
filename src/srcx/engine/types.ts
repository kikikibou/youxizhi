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
  /** 观众选题（站主 2026-12-03，方案第 12.1 节）：题库点赞，抽题按赞加权。只在联网房间里能开 */
  topicLikes: boolean;
  /** 每位观众同时最多点几道题（1–10） */
  likesPerPerson: number;
  /** 热门加成上限 k：权重 = 1 + (k − 1) × 这道的赞 ÷ 最多的赞 */
  likeBoost: number;
  /** 限时三选一（试验）：每次抽题先抽几道备选，观众限时投票 */
  topicPick: boolean;
  /** 三选一的倒计时（秒，5–60；跳题以后减半） */
  pickSeconds: number;
  /** 观众投稿：观众写题目，主持人审过才进题库 */
  topicSubmit: boolean;
  /** 每位观众每场最多投几条稿 */
  submitsPerPerson: number;
  /** 随机事件（站主 2026-12-03，方案第 12.2 节）。旧房间的参数里可能没有，按「没开」处理 */
  events: EventParams;
}

/* ------------------------------------------------------------------ 随机事件（方案第 12.2 节） */

/**
 * 事件卡。危机：swap 立场互换、lock 发言锁定、raise 门槛上调、melee 短兵相接、platinum 白金时刻；
 * 机遇：refill 评委回满、double 双倍票、aid 急救包、lower 门槛下调、freeze 引信冻结（奖励时间，只在主持人按 E 时）；挑战：challenge 限时挑战。
 */
export type EventCard = 'swap' | 'lock' | 'raise' | 'melee' | 'platinum' | 'refill' | 'double' | 'aid' | 'lower' | 'challenge' | 'freeze';

/** 随机事件的参数（秒数、票数都是默认值，建房时可改） */
export interface EventParams {
  /** 总开关 */
  on: boolean;
  /** 每道题来不来的概率（0–1） */
  chance: number;
  /** 自动事件在本题累计发言 after–before 秒之间的随机时刻来 */
  after: number;
  before: number;
  /** 启用的卡 */
  cards: EventCard[];
  /** 发言锁定：事件之后再拿几票解锁；被锁的一方至少还剩几秒才抽得到 */
  lockVotes: number;
  lockMinSeconds: number;
  /** 短兵相接：每次发言前几秒正常计时 */
  meleeSeconds: number;
  /** 白金时刻：窗口几秒；同一位评委两票至少隔几秒 */
  platWindow: number;
  platGap: number;
  /** 双倍票：持续几秒发言 */
  doubleSeconds: number;
  /** 限时挑战：几秒发言里拿几票；成功过线 −delta，失败 +delta */
  challengeSeconds: number;
  challengeVotes: number;
  challengeDelta: number;
  /** 急救包：加几秒；少的一方低于几秒才抽得到 */
  aidSeconds: number;
  aidBelow: number;
  /** 门槛下调：过线减几票 */
  lowerDelta: number;
  /** 引信冻结：持续几秒发言 */
  freezeSeconds: number;
}

/** 一张事件结束的原因 */
export type EventEnd = 'expired' | 'unlocked' | 'down' | 'success' | 'fail' | 'crossed' | 'applied' | 'undone' | 'cancelled' | 'over';

/** 本题的事件状态（开了随机事件的房间，开始本题时建） */
export interface TopicEvents {
  /** 第几道开始的题（State.topicSeq） */
  seq: number;
  /** 本题累计发言时间（毫秒；暂停和事件停表时不算） */
  spoken: number;
  /** 自动事件到点的发言时间；null = 本题不来（没抽中、已经来过、或者过线了） */
  due: number | null;
  /** 本题被事件改过的过线票数；null = 没改 */
  thr: number | null;
  /** 最近一张事件 */
  cur: LiveEvent | null;
}

export interface LiveEvent {
  /** 揭晓时抽到的卡；警报还在响时是 null */
  card: EventCard | null;
  /** 主持人按 E 来的 */
  manual: boolean;
  /** 指定的卡（演示、测试用；主控台不发） */
  want?: EventCard;
  /** 警报开始时抽好的随机数（0–1），揭晓时用它抽卡：各端本机推进时抽出同一张 */
  roll: number;
  /** 警报 + 揭晓的停表还剩多少毫秒（8 秒；> 6 秒 = 警报中） */
  hold: number;
  /** 正在停表（警报 + 揭晓）。取消、撤销、本题结束时立刻停 */
  frozen: boolean;
  /** 效果已经生效（揭晓了） */
  applied: boolean;
  /** 揭晓时的累计发言时间：「接下来 x 秒发言」从这里算 */
  from: number;
  /** 持续到累计发言多少毫秒（双倍票、限时挑战、引信冻结）；null = 不按时间结束 */
  until: number | null;
  /** 结束了（解除）；还在生效是 null */
  end: EventEnd | null;
  /** 发言锁定：被锁的一方；急救包：加时间的一方 */
  side?: Side;
  /** 发言锁定、限时挑战：事件之后拿到几票 / 要几票 */
  got?: number;
  need?: number;
  /** 改过线的卡：改之前的 TopicEvents.thr（撤销用） */
  prevThr?: number | null;
  /** 短兵相接：这一次发言是哪一方、已经说了多久（毫秒）、是不是已经双倍 */
  turn?: { side: Side | null; ms: number; fast: boolean };
  /** 白金时刻：窗口里的票（发言时间、座位）、每位评委上一票的时刻、每位评委没扣票的票数（减票时不退）、过线要几票 */
  plat?: { votes: { t: number; seat: number | null }[]; last: Record<string, number>; free: Record<string, number>; need: number };
  /** 双倍票：多算的那一张记在谁名下、在哪个阶段（减票、撤销用） */
  extra?: { seat: number | null; phase: 'PLAY' | 'BONUS' }[];
  /** 评委回满：每个座位回了几票（下标 = 座位号 − 1）；急救包：加了多少毫秒 */
  adds?: number[];
  add?: number;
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
  /** 观众投稿、主持人审过加进来的题（大屏标「观众题」） */
  audience?: boolean;
}

/** 观众点赞：题号 → 赞数（服务器数，抽题时填进事件） */
export type Likes = Record<string, number>;

/** 限时三选一的一轮（方案第 12.1 节）。备选还留在题库里，选中的那道才算用过 */
export interface TopicPick {
  /** 第几轮（State.pickSeq）：服务器按它记观众这一轮投给了哪道 */
  round: number;
  /** 备选（2–3 道） */
  cands: Topic[];
  /** 这一轮一共几秒（跳题以后减半） */
  secs: number;
  /** 还剩多少毫秒（暂停时不走） */
  left: number;
  /** 投票截止了（到点或主持人提前截止） */
  closed: boolean;
  /** 选出来的题号；还没定是 null */
  winner: string | null;
  /** 每道备选的票数，和 cands 同序；定了以后才有 */
  tally: number[] | null;
  /** 怎么定的：votes 票最多；tie 平票的几道里抽；random 没人投，在备选里按权重抽 */
  how: 'votes' | 'tie' | 'random' | null;
  /** 滚轮在哪几道里转（votes：只有当选的那道；tie：平票的几道；random：全部备选） */
  among: string[] | null;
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
  | { kind: 'redraw' | 'setTopic'; previous: Topic | null; pick?: TopicPick | null }
  /** 随机事件揭晓（方案第 12.2 节）：撤销恢复它改过的字段，不倒流时间。seq = 哪一道题 */
  | { kind: 'event'; seq: number };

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
  ev?: TopicEvents | null;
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

  /** 观众选题（方案第 12.1 节）。旧房间的状态里可能没有这几项 */
  /** 限时三选一：这一轮的备选（只在 DRAW 里有） */
  pick?: TopicPick | null;
  /** 开过几轮三选一（只增不减） */
  pickSeq?: number;
  /** 「下一题用它」：下一次抽题直接用这道（题号） */
  forceNext?: string | null;
  /** 观众投稿进题库的编号 */
  addSeq?: number;

  /** 随机事件（方案第 12.2 节）：本题的事件；没开随机事件、或者不在题里时是 null。旧房间的状态里可能没有 */
  ev?: TopicEvents | null;
  /** 最近一道来过事件的题（topicSeq）：下一道题不自动来 */
  evLastSeq?: number;

  /** 见过的 voteId（§6.1：同一个 voteId 只计一次） */
  seenVotes: Record<string, true>;
  undo: UndoEntry | null;
}

/* ------------------------------------------------------------------ 事件（意图） */

export type Event =
  | { type: 'tick' }
  /** likes：观众点赞（开了题库点赞时由服务器填，主控台发来的不算；抽题按赞加权，方案第 12.1 节） */
  | { type: 'startMatch'; likes?: Likes }
  /** audienceReady：准备投票的观众人数（联网房间由服务器填，主控台发来的值不算） */
  | { type: 'startTopic'; audienceReady?: number }
  | { type: 'next'; likes?: Likes }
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
  | { type: 'skip'; side: Side; likes?: Likes }
  | { type: 'redraw'; likes?: Likes }
  /** 三选一截止并定题：tally = 每道备选的票数（服务器数，主控台发来的不算） */
  | { type: 'pickTopic'; tally?: Record<string, number>; likes?: Likes }
  /** 观众投稿审过了：进题库（任何阶段都行）；next = 下一题用它（抽题阶段就直接换上）。stance 由房间文档记，引擎不管 */
  | { type: 'addTopic'; text: string; audience?: boolean; next?: boolean; stance?: [string, string] }
  | { type: 'setTopic'; text: string }
  | { type: 'setJudgeCount'; judgeCount: number }
  | { type: 'setParams'; params: Partial<Params> }
  | { type: 'setPool'; topics: string[] }
  | { type: 'setOnline'; seat: number; online: boolean }
  | { type: 'undo' }
  /** 随机事件（方案第 12.2 节）：主持人按 E 立刻来一张（card 只给演示和测试用）；警报响着时 Esc 取消 */
  | { type: 'triggerEvent'; card?: EventCard }
  | { type: 'cancelEvent' };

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
