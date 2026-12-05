/**
 * 主控台上的观众投票（方案第 11 节）：观众链接和二维码、实况（准备几人、投了几人、给出几张、本题开没开）。
 * - AudienceCard：入场页和「房间 · 座位」对话框里，一整块。
 * - AudienceModule：比赛中评委那一排最右边，一小块。
 * 人数只有服务器知道（net.aud）；张数、开没开、过线票数看引擎状态。
 */

import { currentThreshold, type State } from '../engine/index.ts';
import type { AudienceLive } from '../shared/protocol.ts';
import { pageUrl } from '../transport/remote.ts';
import type { Ctl } from './ctl.ts';
import { Qr } from './net.tsx';
import { SCOPE_NAME } from './setup.tsx';
import { Dot, Eng, Key, Lamp, Panel } from './ui.tsx';
import { copyText } from './util.ts';

export function audienceLink(roomId: string, live: AudienceLive): string {
  return pageUrl('audience.html', { room: roomId, a: live.key });
}

/** 一行实况（入场页、模块共用） */
export function liveText(s: State, live: AudienceLive): string {
  const p = s.params;
  if (live.win === 'ready') {
    const next = s.phase === 'LOBBY' ? '第 1 道题' : '下一道题';
    return live.ready < p.audienceMinReady
      ? `${next}已准备 ${live.ready} 人（不到 ${p.audienceMinReady} 人不开观众票）`
      : `${next}已准备 ${live.ready} 人：第 1–${p.audienceVotes} 张分别要 ${live.needs.join(' / ')} 人投`;
  }
  if (live.win === 'closed') return `比赛结束 · 最后一题给出 ${live.awarded} 张观众票`;
  if (live.on === false) return `本题准备 ${live.ready} 人，不到 ${p.audienceMinReady} 人，没开观众票`;
  const need = live.needs[live.awarded];
  return (
    `本题准备 ${live.ready} 人 · 已投 ${live.voters} 人 · 给出 ${live.awarded} / ${p.audienceVotes} 张` +
    (need !== undefined ? ` · 第 ${live.awarded + 1} 张还差 ${Math.max(0, need - live.voters)} 人` : '')
  );
}

export function AudienceCard({ ctl, s }: { ctl: Ctl; s: State }) {
  const net = ctl.host.net;
  const live = net?.aud;
  if (!net || !live) return null;
  const p = s.params;
  const link = audienceLink(net.roomId, live);
  // 只开了观众选题、没开观众判决（方案第 12.1 节）：同一张卡，只讲选题
  if (live.feat && !live.feat.judge) return <AudienceTopicsCard ctl={ctl} s={s} live={live} link={link} />;
  const copy = async () => {
    const ok = await copyText(link);
    ctl.msg(ok ? 'ok' : 'reject', ok ? '已复制观众链接：可以发到观众群里' : '复制失败：浏览器不允许，请手动选中复制');
  };
  return (
    <Panel class="sp sp-aud" label={<Eng cn="观众投票" en="AUDIENCE" />}>
      <div class="au-c">
        <button type="button" class="st-qr au-c-qr" title="放大二维码" onClick={() => ctl.open({ k: 'audqr' })}>
          <Qr text={link} />
        </button>
        <div class="au-c-b">
          <p class="note">
            观众扫码进来（大屏在入场、抽题时也会显示这个二维码），每道题开始前按「准备投票」，题目开始后每人投 1 次。准备的人里投了的到 {p.audienceRatios.map((r) => `${Math.round(r * 100)}%`).join(' / ')}{' '}
            各得一张观众票，{SCOPE_NAME[p.audienceScope].replace('（默认）', '')}。
          </p>
          <div class="au-c-live">
            <Lamp tone={live.win === 'topic' ? (live.on === false ? 'white' : 'blue') : live.win === 'ready' ? 'amber' : 'white'} on>
              {live.win === 'topic' ? (live.on === false ? '本题没开' : '投票中') : live.win === 'ready' ? '准备中' : '结束'}
            </Lamp>
            <span>{liveText(s, live)}</span>
          </div>
          <div class="au-c-k">
            <Key size="s" onPress={copy}>
              复制观众链接
            </Key>
            <span class="au-c-on">
              <Dot tone={live.online ? 'green' : 'off'} />
              连着的观众手机 <b>{live.online}</b>
            </span>
          </div>
        </div>
      </div>
    </Panel>
  );
}

/** 只开了观众选题的观众卡：二维码、能做什么、连着几台 */
function AudienceTopicsCard({ ctl, s, live, link }: { ctl: Ctl; s: State; live: AudienceLive; link: string }) {
  const p = s.params;
  const copy = async () => {
    const ok = await copyText(link);
    ctl.msg(ok ? 'ok' : 'reject', ok ? '已复制观众链接：可以发到观众群里' : '复制失败：浏览器不允许，请手动选中复制');
  };
  const can = [p.topicLikes ? `给题库里的题点赞（每人 ${p.likesPerPerson} 道）` : '', p.topicPick ? `抽题时三选一（${p.pickSeconds} 秒）` : '', p.topicSubmit ? `投稿（每人 ${p.submitsPerPerson} 条，审过才进题库）` : '']
    .filter(Boolean)
    .join('、');
  return (
    <Panel class="sp sp-aud" label={<Eng cn="观众选题" en="AUDIENCE" />}>
      <div class="au-c">
        <button type="button" class="st-qr au-c-qr" title="放大二维码" onClick={() => ctl.open({ k: 'audqr' })}>
          <Qr text={link} />
        </button>
        <div class="au-c-b">
          <p class="note">观众扫码进来（大屏在入场、抽题时也会显示这个二维码）：{can}。这场没开观众判决，观众不投闯关的票。</p>
          <div class="au-c-k">
            <Key size="s" onPress={copy}>
              复制观众链接
            </Key>
            <span class="au-c-on">
              <Dot tone={live.online ? 'green' : 'off'} />
              连着的观众手机 <b>{live.online}</b>
            </span>
          </div>
        </div>
      </div>
    </Panel>
  );
}

/** 放大的观众二维码 */
export function AudienceQr({ ctl }: { ctl: Ctl }) {
  const net = ctl.host.net;
  const live = net?.aud;
  if (!net || !live) return <p>还没拿到观众链接。</p>;
  const link = audienceLink(net.roomId, live);
  return (
    <div class="qr-big">
      <Qr text={link} class="qr-l" />
      <p class="note qr-url">{link}</p>
      <p class="note">观众用微信扫码；微信里打不开时，复制链接到手机浏览器打开。这个链接可以发到观众群里。</p>
    </div>
  );
}

/** 比赛中评委那一排最右边：几张观众票亮了几张、准备 / 投了 */
export function AudienceModule({ ctl, s }: { ctl: Ctl; s: State }) {
  const live = ctl.host.net?.aud;
  // 只开了观众选题（没开观众判决）：评委那一排不放观众模块
  if (!live || (live.feat && !live.feat.judge)) return null;
  const p = s.params;
  const a = s.aud;
  const topic = s.phase === 'PLAY' || s.phase === 'BONUS';
  const counted = topic ? (a?.counted ?? 0) : 0;
  const awarded = topic ? (a?.awarded ?? 0) : 0;
  const need = live.needs[live.awarded];
  return (
    <div class={`jm au-m ${topic && a && !a.on ? 'is-off' : ''}`}>
      <button type="button" class="au-m-h" title="观众二维码" onClick={() => ctl.open({ k: 'audqr' })}>
        <span class="jm-name">观众</span>
        <small>{topic ? (a?.on === false ? '本题没开' : `过线 ${currentThreshold(s)}`) : '准备中'}</small>
      </button>
      <div class="jm-slots au-m-slots" aria-label={`观众票 ${counted} / ${p.audienceVotes}`}>
        {Array.from({ length: p.audienceVotes }, (_, i) => (
          <span key={i} class={`js ${i < counted ? 'is-on' : i < awarded ? 'is-lost' : ''}`} title={`第 ${i + 1} 张：${Math.round((p.audienceRatios[i] ?? 0) * 100)}%`} />
        ))}
        <span class="jm-count">
          <b>{counted}</b>/{p.audienceVotes}
        </span>
      </div>
      <div class="au-m-read">
        {topic ? (
          <>
            已投 <b>{live.win === 'topic' ? live.voters : 0}</b> / {a?.ready ?? live.ready}
          </>
        ) : (
          <>
            已准备 <b>{live.ready}</b> 人
          </>
        )}
      </div>
      <div class="jm-foot au-m-foot">
        {topic && a?.on && live.win === 'topic' ? (need !== undefined ? `第 ${live.awarded + 1} 张差 ${Math.max(0, need - live.voters)} 人` : '都给出了') : `在线 ${live.online}`}
      </div>
    </div>
  );
}
