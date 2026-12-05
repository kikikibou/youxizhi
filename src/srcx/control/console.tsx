/**
 * 比赛进行中的主控台（DRAW / PLAY / BONUS / CLEARED / WON / LOST）。
 * 版式和大屏一样左右对称：正方在左、反方在右，各自的键帽坐在自己的计时屏下面；中间是辩题，下面是票数 / 引信和评委。
 */

import type { ComponentChildren } from 'preact';
import {
  clockText,
  currentThreshold,
  fuseRemaining,
  graceRemaining,
  inGrace,
  isDown,
  isLowTime,
  lastCellWarning,
  alarming,
  eventsOn,
  type Side,
  type State,
} from '../engine/index.ts';
import type { RoomDoc } from '../room/doc.ts';
import type { Ctl } from './ctl.ts';
import { armId, available, hotkeyLabel, type Action } from './keys.ts';
import { primaryLabel, secs1, sideName, undoText } from './text.ts';
import { Digits, Dot, Eng, Glass, Key, Lamp, Panel, type Tone } from './ui.tsx';
import { AudienceModule } from './audience.tsx';
import { PickGlass, PickLine, PicksKey } from './topics.tsx';
import { EventModule } from './events.tsx';

/** 一个操作的键帽：印热键、按状态画亮 / 灰 / 上膛，按下去走 ctl.act（和热键同一条路） */
export function ActKey(p: {
  a: Action;
  s: State;
  ctl: Ctl;
  children: ComponentChildren;
  lit?: Tone | false;
  size?: 's' | 'm' | 'l';
  wide?: boolean;
  class?: string;
  hk?: string;
  title?: string;
}) {
  const id = armId(p.a);
  const flash = p.ctl.flashOf(id);
  return (
    <Key
      hk={p.hk ?? hotkeyLabel(p.a)}
      lit={flash ?? p.lit}
      off={!available(p.a, p.s, p.ctl.lastSpeaker)}
      armed={p.ctl.armed?.id === id}
      locked={p.ctl.locked}
      size={p.size}
      wide={p.wide}
      class={p.class}
      title={p.title}
      onPress={() => p.ctl.act(p.a)}
    >
      {p.children}
    </Key>
  );
}

export type LastMsg = { kind: string; text: string } | null;

export function MatchConsole({ s, doc, ctl, last }: { s: State; doc: RoomDoc; ctl: Ctl; last: LastMsg }) {
  return (
    <div class="mc">
      <div class="mc-row1">
        <SidePanel side="pro" s={s} doc={doc} ctl={ctl} />
        <TopicPanel s={s} doc={doc} ctl={ctl} />
        <SidePanel side="con" s={s} doc={doc} ctl={ctl} />
      </div>
      <VotePanel s={s} ctl={ctl} />
      <ControlStrip s={s} ctl={ctl} last={last} />
      <JudgePanel s={s} doc={doc} ctl={ctl} />
    </div>
  );
}

/* ------------------------------------------------------------------ 双方 */

function SidePanel({ side, s, doc, ctl }: { side: Side; s: State; doc: RoomDoc; ctl: Ctl }) {
  const st = s[side];
  const speaking = s.speaker === side;
  const down = isDown(s, side);
  const low = isLowTime(s, side);
  // 和大屏一致：剩余时间回复中是橙色，发言方最后 5 秒倒数是红色
  const healing = s.phase === 'BONUS' && s.speaker !== 'none' && s.speaker !== side && !s.paused && s.params.healRate > 0 && !down;
  const final = s.phase === 'PLAY' && speaking && !s.paused && st.remaining > 0 && st.remaining <= 5000;
  const keys = [
    <ActKey key="sp" a={{ kind: 'speaker', speaker: side }} s={s} ctl={ctl} lit={speaking ? 'white' : false} size="l" class="sd-speak">
      {side === 'pro' ? '正方发言' : '反方发言'}
    </ActKey>,
    <ActKey key="sk" a={{ kind: 'skip', side }} s={s} ctl={ctl} title="按两下确认">
      跳题
      <small>剩 {st.skipsLeft} 次</small>
    </ActKey>,
    <ActKey key="tm" a={{ kind: 'setTime', side }} s={s} ctl={ctl}>
      改时间
    </ActKey>,
  ];
  if (side === 'con') keys.reverse();
  return (
    <Panel class={`sd sd-${side} ${speaking ? 'is-speaking' : ''} ${down ? 'is-down' : ''}`}>
      <div class="sd-h">
        <span class="sd-id">
          <span class="sd-side">{sideName(side)}</span>
          <span class="eng-en">{side === 'pro' ? 'PRO' : 'CON'}</span>
          <span class="sd-name">{doc.roster[side].name}</span>
        </span>
        <span class="sd-lamps">
          <Lamp tone="white" on={speaking}>
            发言中
          </Lamp>
          <Lamp tone="red" on={down}>
            倒地
          </Lamp>
          <Lamp tone="amber" on={low}>
            告急
          </Lamp>
        </span>
      </div>
      <Glass class="sd-glass">
        <Digits
          text={clockText(st.remaining)}
          class={down ? 'is-standby' : healing ? 'is-heal' : final ? 'is-final' : ''}
        />
        {s.paused ? <span class="gl-tag">暂停 PAUSED</span> : null}
      </Glass>
      <div class="sd-k">{keys}</div>
    </Panel>
  );
}

/* ------------------------------------------------------------------ 辩题 */

function phaseHint(s: State): string {
  const target = s.params.targetLevels;
  switch (s.phase) {
    case 'DRAW':
      if (s.pick && !s.pick.winner) return s.pick.closed ? '截止了，正在定题…' : '观众在三选一：Enter 提前截止，R 换一组备选，I 手动输题';
      return s.topic ? '抽到新题。Enter 开始本题；不满意 R 重抽，或 I 手动输题' : '题库抽空了：按 I 手动输入一道题';
    case 'PLAY':
      if (inGrace(s)) return '双方都归零：读秒内过线进入奖励时间，否则挑战失败';
      if (s.speaker === 'none') return '无人发言，所有钟停着。A 正方 / L 反方';
      return '闯关中：数字键代投，过线自动进入奖励时间';
    case 'BONUS':
      return s.speaker === 'none' ? '奖励时间：无人发言，引信不烧。按 , 或 . 设发言方' : '奖励时间：发言方不扣时间，对方剩余时间回复；来票续格';
    case 'CLEARED': {
      const kind = s.lastClear?.forced ? '强制过关' : s.lastClear?.perfect ? '完美过关' : '过关';
      return s.clearedCount >= target ? `${kind}！这是最后一关，Enter 确认挑战成功` : `${kind}！Enter 进入下一题`;
    }
    case 'WON':
      return `挑战成功：过了 ${s.clearedCount} 关。记得导出日志`;
    case 'LOST':
      return '挑战失败。记得导出日志';
    default:
      return '';
  }
}

function TopicPanel({ s, doc, ctl }: { s: State; doc: RoomDoc; ctl: Ctl }) {
  const target = s.params.targetLevels;
  const level = Math.min(target, s.phase === 'CLEARED' || s.phase === 'WON' ? s.clearedCount : s.clearedCount + 1);
  const stance = s.topic ? doc.stances[s.topic.id] : undefined;
  // 观众选题（方案第 12.1 节）：三选一还没定的时候，辩题屏换成三道备选
  const picking = s.phase === 'DRAW' && !!s.pick && !s.pick.winner;
  const picksKey = !!ctl.host.net && (s.params.topicSubmit || s.params.topicLikes);
  return (
    <Panel class="tp">
      <div class="tp-h">
        <span class="lvl">
          <span class="lvl-cn">第</span>
          <Glass class="lvl-g">
            <Digits text={String(level)} />
          </Glass>
          <span class="lvl-of">/{target}</span>
          <span class="lvl-cn">关</span>
        </span>
        <span class="tp-meta">
          <span>
            已过 <b>{s.clearedCount}</b>
          </span>
          <span>
            题库剩 <b>{s.pool.length}</b>
          </span>
        </span>
        {picksKey ? <PicksKey ctl={ctl} s={s} /> : null}
      </div>
      {picking ? (
        <PickGlass s={s} ctl={ctl} doc={doc} />
      ) : (
        <Glass class="tp-glass">
          <div class={`tp-text ${s.topic ? '' : 'is-empty'}`}>{s.topic ? s.topic.text : '（还没有题）'}</div>
          {s.topic?.manual ? <span class="gl-tag">手动输入</span> : s.topic?.audience ? <span class="gl-tag">观众题</span> : null}
        </Glass>
      )}
      {picking ? (
        <PickLine s={s} ctl={ctl} />
      ) : (
      <div class="tp-st">
        {stance ? (
          <>
            <span>
              正方 <b>{stance[0] || '—'}</b>
            </span>
            <span>
              反方 <b>{stance[1] || '—'}</b>
            </span>
          </>
        ) : (
          <span class="tp-none">这道题没有立场字</span>
        )}
      </div>
      )}
      <div class="tp-hint">{phaseHint(s)}</div>
      <div class="tp-k">
        <ActKey a={{ kind: 'primary' }} s={s} ctl={ctl} size="l" lit={s.phase === 'CLEARED' ? 'orange' : false} class="tp-primary">
          {primaryLabel(s)}
        </ActKey>
        <ActKey a={{ kind: 'redraw' }} s={s} ctl={ctl}>
          重抽
        </ActKey>
        <ActKey a={{ kind: 'topic' }} s={s} ctl={ctl}>
          手动输题
        </ActKey>
      </div>
    </Panel>
  );
}

/* ------------------------------------------------------------------ 票数条 / 引信 */

type CellState = 'spare' | 'empty' | 'vote' | 'fuse' | 'burnt' | 'burning';

function cells(s: State): { st: CellState; frac?: number }[] {
  const n = s.params.maxCells;
  const th = currentThreshold(s);
  const out: { st: CellState; frac?: number }[] = [];
  const cellMs = s.params.cellSeconds * 1000;
  for (let i = 1; i <= n; i++) {
    if (s.phase === 'PLAY' || s.phase === 'LOST') out.push({ st: i <= s.voteCount ? 'vote' : i <= th ? 'empty' : 'spare' });
    else if (s.phase === 'BONUS') {
      const burnt = s.burned / cellMs;
      if (i <= Math.floor(burnt + 1e-9) && i <= s.totalCells) out.push({ st: 'burnt' });
      else if (i === Math.floor(burnt + 1e-9) + 1 && i <= s.totalCells) out.push({ st: 'burning', frac: burnt - (i - 1) });
      else if (i <= s.totalCells) out.push({ st: 'fuse' });
      else out.push({ st: 'empty' });
    } else if (s.phase === 'CLEARED' || s.phase === 'WON') {
      const used = s.totalCells || s.voteCount;
      out.push({ st: i <= used ? 'burnt' : i <= th ? 'empty' : 'spare' });
    } else out.push({ st: i <= th ? 'empty' : 'spare' });
  }
  return out;
}

function VotePanel({ s, ctl }: { s: State; ctl: Ctl }) {
  const th = currentThreshold(s);
  const bonus = s.phase === 'BONUS';
  // 过关之后：从奖励时间烧完的显示引信，从闯关强制过关的显示票数
  const fuseView = bonus || ((s.phase === 'CLEARED' || s.phase === 'WON') && s.totalCells > 0);
  const grace = inGrace(s);
  const graceLeft = graceRemaining(s);
  const last = lastCellWarning(s);
  const full = bonus && s.totalCells >= s.params.maxCells;
  const list = cells(s);
  const many = list.length > 40;
  return (
    <Panel class={`vt ${bonus ? 'is-bonus' : ''}`}>
      <div class="vt-read">
        {fuseView ? (
          <>
            <Eng cn="引信" en="FUSE" />
            <Glass class="vt-g">
              <Digits text={secs1(fuseRemaining(s)).padStart(5, ' ')} ghost="888.8" />
              <span class="vt-unit">秒</span>
            </Glass>
            <span class="vt-sub">
              <b>{s.totalCells}</b> / {s.params.maxCells} 格 · 每格 {s.params.cellSeconds} 秒
            </span>
          </>
        ) : (
          <>
            <Eng cn="票" en="VOTE" />
            <Glass class="vt-g">
              <Digits text={String(s.voteCount).padStart(2, '0')} />
              <span class="vt-unit">/ {th}</span>
            </Glass>
            <span class="vt-sub">过线 {th} 票 · 手动票 {s.manualCast}</span>
          </>
        )}
      </div>
      <div class={`vt-bar ${many ? 'is-many' : ''}`} style={{ '--n': list.length } as Record<string, number>}>
        {list.map((c, i) => (
          <span
            key={i}
            class={`vc vc-${c.st} ${last && c.st === 'burning' ? 'is-last' : ''} ${i + 1 === th && s.phase !== 'BONUS' ? 'is-th' : ''}`}
            style={c.st === 'burning' ? ({ '--f': c.frac } as Record<string, number>) : undefined}
          >
            {!many && (i === 0 || (i + 1) % 5 === 0) ? <em>{i + 1}</em> : null}
          </span>
        ))}
      </div>
      <div class="vt-side">
        <div class="vt-lamps">
          <Lamp tone="amber" on={bonus}>
            奖励时间
          </Lamp>
          <Lamp tone="red" on={last} blink>
            最后一格
          </Lamp>
          <Lamp tone="red" on={grace} blink>
            读秒 {graceLeft === null ? '—' : secs1(graceLeft)}
          </Lamp>
          <Lamp tone="amber" on={full}>
            已满
          </Lamp>
        </div>
        <div class="vt-k">
          <ActKey a={{ kind: 'manualVote' }} s={s} ctl={ctl} size="s">
            手动票
          </ActKey>
          <ActKey a={{ kind: 'reduce', seat: null }} s={s} ctl={ctl} size="s">
            减手动票
          </ActKey>
          <ActKey a={{ kind: 'forceClear' }} s={s} ctl={ctl} size="s" title="按两下确认">
            强制过关
          </ActKey>
        </div>
      </div>
    </Panel>
  );
}

/* ------------------------------------------------------------------ 流程键和提示 */

const MSG_LAMP: Record<string, { tone: Tone; cn: string }> = {
  reject: { tone: 'red', cn: '拒绝' },
  warn: { tone: 'amber', cn: '注意' },
  info: { tone: 'white', cn: '提示' },
  ok: { tone: 'green', cn: '完成' },
  armed: { tone: 'orange', cn: '确认' },
};

function ControlStrip({ s, ctl, last }: { s: State; ctl: Ctl; last: LastMsg }) {
  const undo = available({ kind: 'undo' }, s) ? undoText(s.undo) : null;
  return (
    <Panel class="cs">
      <div class="cs-k">
        <ActKey a={{ kind: 'swap' }} s={s} ctl={ctl} size="l" title="正方在说就换反方，反方在说就换正方；没人在说时，让上一位的对方开始">
          换人
        </ActKey>
        <ActKey a={{ kind: 'speaker', speaker: 'none' }} s={s} ctl={ctl} size="l" lit={s.phase === 'PLAY' || s.phase === 'BONUS' ? (s.speaker === 'none' ? 'white' : false) : false}>
          无人发言
        </ActKey>
        <ActKey a={{ kind: 'pause' }} s={s} ctl={ctl} size="l" lit={s.paused ? 'white' : false}>
          {s.paused ? '继续' : '暂停'}
        </ActKey>
        <ActKey a={{ kind: 'judgeCount' }} s={s} ctl={ctl}>
          评委人数
          <small>{s.params.judgeCount} 位</small>
        </ActKey>
      </div>
      <div class="cs-undo">
        <ActKey a={{ kind: 'undo' }} s={s} ctl={ctl}>
          撤销
        </ActKey>
        <span class="cs-undo-t">
          {undo ? (
            <>
              <span class="eng-en">UNDO</span> {undo}
            </>
          ) : (
            <span class="muted">没有可撤销的操作</span>
          )}
        </span>
      </div>
      {eventsOn(s) ? (
        <EventModule s={s}>
          <ActKey a={{ kind: 'event' }} s={s} ctl={ctl} size="s" lit={alarming(s) ? 'red' : false} title="出一张随机事件（警报响着时 Esc 取消）">
            随机事件
          </ActKey>
        </EventModule>
      ) : null}
      <Annunciator ctl={ctl} last={last} />
    </Panel>
  );
}

export function Annunciator({ ctl, last }: { ctl: Ctl; last: LastMsg }) {
  const m = last;
  const lamp = m ? MSG_LAMP[m.kind] : null;
  return (
    <div class={`ann ${m ? `ann-${m.kind}` : ''}`} role="status" aria-live="polite">
      <Lamp tone={lamp?.tone ?? 'white'} on={!!m} blink={m?.kind === 'armed'}>
        {lamp?.cn ?? '提示'}
      </Lamp>
      <span class="ann-t">{m ? m.text : ctl.locked ? '只读：操作权在另一台设备上' : '就绪'}</span>
    </div>
  );
}

/* ------------------------------------------------------------------ 评委 */

function JudgePanel({ s, doc, ctl }: { s: State; doc: RoomDoc; ctl: Ctl }) {
  const n = s.judges.length;
  const net = ctl.host.net;
  return (
    <Panel class="jg">
      <div class="jg-h">
        <Eng cn="评委" en="JUDGES" />
        <span class="note">
          数字键 1–{n} 代投，⇧ + 数字减票
          {net ? '' : '　·　单机模式：没有评委手机，票由主控代投'}
        </span>
      </div>
      <div class="jg-row" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))${net?.aud?.feat?.judge !== false && net?.aud ? ' minmax(0, 1.25fr)' : ''}` }}>
        {s.judges.map((j) => {
          const seat = net?.seats.find((x) => x.seat === j.seat);
          return <JudgeModule key={j.seat} seat={j.seat} s={s} name={doc.roster.judges[j.seat - 1]?.name ?? `评委 ${j.seat}`} ctl={ctl} net={seat ?? null} remote={!!net} />;
        })}
        <AudienceModule ctl={ctl} s={s} />
      </div>
    </Panel>
  );
}

function JudgeModule({
  seat,
  s,
  name,
  ctl,
  net,
  remote,
}: {
  seat: number;
  s: State;
  name: string;
  ctl: Ctl;
  net: { bound: boolean; online: boolean } | null;
  remote: boolean;
}) {
  const j = s.judges.find((x) => x.seat === seat)!;
  const max = s.params.maxVotes;
  const rcMs = s.params.rechargeSeconds * 1000;
  const recharging = s.phase === 'BONUS' && j.votes < max;
  const prog = recharging ? Math.min(1, j.recharge / rcMs) : 0;
  const slots = max <= 6;
  return (
    <div class={`jm ${j.votes === 0 ? 'is-empty' : ''}`}>
      <ActKey a={{ kind: 'proxy', seat }} s={s} ctl={ctl} size="l" wide class="jm-vote" title={`代投 ${seat} 号`}>
        <span class="jm-name">{name}</span>
        <small>代投</small>
      </ActKey>
      <div class="jm-slots" aria-label={`手里 ${j.votes} 票`}>
        {slots ? (
          Array.from({ length: max }, (_, i) => (
            <span key={i} class={`js ${i < j.votes ? 'is-on' : ''}`}>
              {i === j.votes && recharging ? <i class="js-fill" style={{ height: `${prog * 100}%` }} /> : null}
            </span>
          ))
        ) : (
          <span class="js-num">
            {j.votes}/{max}
          </span>
        )}
        <span class="jm-count">
          <b>{j.votes}</b>/{max}
        </span>
      </div>
      <div class="jm-rc">
        {recharging ? (
          <>
            <span class="jm-rc-bar">
              <i style={{ width: `${prog * 100}%` }} />
            </span>
            <span class="jm-rc-t">
              {secs1(j.recharge)}/{s.params.rechargeSeconds}s
            </span>
          </>
        ) : (
          <span class="muted">{s.phase === 'BONUS' ? '满票' : ''}</span>
        )}
      </div>
      <div class="jm-foot">
        <span class="jm-cast">
          投出 <b>{j.cast}</b>
        </span>
        <ActKey a={{ kind: 'reduce', seat }} s={s} ctl={ctl} size="s">
          减票
        </ActKey>
      </div>
      {remote ? (
        <div class="jm-net">
          <Dot tone={net?.online ? 'green' : 'off'} />
          {net ? (net.bound ? (net.online ? '在线' : '离线') : '未绑定') : '—'}
        </div>
      ) : null}
    </div>
  );
}
