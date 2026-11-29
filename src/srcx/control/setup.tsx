/**
 * 赛前设置：参数表（spec §3，每一项都能改，默认值来自 DEFAULT_PARAMS）、题库（§8，一行一题，可带立场字）。
 * 新建房间和入场阶段（LOBBY）用同一张表：新建时交给 newDoc / createRemoteRoom，入场阶段改完按「应用」发 setParams / setPoolText。
 */

import type { ComponentChildren } from 'preact';
import { useMemo } from 'preact/hooks';
import { checkParams, DEFAULT_PARAMS, threshold, type Params, type State } from '../engine/index.ts';
import { parseTopics, type Stances } from '../room/doc.ts';
import { parseClock, secondsText } from './keys.ts';
import { Eng, Lamp, Panel } from './ui.tsx';

type NumKey = Exclude<keyof Params, 'judgePanel' | 'judgingMode'>;
export type Draft = Record<NumKey, string> & { judgePanel: Params['judgePanel'] };

const FIELDS: { k: NumKey; cn: string; unit: string; kind: 'clock' | 'int' | 'num' }[] = [
  { k: 'initialTime', cn: '每方时间', unit: '分:秒', kind: 'clock' },
  { k: 'targetLevels', cn: '目标关数', unit: '关', kind: 'int' },
  { k: 'judgeCount', cn: '评委人数', unit: '位（3–9）', kind: 'int' },
  { k: 'maxVotes', cn: '每人票数', unit: '票', kind: 'int' },
  { k: 'cellSeconds', cn: '每格秒数', unit: '秒', kind: 'num' },
  { k: 'maxCells', cn: '引信上限', unit: '格（含起步）', kind: 'int' },
  { k: 'rechargeSeconds', cn: '回票间隔', unit: '秒', kind: 'num' },
  { k: 'healRate', cn: '时间回复倍率', unit: '× 每秒', kind: 'num' },
  { k: 'skipsPerSide', cn: '每方跳题', unit: '次', kind: 'int' },
  { k: 'graceSeconds', cn: '归零读秒', unit: '秒（0 = 关）', kind: 'num' },
  { k: 'lowTimeSeconds', cn: '告急阈值', unit: '秒', kind: 'num' },
];

export function toDraft(p: Params): Draft {
  const d = { judgePanel: p.judgePanel } as Draft;
  for (const f of FIELDS) d[f.k] = f.kind === 'clock' ? secondsText(p[f.k]) : String(p[f.k]);
  return d;
}

export const defaultDraft = () => toDraft(DEFAULT_PARAMS);

/** 表单 → 参数。填得不对的格子记在 bad 里。 */
export function fromDraft(d: Draft): { params: Params | null; bad: Set<NumKey> } {
  const bad = new Set<NumKey>();
  const p: Params = { ...DEFAULT_PARAMS, judgePanel: d.judgePanel };
  for (const f of FIELDS) {
    const raw = d[f.k].trim();
    let v: number | null = null;
    if (f.kind === 'clock') {
      const ms = parseClock(raw);
      v = ms === null ? null : ms / 1000;
    } else if (f.kind === 'int') v = /^\d+$/.test(raw) ? Number(raw) : null;
    else v = /^\d+(\.\d+)?$/.test(raw) ? Number(raw) : null;
    if (v === null) bad.add(f.k);
    else p[f.k] = v;
  }
  return { params: bad.size ? null : p, bad };
}

export function sameParams(a: Params, b: Params): boolean {
  return (Object.keys(a) as (keyof Params)[]).every((k) => a[k] === b[k]);
}

/** 题库（引擎里的 pool + 立场字）→ 文本，入场阶段把表单填回去用 */
export function poolText(s: State, stances: Stances): string {
  return s.pool.map((t) => (stances[t.id] ? `${t.text}｜${stances[t.id][0]}｜${stances[t.id][1]}` : t.text)).join('\n');
}

/* ------------------------------------------------------------------ 参数表 */

export function ParamsPanel({ draft, setDraft, locked, foot }: { draft: Draft; setDraft: (d: Draft) => void; locked?: boolean; foot?: ComponentChildren }) {
  const { params, bad } = useMemo(() => fromDraft(draft), [draft]);
  const check = params ? checkParams(params) : null;
  return (
    <Panel class="sp sp-params" label={<Eng cn="参数" en="PARAMETERS · §3" />}>
      <div class="pf">
        {FIELDS.map((f) => (
          <label key={f.k} class="pf-row">
            <span class="pf-l">{f.cn}</span>
            <input
              class={`inp num ${bad.has(f.k) ? 'bad' : ''}`}
              value={draft[f.k]}
              disabled={locked}
              inputMode={f.kind === 'int' ? 'numeric' : 'decimal'}
              onInput={(e) => setDraft({ ...draft, [f.k]: (e.target as HTMLInputElement).value })}
            />
            <span class="pf-u">{f.unit}</span>
          </label>
        ))}
        <label class="pf-row">
          <span class="pf-l">大屏评委面板</span>
          <select class="inp" value={draft.judgePanel} disabled={locked} onChange={(e) => setDraft({ ...draft, judgePanel: (e.target as HTMLSelectElement).value as Params['judgePanel'] })}>
            <option value="named">实名：头像、名字和票位</option>
            <option value="anonymous">匿名：只有票位</option>
            <option value="hidden">不显示</option>
          </select>
          <span class="pf-u" />
        </label>
      </div>
      <div class="pf-derived">
        {params ? (
          <>
            <span>
              过线 <b>{threshold(params)}</b> 票
            </span>
            <span>
              单题奖励最长 <b>{params.maxCells * params.cellSeconds}</b> 秒
            </span>
            <span>
              最长发言总时长约 <b>{Math.round(upperBound(params) / 60)}</b> 分钟
            </span>
          </>
        ) : null}
      </div>
      <CheckLine bad={bad.size > 0} check={check} />
      {foot}
    </Panel>
  );
}

/** §3 时长上界（秒）：2 × 初始时间 + (目标 − 1) × B × 回血 + 目标 × B */
export function upperBound(p: Params): number {
  const B = p.maxCells * p.cellSeconds;
  return 2 * p.initialTime + (p.targetLevels - 1) * B * p.healRate + p.targetLevels * B;
}

function CheckLine({ bad, check }: { bad: boolean; check: ReturnType<typeof checkParams> | null }) {
  if (bad || !check) {
    return (
      <div class="chk">
        <Lamp tone="red" on>
          拒绝
        </Lamp>
        <span>有格子填得不对：数字要是非负数，每方时间写成 分:秒（比如 12:00）</span>
      </div>
    );
  }
  if (!check.ok) {
    return (
      <div class="chk">
        <Lamp tone="red" on>
          拒绝
        </Lamp>
        <span>{check.message}</span>
      </div>
    );
  }
  if (check.warnings.length) {
    return (
      <div class="chk">
        <Lamp tone="amber" on>
          注意
        </Lamp>
        <span>{check.warnings.join('；')}。仍然可以建房。</span>
      </div>
    );
  }
  return (
    <div class="chk">
      <Lamp tone="green" on>
        可用
      </Lamp>
      <span>参数检查通过</span>
    </div>
  );
}

/** 参数能不能用来建房（拒绝时返回原因） */
export function draftError(d: Draft): string | null {
  const { params } = fromDraft(d);
  if (!params) return '参数有格子填得不对';
  const c = checkParams(params);
  return c.ok ? null : c.message;
}

/* ------------------------------------------------------------------ 题库 */

export function TopicsPanel({ text, setText, locked, foot }: { text: string; setText: (t: string) => void; locked?: boolean; foot?: ComponentChildren }) {
  const parsed = useMemo(() => parseTopics(text), [text]);
  const withStance = Object.keys(parsed.stances).length;
  return (
    <Panel class="sp sp-topics" label={<Eng cn="题库" en="TOPICS · §8" />}>
      <textarea
        class="inp tb"
        rows={12}
        value={text}
        disabled={locked}
        spellcheck={false}
        placeholder={'一行一道题。\n可以写成「辩题｜正方立场｜反方立场」，大屏会显示立场字。\n\n例：\nAI 时代，学一门外语还有没有必要｜有必要｜没必要'}
        onInput={(e) => setText((e.target as HTMLTextAreaElement).value)}
      />
      <div class="tb-count">
        <span>
          已识别 <b>{parsed.topics.length}</b> 题
        </span>
        <span>
          其中 <b>{withStance}</b> 题带立场字
        </span>
        {parsed.topics.length === 0 ? <span class="tb-warn">题库是空的：开赛后每题都要手动输入</span> : null}
      </div>
      {foot}
    </Panel>
  );
}
