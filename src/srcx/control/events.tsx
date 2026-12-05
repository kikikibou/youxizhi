/**
 * 主控台上的随机事件（站主 2026-12-03，方案第 12.2 节）。
 * - EventModule：流程键那一条上的一个模块，只在设置里开了随机事件时出现。
 *   左边 E 键帽：主持人手动出一张（警报响着时 Esc / Ctrl Z 取消）；右边一块深色玻璃屏：类别色条、名字、一句话规则、
 *   还剩多久 / 拿到几票，底下一条进度。没有事件时是「待命」，并说明这道题会不会自动出。
 * - EventsForm：参数表里的「随机事件」一块（总开关、频率、时刻范围、每张卡的开关和数）。单机房间也能开。
 */

import type { ComponentChildren } from 'preact';
import {
  ALARM_MS,
  CARD_INFO,
  CARD_MS,
  CAT_EN,
  CAT_NAME,
  EVENT_CARDS,
  eventParams,
  eventView,
  type EventCard,
  type EventEnd,
  type EventParams,
  type EventView,
  type Params,
  type State,
} from '../engine/index.ts';
import { secs1, sideName } from './text.ts';
import { Eng, Glass } from './ui.tsx';
import './events.css';

const END_TEXT: Record<EventEnd, string> = {
  expired: '时间到，解除',
  unlocked: '拿够票，解锁',
  down: '被锁的一方倒地，解锁',
  success: '挑战成功',
  fail: '挑战失败',
  crossed: '过线，解除',
  applied: '已生效',
  undone: '已撤销',
  cancelled: '已取消',
  over: '本题结束',
};

interface Read {
  /** 色条和标签的颜色 */
  tone: 'idle' | 'alarm' | 'crisis' | 'chance' | 'challenge' | 'ended';
  tag: string;
  en: string;
  name: string;
  sub: string;
  /** 右边的读数：大字 + 单位 */
  big: string;
  unit: string;
  /** 底下那条进度（0–1），null = 不画 */
  frac: number | null;
}

function idleRead(s: State): Read {
  const base = { tone: 'idle' as const, tag: '待命', en: 'STANDBY', name: '随机事件', big: '—', unit: '', frac: null };
  if (s.phase !== 'PLAY' && s.phase !== 'BONUS') return { ...base, sub: '闯关中才会出 · 第 1 关不自动出' };
  const ev = s.ev;
  if (s.phase === 'PLAY' && ev && ev.due !== null) {
    const left = Math.max(0, ev.due - ev.spoken);
    return { ...base, sub: `本题会自动出一张：再发言约 ${Math.ceil(left / 1000)} 秒`, big: secs1(left), unit: '秒' };
  }
  return { ...base, sub: s.phase === 'BONUS' ? '奖励时间：按 E 只会抽到 评委回满 / 双倍票 / 引信冻结' : '本题不会自动出 · 按 E 手动出一张' };
}

function read(s: State, v: EventView | null): Read {
  if (!v) return idleRead(s);
  const name = v.info?.name ?? '随机事件';
  if (v.stage === 'alarm') {
    const left = v.hold - CARD_MS;
    return {
      tone: 'alarm',
      tag: '警报',
      en: 'ALERT',
      name: '随机事件',
      sub: `${v.manual ? '主持人按了 E' : '自动触发'} · Esc 取消 · 所有钟停着`,
      big: secs1(left),
      unit: '秒',
      frac: 1 - left / ALARM_MS,
    };
  }
  const cat = v.info?.cat ?? 'crisis';
  if (v.stage === 'card') {
    return { tone: cat, tag: CAT_NAME[cat], en: CAT_EN[cat], name, sub: v.line, big: secs1(v.hold), unit: '秒停表', frac: 1 - v.hold / CARD_MS };
  }
  if (v.stage === 'ended') {
    return { tone: 'ended', tag: '解除', en: 'ENDED', name, sub: `${v.end ? END_TEXT[v.end] : '解除'}${v.thr !== null ? ` · 过线 ${v.thr} 票` : ''}`, big: '—', unit: '', frac: null };
  }
  // 生效中
  const r: Read = { tone: cat, tag: CAT_NAME[cat], en: CAT_EN[cat], name, sub: v.line, big: '—', unit: '', frac: null };
  if (v.card === 'lock' && v.side) r.name = `${name} · ${sideName(v.side)}`;
  if (v.got !== null && v.need !== null) {
    r.big = `${v.got}/${v.need}`;
    r.unit = '票';
    r.frac = v.got / v.need;
  }
  if (v.left !== null && v.span) {
    // 限时挑战：票数在名字后面，右边是时间
    if (v.card === 'challenge') r.name = `${name} · ${v.got ?? 0}/${v.need ?? 0} 票`;
    r.big = secs1(v.left);
    r.unit = '秒';
    r.frac = v.left / v.span;
  }
  if (v.win !== null && v.winNeed) {
    r.big = `${v.win}/${v.winNeed}`;
    r.unit = `近 ${v.winSecs} 秒`;
    r.frac = Math.min(1, v.win / v.winNeed);
  }
  if (v.turn) {
    r.big = v.turn.fast ? '×2' : secs1(Math.max(0, v.turn.of - v.turn.ms));
    r.unit = v.turn.fast ? '钟走双倍' : '秒后双倍';
    r.frac = v.turn.fast ? 1 : Math.min(1, v.turn.ms / v.turn.of);
  }
  if ((v.card === 'raise' || v.card === 'lower') && v.thr !== null) {
    r.big = String(v.thr);
    r.unit = '票过线';
  }
  if (v.card === 'swap') {
    r.big = '⇄';
    r.unit = '到本题结束';
  }
  return r;
}

/** 流程键那一条上的随机事件模块。key = 主控台的 E 键帽（ActKey，在 console.tsx 里画，免得循环引用） */
export function EventModule({ s, children }: { s: State; children: ComponentChildren }) {
  const v = eventView(s);
  const r = read(s, v);
  const fr = r.frac === null ? null : Math.max(0, Math.min(1, r.frac));
  return (
    <div class={`evm evm-${r.tone}`}>
      {children}
      <Glass class="evm-g">
        <i class="evm-stripe" aria-hidden="true" />
        <span class="evm-tag">
          <b>{r.tag}</b>
          <em>{r.en}</em>
        </span>
        <span class="evm-txt" title={r.sub}>
          <b>{r.name}</b>
          <span>{r.sub}</span>
        </span>
        <span class="evm-read">
          <b>{r.big}</b>
          {r.unit ? <em>{r.unit}</em> : null}
        </span>
        {fr === null ? null : <i class="evm-bar" style={{ '--p': fr } as Record<string, number>} aria-hidden="true" />}
      </Glass>
    </div>
  );
}

/* ------------------------------------------------------------------ 参数表里的「随机事件」 */

type EvNum =
  | 'lockVotes'
  | 'lockMinSeconds'
  | 'meleeSeconds'
  | 'platWindow'
  | 'platGap'
  | 'doubleSeconds'
  | 'challengeSeconds'
  | 'challengeVotes'
  | 'challengeDelta'
  | 'aidSeconds'
  | 'aidBelow'
  | 'lowerDelta'
  | 'freezeSeconds';

/** 表单：频率按百分数填；每张卡一个开关，开着的卡下面是它的数 */
export interface EvDraft {
  on: boolean;
  chance: string;
  after: string;
  before: string;
  cards: EventCard[];
  n: Record<EvNum, string>;
}

const NUMS: EvNum[] = [
  'lockVotes',
  'lockMinSeconds',
  'meleeSeconds',
  'platWindow',
  'platGap',
  'doubleSeconds',
  'challengeSeconds',
  'challengeVotes',
  'challengeDelta',
  'aidSeconds',
  'aidBelow',
  'lowerDelta',
  'freezeSeconds',
];
/** 只能填整数的格子（票数）；其余是秒，可以带小数 */
const INTS: ReadonlySet<EvNum> = new Set(['lockVotes', 'challengeVotes', 'challengeDelta', 'lowerDelta']);

export function evToDraft(p: Params): EvDraft {
  const e = eventParams(p);
  const n = {} as Record<EvNum, string>;
  for (const k of NUMS) n[k] = String(e[k]);
  return { on: e.on, chance: String(Math.round(e.chance * 1000) / 10), after: String(e.after), before: String(e.before), cards: [...e.cards], n };
}

/** 表单 → 参数里的 events。填得不对的格子用 flag 记下（ev.chance、ev.lockVotes……）；关着的时候只记数、不校验 */
export function evFromDraft(d: EvDraft, flag: (k: `ev.${string}`) => void): EventParams {
  const num = (x: string, int: boolean) => {
    const v = x.trim().replace(/[%％]$/, '');
    return (int ? /^\d+$/ : /^\d+(\.\d+)?$/).test(v) ? Number(v) : null;
  };
  const chance = num(d.chance, false);
  const after = num(d.after, false);
  const before = num(d.before, false);
  const D = eventParams({} as Params);
  // 键的顺序和默认值一样（入场页拿 JSON 比较「改没改」）
  const out: EventParams = { ...D, on: d.on, cards: EVENT_CARDS.filter((c) => d.cards.includes(c)) };
  if (d.on) {
    if (chance === null || chance > 100) flag('ev.chance');
    if (after === null) flag('ev.after');
    if (before === null || (after !== null && before < after)) flag('ev.before');
  }
  out.chance = chance === null ? D.chance : Math.min(100, chance) / 100;
  out.after = after ?? D.after;
  out.before = before ?? D.before;
  for (const k of NUMS) {
    const v = num(d.n[k], INTS.has(k));
    if (v === null && d.on && cardOf(k).some((c) => d.cards.includes(c))) flag(`ev.${k}`);
    out[k] = v ?? D[k];
  }
  return out;
}

/** 这个数属于哪张卡（这张卡没开就不校验它的数） */
function cardOf(k: EvNum): EventCard[] {
  if (k.startsWith('lock')) return ['lock'];
  if (k.startsWith('melee')) return ['melee'];
  if (k.startsWith('plat')) return ['platinum'];
  if (k.startsWith('double')) return ['double'];
  if (k.startsWith('challenge')) return ['challenge'];
  if (k.startsWith('aid')) return ['aid'];
  if (k.startsWith('lower')) return ['lower'];
  return ['freeze'];
}

/** 每张卡开着时下面那一行：几段（段内不折行），每段是文字和数字格交替（字符串 = 字，EvNum 对象 = 一个格子） */
type Bit = string | { k: EvNum };
const CARD_ROW: Partial<Record<EventCard, Bit[][]>> = {
  lock: [['再拿', { k: 'lockVotes' }, '票才能换人'], ['发言方剩', { k: 'lockMinSeconds' }, '秒以上才会抽到']],
  melee: [['每次发言前', { k: 'meleeSeconds' }, '秒正常计时'], ['之后钟走双倍']],
  platinum: [['任意', { k: 'platWindow' }, '秒里拿到 1/3 就过线'], ['同一评委两票隔', { k: 'platGap' }, '秒']],
  double: [[{ k: 'doubleSeconds' }, '秒发言里每票算两张']],
  challenge: [[{ k: 'challengeSeconds' }, '秒里拿', { k: 'challengeVotes' }, '票'], ['成败过线 ±', { k: 'challengeDelta' }, '票']],
  aid: [['剩余时间少的一方 +', { k: 'aidSeconds' }, '秒'], ['少于', { k: 'aidBelow' }, '秒才会抽到']],
  lower: [['过线 −', { k: 'lowerDelta' }, '票，到本题过线']],
  freeze: [[{ k: 'freezeSeconds' }, '秒发言里引信不烧']],
};
const CARD_FIXED: Partial<Record<EventCard, string>> = {
  swap: '交换立场，到本题结束',
  raise: '过线改成超过总票数的 2/3',
  refill: '所有评委手里的票立刻回满',
};

export function EventsForm({
  d,
  set,
  bad,
  locked,
}: {
  d: EvDraft;
  set: (d: EvDraft) => void;
  bad: ReadonlySet<string>;
  locked?: boolean;
}) {
  const up = (x: Partial<EvDraft>) => set({ ...d, ...x });
  const box = (k: 'chance' | 'after' | 'before') => (
    <input
      class={`inp num evf-n ${bad.has(`ev.${k}`) ? 'bad' : ''}`}
      value={d[k]}
      disabled={locked}
      inputMode="decimal"
      onInput={(e) => up({ [k]: (e.target as HTMLInputElement).value })}
    />
  );
  const nbox = (k: EvNum) => (
    <input
      key={k}
      class={`inp num evf-n ${bad.has(`ev.${k}`) ? 'bad' : ''}`}
      value={d.n[k]}
      disabled={locked}
      inputMode={INTS.has(k) ? 'numeric' : 'decimal'}
      onInput={(e) => up({ n: { ...d.n, [k]: (e.target as HTMLInputElement).value } })}
    />
  );
  const toggle = (c: EventCard, on: boolean) => up({ cards: on ? EVENT_CARDS.filter((x) => x === c || d.cards.includes(x)) : d.cards.filter((x) => x !== c) });
  const nOn = d.cards.length;
  return (
    <div class={`pf-aud evf ${d.on ? 'is-on' : ''}`}>
      <div class="pf-aud-h">
        <Eng cn="随机事件" en="RANDOM EVENTS" />
        <select class="inp" value={d.on ? 'on' : 'off'} disabled={locked} onChange={(e) => up({ on: (e.target as HTMLSelectElement).value === 'on' })}>
          <option value="off">不开</option>
          <option value="on">开：随机出卡</option>
        </select>
      </div>
      {d.on ? (
        <>
          <div class="pf">
            <label class="pf-row">
              <span class="pf-l">每题机会</span>
              {box('chance')}
              <span class="pf-u">%（第 1 关不出）</span>
            </label>
            <div class="pf-row">
              <span class="pf-l">出现时刻</span>
              <span class="evf-range">
                发言 {box('after')} – {box('before')} 秒之间
              </span>
            </div>
          </div>
          <div class="evf-cards" role="group" aria-label="事件卡">
            {EVENT_CARDS.map((c) => {
              const info = CARD_INFO[c];
              const on = d.cards.includes(c);
              const row = CARD_ROW[c];
              return (
                <div key={c} class={`evf-card evf-${info.cat} ${on ? 'is-on' : ''}`}>
                  <label class="evf-h">
                    <input type="checkbox" checked={on} disabled={locked} onChange={(e) => toggle(c, (e.target as HTMLInputElement).checked)} />
                    <b>{info.name}</b>
                    {info.star ? <span class="evf-star" title="站主定的默认启用">★</span> : null}
                    <i class="evf-cat">{CAT_NAME[info.cat]}</i>
                    {info.bonus ? <span class="evf-bonus" title="奖励时间里主持人按 E 也能抽到">奖励时间可出</span> : null}
                  </label>
                  {on ? (
                    <div class="evf-row">
                      {row ? (
                        row.map((seg, j) => (
                          <span key={j} class="evf-seg">
                            {seg.map((b, i) => (typeof b === 'string' ? <span key={i}>{b}</span> : nbox(b.k)))}
                          </span>
                        ))
                      ) : (
                        <span>{CARD_FIXED[c]}</span>
                      )}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
          <p class="note pf-aud-note">
            开了 {nOn} 张。出过事件的下一题不出。出事件时先响 2 秒警报、再揭晓 6 秒，这 8 秒所有的钟都停（评委照常能投）。时间都按发言时间算（无人发言、暂停不算）。
            主持人随时可以按 E 手动出一张（第 1 关也行），警报时按 Esc 取消，揭晓后 Ctrl Z 撤销。
            {nOn === 0 ? ' 一张都没开：不会自动出。' : ''}
          </p>
        </>
      ) : null}
    </div>
  );
}
