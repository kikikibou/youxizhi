/**
 * 主控台上的观众选题（站主 2026-12-03，方案第 12.1 节）。
 * - PickGlass：限时三选一进行中，辩题屏换成三道备选：每道几票、谁领先；下面一行倒计时、几人投了。Enter 截止，R 换一组。
 * - PicksCard：待审的投稿（通过 / 下一题用它 / 不通过）、审过的、点赞榜（前 10 道，带这会儿的抽中概率）。
 *   入场页和「观众选题」对话框里用。
 * - PicksKey：比赛中辩题区的一个键，亮琥珀 = 有待审的投稿，按了打开对话框。
 * 票数、赞数、投稿只有服务器知道（net.aud.pick、net.likes、net.subs）；备选和倒计时看引擎状态。
 */

import { likeWeights, type State } from '../engine/index.ts';
import type { RoomDoc } from '../room/doc.ts';
import type { Submission } from '../shared/protocol.ts';
import { RemoteHost } from '../transport/remote.ts';
import type { Ctl } from './ctl.ts';
import { clip, wallTime } from './text.ts';
import { Digits, Eng, Glass, Key, Lamp, Panel, type Tone } from './ui.tsx';

const ABC = 'ABC';

/** 三选一这一轮每道的票数：定了以后用引擎记下的，之前用服务器的实况 */
function pickCounts(s: State, ctl: Ctl): number[] {
  const pk = s.pick!;
  if (pk.tally) return pk.tally;
  const live = ctl.host.net?.aud?.pick;
  return pk.cands.map((t) => (live && live.round === pk.round ? (live.counts[t.id] ?? 0) : 0));
}

/** 辩题屏的位置：三道备选和票数（抽题阶段、三选一还没定的时候） */
export function PickGlass({ s, ctl, doc }: { s: State; ctl: Ctl; doc: RoomDoc }) {
  const pk = s.pick!;
  const counts = pickCounts(s, ctl);
  const total = Math.max(1, counts.reduce((a, b) => a + b, 0));
  const max = Math.max(...counts);
  return (
    <Glass class="tp-glass pk-glass">
      <div class="pk-rows">
        {pk.cands.map((t, i) => {
          const n = counts[i] ?? 0;
          const st = doc.stances[t.id];
          return (
            <div key={t.id} class={`pk-row ${n > 0 && n === max ? 'is-lead' : ''}`}>
              <span class="pk-k">{ABC[i]}</span>
              <span class="pk-t" title={t.text + (st ? `（${st[0]} / ${st[1]}）` : '')}>
                {t.text}
                {t.audience ? <em class="pk-aud">观众题</em> : null}
              </span>
              <span class="pk-bar">
                <i style={{ transform: `scaleX(${(n / total).toFixed(4)})` }} />
              </span>
              <b class="pk-n">{n}</b>
            </div>
          );
        })}
      </div>
    </Glass>
  );
}

/** 辩题屏下面那一行（三选一时代替立场字）：倒计时、几人投了 */
export function PickLine({ s, ctl }: { s: State; ctl: Ctl }) {
  const pk = s.pick!;
  const live = ctl.host.net?.aud?.pick;
  const voters = live && live.round === pk.round ? live.voters : 0;
  const secs = Math.max(0, Math.ceil(pk.left / 1000 - 1e-6));
  return (
    <div class="tp-st pk-line">
      <Lamp tone={pk.closed ? 'white' : secs <= 5 ? 'red' : 'amber'} on blink={!pk.closed && secs <= 5 && !s.paused}>
        {pk.closed ? '截止' : s.paused ? '暂停' : '投票中'}
      </Lamp>
      <Glass class="pk-clock">
        <Digits text={String(secs).padStart(2, '0')} />
      </Glass>
      <span>
        第 <b>{pk.round}</b> 轮 · <b>{voters}</b> 人投了 · 共 {pk.secs} 秒
      </span>
    </div>
  );
}

const SUB_TONE: Record<Submission['status'], [Tone | null, string]> = {
  pending: ['amber', '待审'],
  approved: ['green', '已进题库'],
  next: ['green', '下一题用'],
  rejected: [null, '没通过'],
};

/** 待审的投稿 + 审过的 + 点赞榜。bare = 放在对话框里（对话框自己有标题，不再刻名字、不要螺丝） */
export function PicksCard({ ctl, s, bare = false }: { ctl: Ctl; s: State; bare?: boolean }) {
  const net = ctl.host.net;
  const p = s.params;
  if (!net || (!p.topicLikes && !p.topicSubmit && !p.topicPick)) return null;
  const host = ctl.host instanceof RemoteHost ? ctl.host : null;
  const subs = net.subs ?? [];
  const pending = subs.filter((x) => x.status === 'pending');
  const done = subs.filter((x) => x.status !== 'pending');
  const likes = net.likes ?? {};
  const ended = s.phase === 'WON' || s.phase === 'LOST';

  const mod = async (sid: number, act: 'approve' | 'next' | 'reject', text: string) => {
    if (!host) return;
    const r = await host.moderate(sid, act);
    if (r.ok) ctl.msg('ok', act === 'reject' ? `没通过：${clip(text, 16)}` : act === 'next' ? `下一题用它：${clip(text, 16)}` : `进题库了：${clip(text, 16)}`);
    else ctl.msg('reject', r.message ?? '没成功');
  };

  // 点赞榜：赞最多的 10 道，这会儿的抽中概率（按权重）
  const w = likeWeights(p, s.pool, likes);
  const W = w.reduce((a, b) => a + b, 0) || 1;
  const board = s.pool
    .map((t, i) => ({ t, n: likes[t.id] ?? 0, pr: w[i] / W }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n)
    .slice(0, 10);
  const totalLikes = Object.values(likes).reduce((a, b) => a + b, 0);

  return (
    <Panel class={`sp sp-picks ${bare ? 'is-bare' : ''}`} screws={!bare} label={bare ? undefined : <Eng cn="观众选题" en="TOPIC PICKS" />}>
      {p.topicSubmit ? (
        <section class="pq">
          <div class="pq-h">
            <Lamp tone="amber" on={pending.length > 0}>
              待审 {pending.length}
            </Lamp>
            <span class="note">通过 = 进题库（大屏标「观众题」）；下一题用它 = 下一次抽题直接是它，抽题阶段按就马上换上（可以撤销）。没审过的不会上大屏。</span>
          </div>
          {pending.length ? (
            <ul class="pq-list">
              {pending.map((x) => (
                <li key={x.sid} class="pq-i">
                  <div class="pq-t">
                    <b>{x.text}</b>
                    <small>
                      {x.pro || x.con ? `正方 ${x.pro || '—'} · 反方 ${x.con || '—'} · ` : ''}
                      {wallTime(x.t)}
                    </small>
                  </div>
                  <div class="pq-k">
                    <Key size="s" locked={ctl.locked || ended} onPress={() => void mod(x.sid, 'approve', x.text)}>
                      通过
                    </Key>
                    <Key size="s" locked={ctl.locked || ended} onPress={() => void mod(x.sid, 'next', x.text)}>
                      下一题用它
                    </Key>
                    <Key size="s" locked={ctl.locked} onPress={() => void mod(x.sid, 'reject', x.text)}>
                      不通过
                    </Key>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p class="note pq-empty">还没有待审的投稿。观众页上「投稿」那一页写了题，会先出现在这里。</p>
          )}
          {done.length ? (
            <details class="pq-done">
              <summary>审过的 {done.length} 条</summary>
              <ul class="pq-list">
                {done.map((x) => {
                  const [tone, text] = SUB_TONE[x.status];
                  return (
                    <li key={x.sid} class={`pq-i is-${x.status}`}>
                      <Lamp tone={tone ?? 'white'} on={!!tone}>
                        {text}
                      </Lamp>
                      <div class="pq-t">
                        <b>{x.text}</b>
                        {x.status === 'rejected' ? (
                          <Key size="s" locked={ctl.locked || ended} onPress={() => void mod(x.sid, 'approve', x.text)}>
                            改成通过
                          </Key>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </details>
          ) : null}
        </section>
      ) : null}
      {p.topicLikes ? (
        <section class="pl">
          <div class="pq-h">
            <span class="pl-t">点赞榜</span>
            <span class="note">
              一共 {totalLikes} 个赞 · 每人最多同时点 {p.likesPerPerson} 道 · 赞最多的那道抽中权重是没赞的 {p.likeBoost} 倍
            </span>
          </div>
          {board.length ? (
            <ol class="pl-list">
              {board.map((x, i) => (
                <li key={x.t.id} class="pl-i">
                  <span class="pl-r">{i + 1}</span>
                  <span class="pl-tx">
                    {x.t.text}
                    {x.t.audience ? <em class="pk-aud">观众题</em> : null}
                  </span>
                  <b class="pl-n">{x.n}</b>
                  <span class="pl-p">{(x.pr * 100).toFixed(1)}%</span>
                </li>
              ))}
            </ol>
          ) : (
            <p class="note pq-empty">还没人点赞：抽题等概率。</p>
          )}
        </section>
      ) : null}
      {p.topicPick ? (
        <p class="note pl-foot">
          限时三选一：每次抽题先抽 3 道，观众投 {p.pickSeconds} 秒（跳题以后 {p.pickSeconds / 2} 秒）。Enter 提前截止，R 换一组；平票在平票的几道里抽，没人投就随机。
        </p>
      ) : null}
    </Panel>
  );
}

/** 比赛中辩题区右上角的小键：有待审的投稿时亮琥珀 */
export function PicksKey({ ctl, s }: { ctl: Ctl; s: State }) {
  const net = ctl.host.net;
  const p = s.params;
  if (!net || (!p.topicSubmit && !p.topicLikes)) return null;
  const pending = net.aud?.pending ?? (net.subs ?? []).filter((x) => x.status === 'pending').length;
  return (
    <Key size="s" class="pk-key" lit={pending > 0 ? 'amber' : false} onPress={() => ctl.open({ k: 'picks' })} title="观众投稿、点赞榜">
      {p.topicSubmit ? `投稿 · 待审 ${pending}` : '点赞榜'}
    </Key>
  );
}
