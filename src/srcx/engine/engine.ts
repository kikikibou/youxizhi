/**
 * 「双人成行」规则引擎（spec v0.2）。纯函数：(状态, 事件, 当前时刻) → 新状态，不碰界面、网络和真实时钟（§11）。
 *
 * - apply(state, event, now)：先把状态推进到 now（处理这段时间里该发生的所有事），再处理事件。
 * - advance(state, now)：只推进时间，等于 apply 一个 tick。
 * - nextDeadline(state)：下一件「到点就要发生」的事的时刻（某方归零、读秒结束、回票、最后一格、引信烧完），没有就是 null。
 *   服务器和单机模式拿它定时，到点喂一个 tick。
 *
 * 传进来的 state 不会被修改：每次都在深拷贝上操作。
 */

import { currentThreshold, fuseRemaining, inGrace, isDown, lastCellWarning, other, speakerAt } from './derive.ts';
import { audienceCountsIn, audienceMode, audienceNeeds, checkParams, DEFAULT_PARAMS, ms, topicThreshold } from './params.ts';
import type {
  Applied,
  Emitted,
  Event,
  JudgeState,
  Params,
  Rejection,
  Side,
  Speaker,
  State,
  Topic,
  TopicSnapshot,
} from './types.ts';

/**
 * 深拷贝。iOS 15.4 以前的 Safari / 微信没有 structuredClone，退回 JSON：状态里全是普通数据（没有 undefined 之外的特殊值），两者结果一样。
 */
const clone: <T>(x: T) => T =
  typeof structuredClone === 'function' ? (x) => structuredClone(x) : (x) => JSON.parse(JSON.stringify(x));

/** 浮点比较的容差（毫秒） */
const EPS = 1e-6;
/** speakerLog 保留多久（毫秒）：「3 秒前的发言方」只需要最近几秒 */
const SPEAKER_LOG_KEEP = 10_000;

type Ok = { ok: true; warnings?: string[] };
type Result = Ok | Rejection;
type Ctx = { s: State; out: Emitted[] };

const ok = (warnings?: string[]): Ok => (warnings && warnings.length ? { ok: true, warnings } : { ok: true });
const no = (reason: string, message: string): Rejection => ({ ok: false, reason, message });

function emit(ctx: Ctx, type: string, extra: Record<string, unknown> = {}) {
  ctx.out.push({ type, at: ctx.s.now, ...extra });
}

/* ================================================================== 建房 */

export interface CreateInput {
  params?: Partial<Params>;
  /** 题库：一行一道题（§8） */
  topics?: string[];
  /** 抽题的随机种子。同样的种子、同样的操作，抽出同样的题 */
  seed?: number;
  now: number;
}

export function createRoom(input: CreateInput): { ok: true; state: State; warnings: string[] } | Rejection {
  const params: Params = { ...DEFAULT_PARAMS, ...input.params };
  const check = checkParams(params);
  if (!check.ok) return check;
  const state: State = {
    params,
    phase: 'LOBBY',
    now: input.now,
    paused: false,
    speaker: 'none',
    speakerLog: [{ at: input.now, speaker: 'none' }],
    pro: { remaining: ms(params.initialTime), skipsLeft: params.skipsPerSide },
    con: { remaining: ms(params.initialTime), skipsLeft: params.skipsPerSide },
    judges: makeJudges(params, []),
    topic: null,
    pool: toTopics(input.topics ?? []),
    used: [],
    rng: (input.seed ?? 1) >>> 0,
    manualSeq: 0,
    voteCount: 0,
    totalCells: 0,
    burned: 0,
    manualCast: 0,
    graceElapsed: null,
    lastCellOn: false,
    clearedCount: 0,
    lastClear: null,
    topicSeq: 0,
    aud: null,
    seenVotes: {},
    undo: null,
  };
  return { ok: true, state, warnings: check.warnings };
}

function toTopics(lines: string[]): Topic[] {
  return lines
    .map((t) => t.trim())
    .filter(Boolean)
    .map((text, i) => ({ id: `t${i + 1}`, text, speechForm: 'alternate' as const }));
}

/** 按 judgeCount 排座位：保留已有座位（1 起），多出来的新座位满票，少了就去掉编号最大的座位。 */
function makeJudges(p: Params, existing: JudgeState[]): JudgeState[] {
  return Array.from({ length: p.judgeCount }, (_, i) => {
    const old = existing[i];
    return old
      ? { ...old, votes: Math.min(old.votes, p.maxVotes) }
      : { seat: i + 1, votes: p.maxVotes, recharge: 0, online: false, cast: 0 };
  });
}

/* ================================================================== 入口 */

export function apply(state: State, event: Event, now: number): Applied {
  const ctx: Ctx = { s: clone(state), out: [] };
  advanceTo(ctx, now);
  const r = handle(ctx, event);
  // 事件可能让某个到点条件立刻成立（比如改时间改成 0），在同一时刻处理掉
  advanceTo(ctx, ctx.s.now);
  if (r.ok) return { ok: true, state: ctx.s, emitted: ctx.out, warnings: r.warnings };
  return { ok: false, state: ctx.s, emitted: ctx.out, reason: r.reason, message: r.message };
}

/** 只推进时间（等于 apply 一个 tick）。 */
export function advance(state: State, now: number): Applied {
  return apply(state, { type: 'tick' }, now);
}

/** 下一个需要处理的时刻（§11 nextDeadline）。暂停、无人发言且不在读秒时为 null。 */
export function nextDeadline(s: State): number | null {
  if (s.paused) return null;
  const p = s.params;
  const times: number[] = [];
  if (s.phase === 'PLAY') {
    if (s.speaker !== 'none') times.push(s.now + s[s.speaker].remaining);
    if (s.graceElapsed !== null) times.push(s.now + Math.max(0, ms(p.graceSeconds) - s.graceElapsed));
  } else if (s.phase === 'BONUS' && s.speaker !== 'none') {
    const rem = fuseRemaining(s);
    times.push(s.now + rem);
    if (!s.lastCellOn && rem > ms(p.cellSeconds)) times.push(s.now + rem - ms(p.cellSeconds));
    for (const j of s.judges) {
      if (j.votes < p.maxVotes) times.push(s.now + Math.max(0, ms(p.rechargeSeconds) - j.recharge));
    }
  }
  return times.length ? Math.min(...times) : null;
}

/* ================================================================== 时间推进 */

function advanceTo(ctx: Ctx, t: number) {
  const s = ctx.s;
  const target = Math.max(t, s.now);
  for (let guard = 0; guard < 100_000; guard++) {
    const d = nextDeadline(s);
    if (d === null || d > target + EPS) {
      flow(ctx, target - s.now);
      return;
    }
    flow(ctx, Math.max(0, d - s.now));
    if (!fire(ctx)) {
      // 到点了却没有任何事发生，说明是浮点误差：往前挪一点，免得死循环
      if (target - s.now <= EPS) return;
      flow(ctx, Math.min(10 * EPS, target - s.now));
    }
  }
  throw new Error('advanceTo：一段时间里要处理的事情太多，状态可能有问题');
}

/** 连续量随时间变化（这段时间里不会跨过任何到点条件）。 */
function flow(ctx: Ctx, dt: number) {
  const s = ctx.s;
  if (dt <= 0) return;
  const start = s.now;
  s.now += dt;
  if (s.paused) return;
  const p = s.params;
  if (s.phase === 'PLAY') {
    if (s.speaker !== 'none') {
      const side = s[s.speaker];
      side.remaining = side.remaining - dt <= EPS ? 0 : side.remaining - dt;
    }
    if (s.graceElapsed !== null) s.graceElapsed += dt;
  } else if (s.phase === 'BONUS' && s.speaker !== 'none') {
    // §5.4 发言方不动，对方回血；倒地方被回血就复活
    const o = other(s.speaker);
    const before = s[o].remaining;
    s[o].remaining += p.healRate * dt;
    // 复活发生在回血开始的那一刻（这一段的起点），不是这一段的终点
    if (before <= 0 && s[o].remaining > 0) ctx.out.push({ type: 'revive', at: start, side: o });
    s.burned += dt;
    for (const j of s.judges) if (j.votes < p.maxVotes) j.recharge += dt;
  }
}

/** 处理「现在」到点的事。返回是否真的处理了什么。 */
function fire(ctx: Ctx): boolean {
  const s = ctx.s;
  const p = s.params;
  let did = false;
  if (s.phase === 'PLAY') {
    if (s.speaker !== 'none' && s[s.speaker].remaining <= EPS) {
      const side = s.speaker;
      s[side].remaining = 0;
      emit(ctx, 'down', { side });
      setSpeaker(ctx, 'none');
      settle(ctx, false);
      did = true;
    }
    if (s.phase === 'PLAY' && s.graceElapsed !== null && s.graceElapsed >= ms(p.graceSeconds) - EPS) {
      lose(ctx);
      did = true;
    }
  } else if (s.phase === 'BONUS' && s.speaker !== 'none') {
    for (const j of s.judges) {
      while (j.votes < p.maxVotes && j.recharge >= ms(p.rechargeSeconds) - EPS) {
        j.votes += 1;
        j.recharge = j.votes >= p.maxVotes ? 0 : Math.max(0, j.recharge - ms(p.rechargeSeconds));
        emit(ctx, 'recharge', { seat: j.seat, votes: j.votes });
        did = true;
      }
    }
    if (updateLastCell(ctx)) did = true;
    if (fuseRemaining(s) <= EPS) {
      clear(ctx, false);
      did = true;
    }
  }
  return did;
}

/* ================================================================== 状态流转的零件 */

function setSpeaker(ctx: Ctx, sp: Speaker) {
  const s = ctx.s;
  if (s.speaker === sp) return;
  s.speaker = sp;
  s.speakerLog.push({ at: s.now, speaker: sp });
  // 只留最近 10 秒内的变化，再加上它之前的最后一条
  const cut = s.now - SPEAKER_LOG_KEEP;
  let first = 0;
  while (first + 1 < s.speakerLog.length && s.speakerLog[first + 1].at <= cut) first++;
  if (first > 0) s.speakerLog = s.speakerLog.slice(first);
}

/** remaining 变了以后，把倒地 / 读秒这些推导状态理顺（§4.2）。 */
function settle(ctx: Ctx, manual: boolean) {
  const s = ctx.s;
  if (s.phase === 'PLAY') {
    if (s.speaker !== 'none' && isDown(s, s.speaker)) setSpeaker(ctx, 'none');
    const both = inGrace(s);
    if (both && s.graceElapsed === null) {
      if (s.params.graceSeconds <= 0) return lose(ctx);
      s.graceElapsed = 0;
      emit(ctx, 'grace', { seconds: s.params.graceSeconds });
    } else if (!both && s.graceElapsed !== null) {
      s.graceElapsed = null;
      emit(ctx, 'graceCancel', manual ? { manual: true } : {});
    }
  }
  updateLastCell(ctx);
}

/** 最后一格告警亮灭变化时发事件。返回是否变化。 */
function updateLastCell(ctx: Ctx): boolean {
  const s = ctx.s;
  const on = lastCellWarning(s);
  if (on === s.lastCellOn) return false;
  s.lastCellOn = on;
  emit(ctx, on ? 'lastCell' : 'lastCellClear');
  return true;
}

function lose(ctx: Ctx) {
  const s = ctx.s;
  s.phase = 'LOST';
  s.graceElapsed = null;
  setSpeaker(ctx, 'none');
  emit(ctx, 'lost');
}

/** §6.3 过线：票数条原地变成引信。发言不中断。 */
function enterBonus(ctx: Ctx) {
  const s = ctx.s;
  s.phase = 'BONUS';
  s.totalCells = Math.min(s.voteCount, s.params.maxCells);
  s.burned = 0;
  s.graceElapsed = null;
  for (const j of s.judges) j.recharge = 0;
  emit(ctx, 'crossed', { totalCells: s.totalCells });
  updateLastCell(ctx);
}

/** 进入 CLEARED。forced = 主控强制过关（一律不算完美）。 */
function clear(ctx: Ctx, forced: boolean) {
  const s = ctx.s;
  const perfect = !forced && s.phase === 'BONUS' && s.totalCells === s.params.maxCells;
  s.phase = 'CLEARED';
  s.clearedCount += 1;
  s.lastClear = { perfect, forced };
  s.graceElapsed = null;
  s.lastCellOn = false;
  for (const j of s.judges) j.recharge = 0;
  setSpeaker(ctx, 'none');
  emit(ctx, 'cleared', forced ? { perfect, forced, manual: true, clearedCount: s.clearedCount } : { perfect, forced, clearedCount: s.clearedCount });
}

/** 进入 DRAW：清空本题、评委满票、抽新题（§6.1、§8）。 */
function enterDraw(ctx: Ctx) {
  const s = ctx.s;
  s.phase = 'DRAW';
  setSpeaker(ctx, 'none');
  s.voteCount = 0;
  s.totalCells = 0;
  s.burned = 0;
  s.manualCast = 0;
  s.graceElapsed = null;
  s.lastCellOn = false;
  s.lastClear = null;
  s.aud = null;
  for (const j of s.judges) {
    j.votes = s.params.maxVotes;
    j.recharge = 0;
    j.cast = 0;
  }
  s.topic = null;
  // 上一题的代投、手动票、减票已经没有意义，撤销不能再撤到上一题去（跳题和强制过关的撤销另外保留到下一题开始）
  if (s.undo && (s.undo.kind === 'proxyVote' || s.undo.kind === 'manualVote' || s.undo.kind === 'reduceVote')) s.undo = null;
  drawTopic(ctx);
}

/** 不重复随机抽一题（§8）。抽到的题马上记为用过。题库空了就没有题，提示主控。 */
function drawTopic(ctx: Ctx): boolean {
  const s = ctx.s;
  if (!s.pool.length) {
    emit(ctx, 'poolEmpty');
    return false;
  }
  const [r, next] = rand(s.rng);
  s.rng = next;
  const i = Math.floor(r * s.pool.length);
  const [t] = s.pool.splice(i, 1);
  s.used.push(t.id);
  s.topic = t;
  emit(ctx, 'draw', { topicId: t.id });
  return true;
}

/** mulberry32：返回 [0,1) 的随机数和新的种子状态。 */
function rand(seed: number): [number, number] {
  const t = (seed + 0x6d2b79f5) >>> 0;
  let r = Math.imul(t ^ (t >>> 15), t | 1);
  r ^= r + Math.imul(r ^ (r >>> 7), r | 61);
  return [((r ^ (r >>> 14)) >>> 0) / 4294967296, t];
}

function snapshot(s: State): TopicSnapshot {
  return clone({
    phase: s.phase,
    topic: s.topic,
    voteCount: s.voteCount,
    totalCells: s.totalCells,
    burned: s.burned,
    manualCast: s.manualCast,
    clearedCount: s.clearedCount,
    lastClear: s.lastClear,
    judges: s.judges,
    skipsLeft: { pro: s.pro.skipsLeft, con: s.con.skipsLeft },
    aud: s.aud ?? null,
  });
}

/* ================================================================== 投票（§6） */

/** 加一票。seat = null 是手动票（不属于任何评委）。不检查 voteId，调用方负责。 */
function addVote(ctx: Ctx, seat: number | null, manual: boolean): Result {
  const s = ctx.s;
  const p = s.params;
  if (s.phase !== 'PLAY' && s.phase !== 'BONUS') return no('phase', '现在不能投票');
  const judge = seat === null ? null : s.judges.find((j) => j.seat === seat);
  if (seat !== null && !judge) return no('no-seat', `没有 ${seat} 号座位`);
  if (judge && judge.votes <= 0) return no('no-votes', '这位评委手里没有票了');
  if (s.phase === 'BONUS' && s.totalCells >= p.maxCells) return no('full', '引信已满');

  if (judge) {
    judge.votes -= 1;
    judge.cast += 1;
  } else {
    s.manualCast += 1;
  }
  // §12 每一票记录：评委、所处状态、当时的发言方、3 秒前的发言方；代投和手动票带 manual
  const info = {
    seat,
    phase: s.phase,
    speaker: s.speaker,
    speaker3sAgo: speakerAt(s, s.now - 3000),
    ...(manual ? { manual: true } : {}),
  };
  if (s.phase === 'PLAY') {
    s.voteCount += 1;
    emit(ctx, 'vote', { ...info, voteCount: s.voteCount });
    if (s.voteCount >= currentThreshold(s)) enterBonus(ctx);
  } else {
    s.totalCells += 1;
    emit(ctx, 'vote', { ...info, totalCells: s.totalCells });
    updateLastCell(ctx);
  }
  return ok();
}

function castVote(ctx: Ctx, seat: number | null, voteId: string, kind: 'judge' | 'proxy' | 'manual'): Result {
  const s = ctx.s;
  if (!voteId) return no('no-vote-id', '投票缺少编号');
  // §6.1 同一个 voteId 只计一次。被拒绝的也记下来，免得状态变了以后重发的旧票被算进新题
  if (s.seenVotes[voteId]) return no('duplicate', '这一票已经收到过了');
  s.seenVotes[voteId] = true;
  const r = addVote(ctx, seat, kind !== 'judge');
  if (!r.ok) return r;
  // 评委自己投的票不进撤销，也不影响已有的撤销（§10.1）
  if (kind === 'proxy') s.undo = { kind: 'proxyVote', seat: seat! };
  if (kind === 'manual') s.undo = { kind: 'manualVote' };
  return r;
}

/** §10.1 减票：撤掉指定评委最近的一票，或最近一张手动票。 */
function reduceVote(ctx: Ctx, seat: number | null): Result {
  const s = ctx.s;
  const p = s.params;
  if (s.phase !== 'PLAY' && s.phase !== 'BONUS') return no('phase', '现在不能减票');
  const judge = seat === null ? null : s.judges.find((j) => j.seat === seat);
  if (seat !== null && !judge) return no('no-seat', `没有 ${seat} 号座位`);
  if (judge ? judge.cast <= 0 : s.manualCast <= 0) return no('nothing-to-reduce', '本题没有可以减的票');
  if (s.phase === 'BONUS' && fuseRemaining(s) < ms(p.cellSeconds) - EPS) {
    return no('fuse-too-short', '引信剩余不足一格，不能减票');
  }

  if (s.phase === 'PLAY') s.voteCount = Math.max(0, s.voteCount - 1);
  else s.totalCells -= 1; // 从引信末尾减一格，不追溯已烧掉的部分
  if (judge) {
    judge.cast -= 1;
    judge.votes = Math.min(p.maxVotes, judge.votes + 1);
    if (judge.votes >= p.maxVotes) judge.recharge = 0;
  } else {
    s.manualCast -= 1;
  }
  emit(ctx, 'reduce', { seat, manual: true, phase: s.phase });
  updateLastCell(ctx);
  return ok();
}

/* ================================================================== 观众票（站主 2026-11-29，方案第 11 节） */

/** 开始本题时定下这道题的观众票：准备的人够 audienceMinReady 才开；过线票数一起定下来。 */
function startAudience(ctx: Ctx, audienceReady: number | undefined) {
  const s = ctx.s;
  const p = s.params;
  if (!audienceMode(p)) {
    s.aud = null;
    return;
  }
  const ready = Math.max(0, Math.floor(Number(audienceReady) || 0));
  const on = ready >= p.audienceMinReady;
  s.aud = { seq: s.topicSeq, on, ready, awarded: 0, counted: 0, voters: 0, threshold: topicThreshold(p, on) };
  emit(ctx, 'audience', { on, ready, min: p.audienceMinReady, threshold: s.aud.threshold, scope: p.audienceScope });
}

/**
 * 第 k 张观众票：准备好的人里投了的人数到了第 k 张的比例。张数必须一张接一张（不会跳、不会重复）。
 * 计入的方式和评委的一票一样（闯关阶段票数 +1、可能过线；奖励时间引信 +1 格），但只在作用范围允许的阶段。
 * 引信已满：这张算给出了，但不计入，也不会再补（站主 2026-11-29）。观众票不能撤销、不能减。
 */
function audienceVote(ctx: Ctx, k: number, voters: number, ready: number): Result {
  const s = ctx.s;
  const p = s.params;
  const a = s.aud;
  if (!audienceMode(p) || !a) return no('no-audience', '这场没有开观众投票');
  if (!a.on) return no('audience-off', '本题准备投票的观众不够，没有开观众票');
  if (s.phase !== 'PLAY' && s.phase !== 'BONUS') return no('phase', '现在不能投票');
  if (!audienceCountsIn(p, s.phase)) {
    return no('scope', p.audienceScope === 'cross' ? '这场的观众票只帮过线：过线以后不再计' : '这场的观众票只续引信：过线以后才计');
  }
  if (!Number.isInteger(k) || k !== a.awarded + 1 || k > p.audienceVotes) return no('audience-k', '观众票的张数对不上');
  if (ready !== a.ready) return no('audience-ready', '准备投票的人数对不上');
  const need = audienceNeeds(p, a.ready)[k - 1];
  if (!(Number.isInteger(voters) && voters >= need && voters <= a.ready)) return no('audience-short', `第 ${k} 张观众票要 ${need} 人投`);

  a.awarded = k;
  a.voters = Math.max(a.voters, voters);
  if (s.phase === 'BONUS' && s.totalCells >= p.maxCells) {
    emit(ctx, 'audienceFull', { k, voters, ready: a.ready });
    return ok();
  }
  a.counted += 1;
  const info = { seat: null, audience: k, voters, ready: a.ready, phase: s.phase, speaker: s.speaker, speaker3sAgo: speakerAt(s, s.now - 3000) };
  if (s.phase === 'PLAY') {
    s.voteCount += 1;
    emit(ctx, 'vote', { ...info, voteCount: s.voteCount });
    if (s.voteCount >= currentThreshold(s)) enterBonus(ctx);
  } else {
    s.totalCells += 1;
    emit(ctx, 'vote', { ...info, totalCells: s.totalCells });
    updateLastCell(ctx);
  }
  return ok();
}

/* ================================================================== 事件处理 */

function handle(ctx: Ctx, e: Event): Result {
  const s = ctx.s;
  const p = s.params;
  const ended = s.phase === 'WON' || s.phase === 'LOST';

  switch (e.type) {
    case 'tick':
      return ok();

    case 'pause':
      if (s.paused) return no('already', '已经暂停了');
      s.paused = true;
      emit(ctx, 'pause');
      return ok();

    case 'resume':
      if (!s.paused) return no('already', '没有暂停');
      s.paused = false;
      emit(ctx, 'resume');
      return ok();

    case 'setOnline': {
      const j = s.judges.find((x) => x.seat === e.seat);
      if (!j) return no('no-seat', `没有 ${e.seat} 号座位`);
      j.online = e.online;
      return ok();
    }

    case 'setPool':
      if (s.phase !== 'LOBBY') return no('phase', '只能在入场阶段贴题库');
      s.pool = toTopics(e.topics);
      s.used = [];
      emit(ctx, 'pool', { count: s.pool.length });
      return ok();

    case 'setParams': {
      if (s.phase !== 'LOBBY') return no('phase', '比赛开始后只能在题与题之间改评委人数，其他参数不能改');
      const next: Params = { ...p, ...e.params };
      const c = checkParams(next);
      if (!c.ok) return c;
      s.params = next;
      s.judges = makeJudges(next, s.judges);
      s.pro.remaining = s.con.remaining = ms(next.initialTime);
      s.pro.skipsLeft = s.con.skipsLeft = next.skipsPerSide;
      emit(ctx, 'params');
      return ok(c.warnings);
    }

    case 'setJudgeCount': {
      // §3：LOBBY 随意改；开赛后只能在 DRAW 改，下一题生效
      if (s.phase !== 'LOBBY' && s.phase !== 'DRAW') return no('phase', '只能在入场阶段或题与题之间改评委人数');
      const next: Params = { ...p, judgeCount: e.judgeCount };
      const c = checkParams(next);
      if (!c.ok) return c;
      s.params = next;
      s.judges = makeJudges(next, s.judges);
      // 座位变了，跳题 / 强制过关的快照对不上了，不能再撤销
      if (s.undo && (s.undo.kind === 'skip' || s.undo.kind === 'forceClear')) s.undo = null;
      emit(ctx, 'judgeCount', { judgeCount: next.judgeCount, threshold: currentThreshold(s) });
      return ok(c.warnings);
    }

    case 'startMatch':
      if (s.phase !== 'LOBBY') return no('phase', '比赛已经开始了');
      emit(ctx, 'matchStart');
      enterDraw(ctx);
      return ok();

    case 'startTopic':
      if (s.phase !== 'DRAW') return no('phase', '只能在抽题之后开始本题');
      if (!s.topic) return no('no-topic', '还没有题：题库空了，请手动输入一道题');
      s.phase = 'PLAY';
      setSpeaker(ctx, 'none');
      // 跳题和强制过关的撤销只在下一题开始之前有效（§10.1）
      if (s.undo && (s.undo.kind === 'skip' || s.undo.kind === 'forceClear')) s.undo = null;
      s.topicSeq = (s.topicSeq ?? 0) + 1;
      emit(ctx, 'topicStart', { topicId: s.topic.id });
      startAudience(ctx, e.audienceReady);
      settle(ctx, false); // 双方都是 0 时立即读秒（§5.3）
      return ok();

    case 'next':
      if (s.phase !== 'CLEARED') return no('phase', '只能在过关之后进入下一题');
      if (s.clearedCount >= p.targetLevels) {
        s.phase = 'WON';
        emit(ctx, 'won', { clearedCount: s.clearedCount });
      } else {
        enterDraw(ctx);
      }
      return ok();

    case 'setSpeaker': {
      const sp = e.speaker;
      if (s.phase !== 'PLAY' && s.phase !== 'BONUS') return no('phase', '现在不能切换发言方');
      if (sp === s.speaker) return ok();
      // §5.2 闯关阶段只有还有时间的一方能发言；奖励时间里倒地方也能发言（§5.4）
      if (sp !== 'none' && s.phase === 'PLAY' && isDown(s, sp)) return no('downed', '这一方已经倒地，不能发言');
      setSpeaker(ctx, sp);
      emit(ctx, 'speaker', { speaker: sp });
      return ok();
    }

    case 'vote':
      return castVote(ctx, e.seat, e.voteId, 'judge');

    case 'proxyVote':
      return castVote(ctx, e.seat, e.voteId, 'proxy');

    case 'manualVote':
      return castVote(ctx, null, e.voteId, 'manual');

    case 'audienceVote':
      return audienceVote(ctx, e.k, e.voters, e.ready);

    case 'reduceVote': {
      const r = reduceVote(ctx, e.seat);
      if (r.ok) {
        const j = e.seat === null ? null : s.judges.find((x) => x.seat === e.seat);
        s.undo = { kind: 'reduceVote', seat: e.seat, ...(j ? { cast: j.cast } : {}) };
      }
      return r;
    }

    case 'setRemaining': {
      if (ended) return no('phase', '比赛已经结束');
      if (!(Number.isFinite(e.ms) && e.ms >= 0)) return no('bad-time', '时间不能是负数');
      const r = setRemaining(ctx, e.side, e.ms);
      s.undo = { kind: 'setRemaining', side: e.side, delta: r };
      return ok();
    }

    case 'forceClear': {
      if (s.phase !== 'PLAY' && s.phase !== 'BONUS') return no('phase', '只能在闯关或奖励时间里强制过关');
      const snap = snapshot(s);
      clear(ctx, true);
      s.undo = { kind: 'forceClear', snapshot: snap };
      return ok();
    }

    case 'skip': {
      if (s.phase !== 'PLAY') return no('phase', '只能在闯关阶段跳题');
      if (inGrace(s)) return no('grace', '读秒中不能跳题');
      if (s[e.side].skipsLeft <= 0) return no('no-skips', '这一方的跳题权已经用完');
      const snap = snapshot(s);
      s[e.side].skipsLeft -= 1;
      emit(ctx, 'skip', { side: e.side, topicId: s.topic?.id });
      enterDraw(ctx);
      s.undo = { kind: 'skip', snapshot: snap };
      return ok();
    }

    case 'redraw': {
      if (s.phase !== 'DRAW') return no('phase', '只能在开始本题之前重抽');
      const previous = s.topic;
      if (!drawTopic(ctx)) return no('pool-empty', '题库已经抽空了');
      s.undo = { kind: 'redraw', previous };
      return ok();
    }

    case 'setTopic': {
      if (s.phase !== 'DRAW') return no('phase', '只能在开始本题之前手动输入题目');
      const text = e.text.trim();
      if (!text) return no('empty', '题目不能是空的');
      const previous = s.topic;
      s.manualSeq += 1;
      const t: Topic = { id: `m${s.manualSeq}`, text, speechForm: 'alternate', manual: true };
      s.topic = t;
      s.used.push(t.id);
      emit(ctx, 'draw', { topicId: t.id, manual: true });
      s.undo = { kind: 'setTopic', previous };
      return ok();
    }

    case 'undo':
      return undo(ctx);
  }
}

/** 直接设定一方的剩余时间（§10.1 改时间）。返回改动的差值。倒地 / 复活 / 读秒由 settle 推导。 */
function setRemaining(ctx: Ctx, side: Side, value: number): number {
  const s = ctx.s;
  const before = s[side].remaining;
  s[side].remaining = value;
  emit(ctx, 'setRemaining', { side, ms: value, manual: true });
  if (before > 0 && value <= 0) emit(ctx, 'down', { side, manual: true });
  if (before <= 0 && value > 0) emit(ctx, 'revive', { side, manual: true });
  settle(ctx, true);
  return value - before;
}

/* ================================================================== 撤销（§10.1） */

function undo(ctx: Ctx): Result {
  const s = ctx.s;
  const u = s.undo;
  if (!u) return no('nothing-to-undo', '没有可以撤销的操作');

  switch (u.kind) {
    case 'skip':
    case 'forceClear': {
      if (s.phase !== 'DRAW' && s.phase !== 'CLEARED' && s.phase !== 'WON') {
        return no('too-late', '下一题已经开始，不能再撤销');
      }
      const snap = u.snapshot;
      s.phase = snap.phase;
      s.topic = snap.topic;
      s.voteCount = snap.voteCount;
      s.totalCells = snap.totalCells;
      s.burned = snap.burned;
      s.manualCast = snap.manualCast;
      s.clearedCount = snap.clearedCount;
      s.lastClear = snap.lastClear;
      // 票恢复到操作前；在线状态是实时的，保留现在的
      s.judges = snap.judges.map((j) => ({ ...j, online: s.judges.find((x) => x.seat === j.seat)?.online ?? false }));
      s.pro.skipsLeft = snap.skipsLeft.pro;
      s.con.skipsLeft = snap.skipsLeft.con;
      s.aud = snap.aud ?? null;
      // 双方的时间不动（撤销不倒流时间）；发言方留空，由主控重新指定
      setSpeaker(ctx, 'none');
      s.graceElapsed = null;
      s.lastCellOn = false;
      settle(ctx, true);
      emit(ctx, 'undo', { kind: u.kind, manual: true });
      break;
    }
    case 'proxyVote':
    case 'manualVote': {
      const r = reduceVote(ctx, u.kind === 'proxyVote' ? u.seat : null);
      if (!r.ok) return r;
      emit(ctx, 'undo', { kind: u.kind, manual: true });
      break;
    }
    case 'reduceVote': {
      // 退回给评委的那一票已经又投出去了：要撤销就得再扣他一张票，不做（站主 2026-11-29 同意，方案第 6 节第 6 条）
      const j = u.seat === null ? null : s.judges.find((x) => x.seat === u.seat);
      if (j && u.cast !== undefined && j.cast > u.cast) return no('recast', `${u.seat} 号评委已经把退回的票又投出去了，不能撤销这次减票`);
      const r = addVote(ctx, u.seat, true);
      if (!r.ok) return r;
      emit(ctx, 'undo', { kind: u.kind, manual: true });
      break;
    }
    case 'setRemaining': {
      if (s.phase === 'WON' || s.phase === 'LOST') return no('phase', '比赛已经结束');
      setRemaining(ctx, u.side, Math.max(0, s[u.side].remaining - u.delta));
      emit(ctx, 'undo', { kind: u.kind, manual: true });
      break;
    }
    case 'redraw':
    case 'setTopic': {
      if (s.phase !== 'DRAW') return no('too-late', '本题已经开始，不能再撤销');
      s.topic = u.previous;
      emit(ctx, 'undo', { kind: u.kind, manual: true, topicId: u.previous?.id ?? null });
      break;
    }
  }
  s.undo = null;
  return ok();
}
