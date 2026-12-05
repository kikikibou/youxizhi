/**
 * 房间文档：规则引擎的状态，加上引擎不管、但界面要用的东西（双方和评委的名字、照片，每题的立场字），以及事件日志（spec §12）。
 * 单机模式里它存在主控台页面的 localStorage；联网以后它在服务器上。两边都通过 dispatch 改它，规则只在引擎里。
 */

import { apply, createRoom, type Applied, type Emitted, type Event, type Params, type State } from '../engine/index.ts';

export interface Person {
  name: string;
  /** 照片：data URL（主控台上传时已经压成小图，≤ 约 60 KB） */
  photo?: string;
}

export interface Roster {
  /** 比赛名（可选，大屏入场画面显示；空着就显示「双人成行」）。站主 2026-11-29 同意加 */
  title?: string;
  pro: Person;
  con: Person;
  /** 下标 = 座位号 − 1。人数跟着 judgeCount 变 */
  judges: Person[];
}

/** 每题的立场字（可选）：题号 → [正方, 反方]。题库里一行写成「辩题｜正方立场｜反方立场」时才有 */
export type Stances = Record<string, [string, string]>;

/** §12 事件日志：只追加 */
export interface LogEntry {
  seq: number;
  serverTime: number;
  type: string;
  payload: Record<string, unknown>;
}

export interface RoomDoc {
  v: 1;
  id: string;
  createdAt: number;
  state: State;
  roster: Roster;
  stances: Stances;
  log: LogEntry[];
  seq: number;
}

/** 题库文本 → 引擎用的题目文字 + 立场字。一行一道题；可以写成「辩题｜正方立场｜反方立场」（全角或半角竖线） */
export function parseTopics(text: string): { topics: string[]; stances: Stances } {
  const topics: string[] = [];
  const stances: Stances = {};
  for (const raw of text.split(/\r?\n/)) {
    const parts = raw.split(/[|｜]/).map((x) => x.trim());
    if (!parts[0]) continue;
    topics.push(parts[0]);
    // 引擎给题目编号的规则：去掉空行后按顺序 t1、t2……（见 engine.ts toTopics）
    if (parts[1] || parts[2]) stances[`t${topics.length}`] = [parts[1] ?? '', parts[2] ?? ''];
  }
  return { topics, stances };
}

export function emptyRoster(judgeCount: number): Roster {
  return {
    pro: { name: '正方' },
    con: { name: '反方' },
    judges: Array.from({ length: judgeCount }, (_, i) => ({ name: `评委 ${i + 1}` })),
  };
}

export function newDoc(input: { params?: Partial<Params>; topicsText?: string; seed: number; now: number; id: string }):
  | { ok: true; doc: RoomDoc; warnings: string[] }
  | { ok: false; message: string } {
  const { topics, stances } = parseTopics(input.topicsText ?? '');
  const r = createRoom({ params: input.params, topics, seed: input.seed, now: input.now });
  if (!r.ok) return { ok: false, message: r.message };
  const doc: RoomDoc = {
    v: 1,
    id: input.id,
    createdAt: input.now,
    state: r.state,
    roster: emptyRoster(r.state.params.judgeCount),
    stances,
    log: [],
    seq: 0,
  };
  appendLog(doc, input.now, 'roomCreated', { params: r.state.params, topics: topics.length, warnings: r.warnings });
  return { ok: true, doc, warnings: r.warnings };
}

function appendLog(doc: RoomDoc, at: number, type: string, payload: Record<string, unknown>) {
  doc.seq += 1;
  doc.log.push({ seq: doc.seq, serverTime: at, type, payload });
}

/** 名单跟着评委人数伸缩（引擎改了 judgeCount 以后调用） */
function fitRoster(doc: RoomDoc) {
  const n = doc.state.params.judgeCount;
  const js = doc.roster.judges.slice(0, n);
  while (js.length < n) js.push({ name: `评委 ${js.length + 1}` });
  doc.roster = { ...doc.roster, judges: js };
}

/**
 * 处理一个意图：交给引擎，再把结果记进日志。返回新的文档（原文档不变）和引擎的结果。
 * tick 只有在真的发生了什么时才记日志。setPool 先在这里拆出立场字。
 */
export function dispatch(doc: RoomDoc, event: Event | { type: 'setPoolText'; text: string }, now: number): { doc: RoomDoc; result: Applied } {
  let ev: Event;
  let stances = doc.stances;
  if (event.type === 'setPoolText') {
    const parsed = parseTopics(event.text);
    ev = { type: 'setPool', topics: parsed.topics };
    stances = parsed.stances;
  } else {
    ev = event;
  }
  const result = apply(doc.state, ev, now);
  // 观众投稿带的立场字（方案第 12.1 节）：引擎给新题编了号，立场字按这个号记
  if (result.ok && ev.type === 'addTopic' && ev.stance && (ev.stance[0] || ev.stance[1])) {
    const added = result.emitted.find((x) => x.type === 'topicAdded');
    if (added) stances = { ...stances, [String(added.topicId)]: [ev.stance[0] ?? '', ev.stance[1] ?? ''] };
  }
  const next: RoomDoc = { ...doc, state: result.state, log: doc.log.slice(), stances: result.ok ? stances : doc.stances };
  if (ev.type !== 'tick') {
    appendLog(next, now, 'intent', { event: ev, ok: result.ok, ...(result.ok ? {} : { reason: result.reason }) });
  }
  for (const e of result.emitted) {
    const { type, at, ...payload } = e;
    appendLog(next, at, type, payload);
  }
  if (next.roster.judges.length !== next.state.params.judgeCount) fitRoster(next);
  return { doc: next, result };
}

/** 改名单（不涉及规则，不经过引擎）。 */
export function setRoster(doc: RoomDoc, roster: Roster, now: number): RoomDoc {
  const next: RoomDoc = { ...doc, roster, log: doc.log.slice() };
  appendLog(next, now, 'roster', { title: roster.title ?? '', pro: roster.pro.name, con: roster.con.name, judges: roster.judges.map((j) => j.name) });
  return next;
}

/** 最近一段时间里引擎发出的事件（大屏放动效用）。 */
export function recentEvents(doc: RoomDoc, since: number): Emitted[] {
  const out: Emitted[] = [];
  for (let i = doc.log.length - 1; i >= 0; i--) {
    const e = doc.log[i];
    if (e.serverTime < since) break;
    if (e.type === 'intent' || e.type === 'roster' || e.type === 'roomCreated') continue;
    out.push({ type: e.type, at: e.serverTime, ...e.payload });
  }
  return out.reverse();
}
