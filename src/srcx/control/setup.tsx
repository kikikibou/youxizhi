/**
 * 赛前设置：参数表（spec §3，每一项都能改，默认值来自 DEFAULT_PARAMS）、题库（§8，一行一题，可带立场字）。
 * 新建房间和入场阶段（LOBBY）用同一张表：新建时交给 newDoc / createRemoteRoom，入场阶段改完按「应用」发 setParams / setPoolText。
 */

import type { ComponentChildren } from 'preact';
import { useMemo } from 'preact/hooks';
import { audienceNeeds, checkParams, DEFAULT_PARAMS, threshold, topicThreshold, type AudienceScope, type Params, type State } from '../engine/index.ts';
import { parseTopics, type Stances } from '../room/doc.ts';
import { parseClock, secondsText } from './keys.ts';
import { Eng, Lamp, Panel } from './ui.tsx';

type NumKey = Exclude<keyof Params, 'judgePanel' | 'judgingMode' | 'audienceVotes' | 'audienceRatios' | 'audienceMinReady' | 'audienceScope'>;
/** 观众投票（方案第 11 节）的表单：比例按百分数填，一张一格 */
export interface AudDraft {
  on: boolean;
  votes: string;
  ratios: string[];
  min: string;
  scope: AudienceScope;
}
export type Draft = Record<NumKey, string> & { judgePanel: Params['judgePanel']; aud: AudDraft };
/** 表单里填得不对的格子：参数名，或者观众投票的 aud.votes / aud.min / aud.r0、aud.r1…… */
type BadKey = NumKey | `aud.${string}`;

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

export const SCOPE_NAME: Record<AudienceScope, string> = {
  both: '和评委票一样（默认）',
  fuse: '只续引信',
  cross: '只帮过线',
};

const pct = (r: number) => String(Math.round(r * 1000) / 10);

export function toDraft(p: Params): Draft {
  const d = { judgePanel: p.judgePanel } as Draft;
  for (const f of FIELDS) d[f.k] = f.kind === 'clock' ? secondsText(p[f.k]) : String(p[f.k]);
  const votes = p.audienceVotes ?? DEFAULT_PARAMS.audienceVotes;
  d.aud = {
    on: p.judgingMode === 'judges_plus_audience',
    votes: String(votes),
    ratios: (p.audienceRatios ?? DEFAULT_PARAMS.audienceRatios).slice(0, votes).map(pct),
    min: String(p.audienceMinReady ?? DEFAULT_PARAMS.audienceMinReady),
    scope: p.audienceScope ?? DEFAULT_PARAMS.audienceScope,
  };
  return d;
}

export const defaultDraft = () => toDraft(DEFAULT_PARAMS);

/** 观众票张数改了：比例格子跟着加减。新加的接在最后一格后面，每张高 20%（到 100% 为止） */
export function resizeRatios(ratios: string[], n: number): string[] {
  const out = ratios.slice(0, n);
  while (out.length < n) {
    const last = Number(out[out.length - 1] ?? 0);
    out.push(String(Math.min(100, (Number.isFinite(last) ? last : 0) + 20)));
  }
  return out;
}

/** 表单 → 参数。填得不对的格子记在 bad 里。 */
export function fromDraft(d: Draft): { params: Params | null; bad: Set<BadKey> } {
  const bad = new Set<BadKey>();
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
  // 观众投票：关着的时候也照样记下表单里的数（再打开时还在），但不校验
  const a = d.aud;
  p.judgingMode = a.on ? 'judges_plus_audience' : 'judges_only';
  p.audienceScope = a.scope;
  const votes = /^\d+$/.test(a.votes.trim()) ? Number(a.votes.trim()) : null;
  const min = /^\d+$/.test(a.min.trim()) ? Number(a.min.trim()) : null;
  const ratios = a.ratios.map((r) => {
    const t = r.trim().replace(/[%％]$/, '');
    return /^\d+(\.\d+)?$/.test(t) ? Number(t) / 100 : null;
  });
  if (a.on) {
    if (votes === null || votes < 1 || votes > 9) bad.add('aud.votes');
    if (min === null || min < 1) bad.add('aud.min');
    ratios.forEach((r, i) => {
      if (r === null || r <= 0 || r > 1) bad.add(`aud.r${i}`);
    });
  }
  p.audienceVotes = votes ?? DEFAULT_PARAMS.audienceVotes;
  p.audienceMinReady = min ?? DEFAULT_PARAMS.audienceMinReady;
  p.audienceRatios = ratios.map((r, i) => r ?? DEFAULT_PARAMS.audienceRatios[i] ?? 1);
  return { params: bad.size ? null : p, bad };
}

export function sameParams(a: Params, b: Params): boolean {
  return (Object.keys(a) as (keyof Params)[]).every((k) => JSON.stringify(a[k]) === JSON.stringify(b[k]));
}
/** 题库（引擎里的 pool + 立场字）→ 文本，入场阶段把表单填回去用 */
export function poolText(s: State, stances: Stances): string {
  return s.pool.map((t) => (stances[t.id] ? `${t.text}｜${stances[t.id][0]}｜${stances[t.id][1]}` : t.text)).join('\n');
}

/* ------------------------------------------------------------------ 参数表 */

export function ParamsPanel({
  draft,
  setDraft,
  locked,
  foot,
  mode,
}: {
  draft: Draft;
  setDraft: (d: Draft) => void;
  locked?: boolean;
  foot?: ComponentChildren;
  /** 单机房间不能开观众投票（观众要连服务器） */
  mode?: 'local' | 'remote';
}) {
  const { params, bad } = useMemo(() => fromDraft(draft), [draft]);
  const check = params ? checkParams(params) : null;
  const a = draft.aud;
  const setAud = (x: Partial<AudDraft>) => setDraft({ ...draft, aud: { ...a, ...x } });
  const audLocked = locked || mode === 'local';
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

      <div class={`pf-aud ${a.on && mode !== 'local' ? 'is-on' : ''}`}>
        <div class="pf-aud-h">
          <Eng cn="观众投票" en="AUDIENCE" />
          <select
            class="inp"
            value={a.on && mode !== 'local' ? 'on' : 'off'}
            disabled={audLocked}
            onChange={(e) => setAud({ on: (e.target as HTMLSelectElement).value === 'on' })}
          >
            <option value="off">不开：只有评委投票</option>
            <option value="on">开：评委 + 观众扫码投票</option>
          </select>
        </div>
        {mode === 'local' ? (
          <p class="note pf-aud-note">单机房间不能开观众投票：观众的手机要连房间服务器。要开请新建联网房间。</p>
        ) : a.on ? (
          <>
            <div class="pf">
              <label class="pf-row">
                <span class="pf-l">观众票</span>
                <input
                  class={`inp num ${bad.has('aud.votes') ? 'bad' : ''}`}
                  value={a.votes}
                  disabled={locked}
                  inputMode="numeric"
                  onInput={(e) => {
                    const v = (e.target as HTMLInputElement).value;
                    const n = Number(v);
                    setAud({ votes: v, ratios: /^\d+$/.test(v.trim()) && n >= 1 && n <= 9 ? resizeRatios(a.ratios, n) : a.ratios });
                  }}
                />
                <span class="pf-u">张（每道题，1–9）</span>
              </label>
              <div class="pf-row pf-ratios">
                <span class="pf-l">每张的比例</span>
                <span class="pf-rs">
                  {a.ratios.map((r, i) => (
                    <label key={i} class="pf-r">
                      <span class="pf-rk">{i + 1}</span>
                      <input
                        class={`inp num ${bad.has(`aud.r${i}`) ? 'bad' : ''}`}
                        value={r}
                        disabled={locked}
                        inputMode="decimal"
                        onInput={(e) => setAud({ ratios: a.ratios.map((x, j) => (j === i ? (e.target as HTMLInputElement).value : x)) })}
                      />
                      <span class="pf-u">%</span>
                    </label>
                  ))}
                </span>
              </div>
              <label class="pf-row">
                <span class="pf-l">最少人数</span>
                <input
                  class={`inp num ${bad.has('aud.min') ? 'bad' : ''}`}
                  value={a.min}
                  disabled={locked}
                  inputMode="numeric"
                  onInput={(e) => setAud({ min: (e.target as HTMLInputElement).value })}
                />
                <span class="pf-u">人（准备的人少于这个数，这道题不开观众票）</span>
              </label>
              <label class="pf-row">
                <span class="pf-l">观众票算在</span>
                <select class="inp" value={a.scope} disabled={locked} onChange={(e) => setAud({ scope: (e.target as HTMLSelectElement).value as AudienceScope })}>
                  {(Object.keys(SCOPE_NAME) as AudienceScope[]).map((k) => (
                    <option key={k} value={k}>
                      {SCOPE_NAME[k]}
                    </option>
                  ))}
                </select>
                <span class="pf-u" />
              </label>
            </div>
            <p class="note pf-aud-note">
              观众每道题开始前按「准备投票」，没按的不算进比例；每人每题投 1 次。第 k 张观众票 = 准备的人里投了的到第 k 格的比例。
              {a.scope === 'both' ? '和评委的一票一样：闯关时推票数过线，奖励时间里续一格引信。' : a.scope === 'fuse' ? '只在奖励时间里续引信，不帮过线。' : '只在闯关阶段（含读秒）算进票数，过线以后不再计。'}
            </p>
          </>
        ) : null}
      </div>

      <div class="pf-derived">
        {params ? (
          <>
            <span>
              过线 <b>{threshold(params)}</b> 票
              {params.judgingMode === 'judges_plus_audience' && mode !== 'local' && params.audienceScope !== 'fuse' ? (
                <>
                  ，开了观众票的题 <b>{topicThreshold(params, true)}</b> 票（评委 {params.judgeCount * params.maxVotes} + 观众 {params.audienceVotes} 一起算过半）
                </>
              ) : null}
            </span>
            {params.judgingMode === 'judges_plus_audience' && mode !== 'local' ? (
              <span>
                比如 20 人准备：第 1–{params.audienceVotes} 张分别要 <b>{audienceNeeds(params, 20).join(' / ')}</b> 人投
              </span>
            ) : null}
            <span>
              单题奖励最长 <b>{params.maxCells * params.cellSeconds}</b> 秒
            </span>
            <span>
              最长发言总时长约 <b>{Math.round(upperBound(params) / 60)}</b> 分钟
            </span>
          </>
        ) : null}
      </div>
      <CheckLine bad={bad.size > 0} check={mode === 'local' && params ? checkParams({ ...params, judgingMode: 'judges_only' }) : check} />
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
