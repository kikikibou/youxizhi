/**
 * 评委端（spec v0.2 §10.2）：一位乘员手里的投票面板。
 * 打开方式：judge.html?room=<房间号>&seat=<座位>&token=<座位 token>（主控台上的座位二维码 / 链接）。
 * 演示：judge.html?demo（见 demo.ts）。嵌在规则动画里：judge.html?embed（见 embed.ts，没有底栏）。
 *
 * 数据：服务器发来的 JudgeView 是某个时刻的状态；画面上的一切都由
 * apply(view.state, tick, 服务器时间) 当场算出来（spec §11：不广播每一跳，各端本地推算）。
 */

import { useEffect, useRef, useState } from 'preact/hooks';
import { apply, type State } from '../engine/index.ts';
import type { JudgeView } from '../shared/protocol.ts';
import { demoSource } from './demo.ts';
import { embedSource } from './embed.ts';
import { buzz, copyText, keepAwake, newVoteId } from './device.ts';
import { CoolRing, EventPlate } from './events.tsx';
import { Bar, Digits, Fasteners, Guard, Lamp, SlotKey, Sticker } from './parts.tsx';
import { remoteSource, seatDevice, seatFromUrl, type ByeCode, type Handlers, type Source } from './source.ts';
import { model, type Link, type Model } from './view.ts';

/* ================================================================== 投票的结果 */

type Outcome =
  | { kind: 'sending'; voteId: string; retry: boolean }
  | { kind: 'ok'; voteId: string }
  /** 服务器明确拒绝：不扣票（spec §6.1），显示服务器给的原因 */
  | { kind: 'rejected'; voteId: string; message: string }
  /** 没等到回话（超时或者半路断线）：不知道算没算上。可以用同一个票号重试，服务器不会重复计 */
  | { kind: 'unknown'; voteId: string; cast: number; topic: string | null }
  /** 重试时服务器说这个票号早就收到了 */
  | { kind: 'dup'; voteId: string }
  /** 没等到回话，但之后的状态显示自己的票确实少了一张 */
  | { kind: 'landed'; voteId: string };

/* ================================================================== 时钟：~100 毫秒重算一次（页面在后台时 rAF 自己停） */

function useFrame(every: number) {
  const [, set] = useState(0);
  useEffect(() => {
    let raf = 0;
    let last = 0;
    const loop = (t: number) => {
      if (t - last >= every) {
        last = t;
        set((x) => (x + 1) % 1e9);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [every]);
}

/* ================================================================== 页面 */

const query = new URLSearchParams(location.search);
const isDemo = query.has('demo');
const isEmbed = query.has('embed');
const seatInfo = seatFromUrl(query);

export function App() {
  const [view, setView] = useState<JudgeView | null>(null);
  const [link, setLink] = useState<Link>('connecting');
  const [bye, setBye] = useState<{ code: ByeCode; message: string } | null>(
    isDemo || isEmbed || seatInfo ? null : { code: 'bad-request', message: '' },
  );
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [pulse, setPulse] = useState(0);
  const src = useRef<Source | null>(null);
  const tap = useRef<(() => boolean) | null>(null);
  const busy = useRef(false);
  const warned = useRef(false);

  useEffect(() => {
    if (!isDemo && !isEmbed && !seatInfo) return;
    const h: Handlers = {
      onView: (v) => setView(v),
      onLink: (l) => setLink(l),
      onBye: (code, message) => setBye({ code, message }),
    };
    const s = isEmbed ? embedSource(h, tap) : isDemo ? demoSource(query, h, tap) : remoteSource(seatInfo!, h, seatDevice(seatInfo!, query));
    src.current = s;
    return () => s.close();
  }, []);

  useFrame(100);

  const seat = view?.seat ?? seatInfo?.seat ?? (Number(query.get('seat')) || 3);
  let live: State | null = null;
  if (view && src.current) {
    try {
      live = apply(view.state, { type: 'tick' }, src.current.now()).state;
    } catch {
      live = view.state;
    }
  }
  const m = live ? model(live, seat, link) : null;
  const me = m?.me ?? null;
  const topicId = live?.topic?.id ?? null;

  /* ---- 最后一格：每次进入告警震一下（spec §10.2） ---- */
  const warn = !!m?.lastCell;
  useEffect(() => {
    if (warn && !warned.current) buzz([160, 90, 160, 90, 240]);
    warned.current = warn;
  }, [warn]);

  /* ---- 结果的收尾 ---- */
  useEffect(() => {
    if (!outcome) return;
    const ttl = outcome.kind === 'ok' ? 2200 : outcome.kind === 'landed' ? 4000 : outcome.kind === 'rejected' || outcome.kind === 'dup' ? 7000 : 0;
    if (!ttl) return;
    const t = setTimeout(() => setOutcome((o) => (o === outcome ? null : o)), ttl);
    return () => clearTimeout(t);
  }, [outcome]);

  // 「不知道算没算上」之后：如果自己这一题投出的票变多了，说明那一票其实到了；换题了就不再提
  const myCast = me?.cast ?? null;
  useEffect(() => {
    if (outcome?.kind !== 'unknown' || myCast === null) return;
    if (topicId !== outcome.topic) setOutcome(null);
    else if (myCast > outcome.cast) setOutcome({ kind: 'landed', voteId: outcome.voteId });
  }, [outcome, myCast, topicId]);

  function send(voteId: string, retry: boolean) {
    const s = src.current;
    if (!s || busy.current) return;
    busy.current = true;
    const cast = me?.cast ?? 0;
    const topic = topicId;
    setOutcome({ kind: 'sending', voteId, retry });
    if (!isEmbed) keepAwake();
    s.vote(voteId).then((r) => {
      busy.current = false;
      if (r.ok) {
        setOutcome({ kind: 'ok', voteId });
        setPulse((x) => x + 1);
      } else if (r.reason === 'not-sent') {
        // 根本没发出去，一定没算上：直接说明，再按一次就是新的一票
        setOutcome({ kind: 'rejected', voteId, message: '这一票没有发出去：和服务器的连接断着。等底下显示「已连接」再按一次' });
      } else if (r.reason === 'timeout' || r.reason === 'offline') {
        setOutcome({ kind: 'unknown', voteId, cast, topic });
      } else if (r.reason === 'duplicate') {
        setOutcome({ kind: 'dup', voteId });
      } else {
        setOutcome({ kind: 'rejected', voteId, message: r.message || '这一票没有被接受' });
      }
    });
  }

  const sending = outcome?.kind === 'sending';
  const canPress = !!m?.can && !sending;
  tap.current = () => {
    if (!canPress || busy.current) return false;
    send(newVoteId(), false);
    return true;
  };

  if (bye) return <ByeScreen code={bye.code} message={bye.message} demo={src.current?.demo?.label ?? null} />;

  return (
    <main class="deck" data-phase={m?.phase ?? 'NONE'}>
      <InfoPanel m={m} view={view} seat={seat} />
      <VotePanel
        m={m}
        link={link}
        outcome={outcome}
        canPress={canPress}
        pulse={pulse}
        onPress={() => tap.current?.()}
        onRetry={(id) => link === 'open' && send(id, true)}
      />
      {!isEmbed && <Footer link={link} room={seatInfo?.room ?? null} seat={seat} demo={src.current?.demo?.label ?? null} />}
    </main>
  );
}

/* ================================================================== 上半块：辩题、状态、票数条 / 引信 */

function InfoPanel({ m, view, seat }: { m: Model | null; view: JudgeView | null; seat: number }) {
  const name = view?.name?.trim() || `${seat} 号评委`;
  const stance = view?.stance ?? null;
  const topic = m?.topic ?? null;
  const fuse = m?.bar.mode === 'fuse';
  return (
    <section class="pn pn-info" aria-label="比赛状态">
      <Fasteners />
      <div class="row row-head">
        <Sticker no={String(seat).padStart(2, '0')}>{name}</Sticker>
        {m?.level ? (
          <span class="level" aria-label={`第 ${m.level.n} 关，共 ${m.level.of} 关`}>
            <span class="eng">第</span>
            <span class="level-win">
              <Digits text={String(m.level.n)} />
            </span>
            <span class="lat level-of">/{m.level.of}</span>
            <span class="eng">关</span>
          </span>
        ) : (
          <span class="eng dim">评委 · JUDGE</span>
        )}
      </div>

      <div class="screen" aria-live="polite">
        <div class="glass">
          <span class="refl" />
          <p class={topic ? 'topic' : 'topic is-empty'}>{topic ?? (m ? '等待抽题' : '正在读取房间')}</p>
          {topic && stance && (
            <div class={m?.swapped ? 'stances is-swapped' : 'stances'}>
              <span class={m?.speaker === 'pro' ? 'st is-on' : 'st'}>
                <i>正方</i>
                <b>{stance[m?.swapped ? 1 : 0]}</b>
              </span>
              <span class={m?.speaker === 'con' ? 'st is-on' : 'st'}>
                <i>反方</i>
                <b>{stance[m?.swapped ? 0 : 1]}</b>
              </span>
              {m?.swapped && <em class="st-sw">⇄ 立场互换</em>}
            </div>
          )}
        </div>
      </div>
      <EventPlate e={m?.event ?? null} />

      <div class="row row-status">
        <Lamp class="lamp-phase" tone={m?.paused ? 'white' : m?.phaseTone ?? 'off'} lit={!!m && (m.paused || m.phase === 'WON' || (m.phaseTone !== 'off' && m.phaseTone !== 'white'))} blink={!!m && m.grace !== null}>
          {m ? (m.paused && (m.phase === 'PLAY' || m.phase === 'BONUS') ? '已暂停' : m.phaseWord) : '连接中'}
        </Lamp>
        <Lamp class="lamp-side" tone="white" lit={m?.speaker === 'pro'}>
          正方
        </Lamp>
        <Lamp class="lamp-side" tone="white" lit={m?.speaker === 'con'}>
          反方
        </Lamp>
      </div>

      <div class="row row-bar-head">
        <span class="label">
          <span class="eng">{fuse ? '引信' : '票'}</span>
          <span class="lat dim">{fuse ? 'FUSE' : 'VOTE'}</span>
        </span>
        {m && fuse ? (
          <span class="bar-read">
            <Lamp class="lamp-sm" tone="red" lit={m.lastCell} blink={m.lastCell}>
              最后一格
            </Lamp>
            <Lamp class="lamp-sm" tone="amber" lit={m.full}>
              已满
            </Lamp>
            <span class="mini-glass" aria-label={`引信还剩 ${m.bar.clock}`}>
              <Digits text={m.bar.clock ?? '00:00'} />
            </span>
          </span>
        ) : m ? (
          <span class="bar-read" aria-label={`票数 ${m.bar.count}，${m.bar.of} 票过线`}>
            <span class="count">
              <Digits text={String(m.bar.count)} class="count-n" />
              <span class="lat count-of">/{m.bar.of}</span>
            </span>
            <span class="eng dim">过线</span>
          </span>
        ) : null}
      </div>
      {m && <Bar bar={m.bar} lastCell={m.lastCell} />}
    </section>
  );
}

/* ================================================================== 下半块：我的票位、投票键、提示 */

function VotePanel(props: {
  m: Model | null;
  link: Link;
  outcome: Outcome | null;
  canPress: boolean;
  pulse: number;
  onPress: () => void;
  onRetry: (voteId: string) => void;
}) {
  const { m, outcome, canPress } = props;
  const sending = outcome?.kind === 'sending';
  // 还没收到状态时先摆 3 个暗着的票位，免得版面跳
  const slots = m?.slots ?? [0, 1, 2].map(() => ({ kind: 'used' as const, progress: 0, stalled: false }));
  const ready = slots.filter((s) => s.kind === 'ready').length;
  return (
    <section class="pn pn-vote" aria-label="投票">
      <Fasteners />
      <div class="row row-mine">
        <span class="label">
          <span class="eng">我的票</span>
          <span class="lat dim">MY VOTES</span>
        </span>
        <span class="mine-read">
          <span class="sr">手里 {ready} 票</span>
          {m?.double && (
            <Lamp class="lamp-sm" tone="blue" lit>
              ×2 双倍票
            </Lamp>
          )}
          {m?.platinum && (
            <Lamp class="lamp-sm" tone="white" lit>
              不限量
            </Lamp>
          )}
          <Lamp class="lamp-sm" tone="white" lit={!!m?.allUsed}>
            已用
          </Lamp>
        </span>
      </div>

      <div class="slots" style={{ '--k': String(Math.max(1, slots.length)) }}>
        {slots.map((s, i) => (
          <SlotKey key={i} slot={s} index={i} blank={!m} />
        ))}
        <Guard closed={!!m?.allUsed} />
      </div>

      <div class={['vote-well', sending && 'is-sending', canPress && 'is-armed'].filter(Boolean).join(' ')}>
        <button
          type="button"
          class={canPress || sending ? 'lamp vote-key is-lit' : 'lamp vote-key'}
          data-tone="blue"
          disabled={!canPress}
          aria-disabled={!canPress}
          aria-describedby="vote-note"
          onClick={props.onPress}
        >
          <span class="cap">
            <span class="spill" />
            <span class="lens">
              <span class="lens-on" />
              <span key={props.pulse} class={props.pulse ? 'flash' : ''} />
              <span class="legend">
                <span class="key-cn">{sending ? '发送中' : m?.legend ?? '投票'}</span>
                <span class="key-lat">{m?.full ? 'FULL' : m?.wait ? `WAIT ${(m.wait / 1000).toFixed(1)}` : m?.double ? 'VOTE ×2' : 'VOTE'}</span>
              </span>
            </span>
          </span>
        </button>
        <CoolRing on={!!m?.platinum} wait={m?.wait ?? 0} gap={m?.gap ?? 0} />
        <Guard closed={!m?.can && !m?.wait} />
      </div>

      <Note m={m} link={props.link} outcome={outcome} onRetry={props.onRetry} />
    </section>
  );
}

/** 按键下面的一行字：先说这一票的结果，再说为什么不能投，最后是平时的提示。 */
function Note({ m, link, outcome, onRetry }: { m: Model | null; link: Link; outcome: Outcome | null; onRetry: (id: string) => void }) {
  let tone: 'plain' | 'blue' | 'amber' | 'red' = 'plain';
  let text: string;
  let sub: string | null = null;
  let retry: string | null = null;

  if (outcome?.kind === 'sending') {
    tone = 'blue';
    text = outcome.retry ? '正在重试这一票…' : '正在发送…';
  } else if (outcome?.kind === 'ok') {
    tone = 'blue';
    text = '已投出';
  } else if (outcome?.kind === 'landed') {
    tone = 'blue';
    text = '刚才那一票已经算上了（票位少了一张）';
  } else if (outcome?.kind === 'rejected') {
    tone = 'amber';
    text = `没投上：${outcome.message}。票没有扣`;
  } else if (outcome?.kind === 'dup') {
    tone = 'amber';
    text = '服务器早先已经收到过这一票，不会重复计';
    sub = '看票位：少了一张就是已经算上了';
  } else if (outcome?.kind === 'unknown') {
    tone = 'amber';
    text = '没等到回话，不知道这一票算上没有';
    sub = '票位少一张就是算上了；没少就重试，不会重复计';
    retry = outcome.voteId;
  } else if (m?.lastCell && m.can) {
    tone = 'red';
    text = m.hint ?? '';
  } else {
    text = m ? m.why ?? m.hint ?? '' : link === 'reconnecting' ? '网络断了，正在重连' : '正在连接房间…';
  }

  return (
    <div class={`note t-${tone}`} id="vote-note" role="status" aria-live="polite">
      <span class="note-dot" aria-hidden="true" />
      <span class="note-text">
        {text}
        {sub && <small class="note-sub">{sub}</small>}
      </span>
      {retry && (
        <button type="button" class="key-sm" disabled={link !== 'open'} onClick={() => onRetry(retry!)}>
          <span class="cap">重试这一票</span>
        </button>
      )}
    </div>
  );
}

/* ================================================================== 底部：连接状态、复制链接 */

const LINK_WORD: Record<Link, string> = { connecting: '连接中', open: '已连接', reconnecting: '重连中', closed: '已断开' };

function CopyLink({ label = '复制链接' }: { label?: string }) {
  const [state, setState] = useState<'idle' | 'ok' | 'fail'>('idle');
  // 复制失败时（有的微信版本不给碰剪贴板）把链接摆出来，长按全选复制。外层是 flex-wrap，输入框自己占一整行
  return (
    <>
      <button
        type="button"
        class="key-sm"
        onClick={async () => {
          const ok = await copyText(location.href);
          setState(ok ? 'ok' : 'fail');
        }}
      >
        <span class="cap">{state === 'ok' ? '已复制' : state === 'fail' ? '请长按下面的链接' : label}</span>
      </button>
      {state === 'fail' && (
        <input
          class="copy-field"
          readOnly
          value={location.href}
          aria-label="本页链接，长按全选后复制"
          onFocus={(e) => (e.currentTarget as HTMLInputElement).select()}
        />
      )}
    </>
  );
}

function Footer({ link, room, seat, demo }: { link: Link; room: string | null; seat: number; demo: string | null }) {
  return (
    <footer class="foot">
      <div class="foot-main">
        <div class="foot-line">
          <span class={`led l-${link}`} aria-hidden="true" />
          <span class="foot-link" role="status">
            {LINK_WORD[link]}
          </span>
          <span class="foot-meta">
            {room ? `房间 ${room} · ` : ''}
            {seat} 号座位
          </span>
          {demo && <span class="stk stk-y">{demo}</span>}
        </div>
        <span class="foot-hint">微信里打不开或一直连不上：复制链接，到手机浏览器里打开</span>
      </div>
      <CopyLink />
    </footer>
  );
}

/* ================================================================== 被服务器断开（spec §10.2 入座） */

const BYE: Record<ByeCode, { title: string; body: string[]; reload: boolean }> = {
  'seat-taken': {
    title: '这个座位已在另一台设备上打开',
    body: [
      '一个评委座位只能绑定一台设备。',
      '如果是从微信换到手机浏览器：回到微信那一页，点底下的「复制链接」，用复制的链接在浏览器里打开（不要重新扫码）。',
      '想改用这台手机：请主持人在主控台上「重置」你的座位，然后点下面的「重新连接」。',
    ],
    reload: true,
  },
  'seat-reset': {
    title: '主持人重置了这个座位',
    body: ['这个座位已经交给别的设备了（比如你换了手机，或者主持人重新分配了座位）。', '如果还要用这台手机投票，请主持人确认后，点下面的「重新连接」。'],
    reload: true,
  },
  'bad-key': {
    title: '座位链接无效',
    body: ['链接里的座位口令对不上：可能链接没复制完整，或者房间重新建过。', '请找主持人要一份新的座位链接或二维码。'],
    reload: false,
  },
  'no-room': {
    title: '找不到这个房间',
    body: ['房间号不对，或者这场比赛的房间已经关闭。', '请找主持人确认，重新扫座位二维码。'],
    reload: true,
  },
  'bad-request': {
    title: '链接不完整',
    body: ['这个链接缺少房间号、座位号或座位口令，打不开座位。', '请重新扫主持人给你的座位二维码，或者向主持人要座位链接。'],
    reload: false,
  },
};

function ByeScreen({ code, message, demo }: { code: ByeCode; message: string; demo: string | null }) {
  const b = BYE[code] ?? BYE['bad-request'];
  return (
    <main class="deck deck-bye">
      <section class="pn pn-bye" role="alert">
        <Fasteners />
        <div class="row row-head">
          <Lamp class="lamp-sm" tone="red" lit>
            断开
          </Lamp>
          <span class="lat dim">SEAT LINK</span>
        </div>
        <h1 class="bye-title">{b.title}</h1>
        {b.body.map((t, i) => (
          <p key={i} class="bye-p">
            {t}
          </p>
        ))}
        {message && <p class="bye-detail">服务器的原话：{message}</p>}
        <div class="bye-keys">
          {b.reload && (
            <button type="button" class="key-sm key-wide" onClick={() => location.reload()}>
              <span class="cap">重新连接</span>
            </button>
          )}
          <CopyLink />
        </div>
      </section>
      {demo && (
        <footer class="foot">
          <div class="foot-line">
            <span class="stk stk-y">{demo}</span>
          </div>
        </footer>
      )}
    </main>
  );
}
