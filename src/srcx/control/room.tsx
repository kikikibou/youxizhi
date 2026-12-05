/**
 * 进了房间以后的主控台：顶上一条状态栏，左边是入场设置或比赛操作台，右边一条侧栏（状态、最近事件、文件和设备）。
 * 所有操作（键帽和热键）都走 act()：按两下确认 → 打开对话框 / 发给引擎 → 被拒时把引擎的中文原因亮在告示条上。
 */

import { useEffect, useRef, useState } from 'preact/hooks';
import { alarming, topicThreshold, type Emitted, type Side, type State } from '../engine/index.ts';
import { parseTopics, type RoomDoc } from '../room/doc.ts';
import { logCsv, logJson, snapshotJson } from '../room/export.ts';
import type { Host, HostEvent } from '../transport/host.ts';
import { pageUrl, type RemoteHost } from '../transport/remote.ts';
import { MatchConsole, type LastMsg } from './console.tsx';
import type { Ctl, DialogState, Msg, MsgKind, PendingSetup } from './ctl.ts';
import { ConfirmDialog, JudgesDialog, LegendDialog, StartDialog, TimeDialog, TopicDialog } from './dialogs.tsx';
import { armId, hotkeyLabel, intentFor, keyToAction, needsDoublePress, pressTwice, type Action, type Armed } from './keys.ts';
import { LINK_NAME, RoomCard, SeatQr, SeatsCard, screenLink, TakeoverKey } from './net.tsx';
import { RosterPanel } from './roster.tsx';
import { fromDraft, ParamsPanel, poolText, sameParams, toDraft, TopicsPanel, type Draft } from './setup.tsx';
import { AudienceCard, AudienceQr } from './audience.tsx';
import { PicksCard } from './topics.tsx';
import { describe, eventTone, PHASE_NAME, primaryLabel, sideName, wallTime } from './text.ts';
import { Dot, Eng, Key, Lamp, Modal, Panel, Stk } from './ui.tsx';
import { download, toSim, type RemoteCreds, SANDBOX, stamp, useTicker, useWakeLock, voteId } from './util.ts';

export interface RoomCallbacks {
  /** 新建房间（同一种模式） */
  onNewRoom: () => void;
  /** 回到选模式 */
  onLeave: () => void;
  /** 导入快照（单机） */
  onImport: () => void;
  /** 联网：重新输入房间号和口令 */
  onRejoin: () => void;
}

const MSG_TTL = 8000;
const FLASH_MS = 420;

function useHostDoc(host: Host): RoomDoc {
  const [, bump] = useState(0);
  useEffect(() => host.onChange(() => bump((x) => x + 1)), [host]);
  return host.doc;
}

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement);

export function RoomView({ host, creds, notice, onNotice, cb }: { host: Host; creds: RemoteCreds | null; notice: string | null; onNotice: (n: string | null) => void; cb: RoomCallbacks }) {
  const doc = useHostDoc(host);
  useTicker(100);
  const remote = host.mode === 'remote' ? (host as RemoteHost) : null;
  const ready = !remote || remote.ready;
  const s: State | null = ready && doc.state ? host.peek() : null;

  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [armed, setArmed] = useState<Armed | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const flashes = useRef(new Map<string, { tone: 'blue' | 'red'; until: number }>());
  const lobbyApply = useRef<PendingSetup | null>(null);

  // 题号 → 题目文字：一路记下来（日志里只有题号）
  const topics = useRef({ id: '', map: new Map<string, string>() });
  if (topics.current.id !== doc.id) topics.current = { id: doc.id, map: new Map() };
  rememberTopics(topics.current.map, doc);

  // 本题里上一位发言的是谁（空格换人：没人在说时让他的对方开始）。只在闯关和奖励时间里记，离开就清掉
  const lastSp = useRef<Side | null>(null);
  if (s) {
    if (s.phase !== 'PLAY' && s.phase !== 'BONUS') lastSp.current = null;
    else if (s.speaker !== 'none') lastSp.current = s.speaker;
  }

  const msg = (kind: MsgKind, text: string) => setMsgs((m) => [...m.slice(-19), { id: Date.now() + Math.random(), kind, text, at: Date.now() }]);

  // 引擎自己发出、主控要知道的事
  useEffect(
    () =>
      host.onChange((_d, emitted: Emitted[]) => {
        for (const e of emitted) {
          if (e.type === 'poolEmpty') msg('warn', '题库已经抽空：按 I 手动输入一道题');
          if (e.type === 'vote' && typeof e.seat === 'number') flash(armId({ kind: 'proxy', seat: e.seat }), 'blue');
          if (e.type === 'vote' && e.seat === null) flash('manualVote', 'blue');
        }
      }),
    [host],
  );

  const flash = (id: string, tone: 'blue' | 'red') => flashes.current.set(id, { tone, until: Date.now() + FLASH_MS });
  const locked = !!remote && !remote.net.canControl;
  const now = Date.now();
  const liveArmed = armed && armed.until >= now ? armed : null;

  const send = async (ev: HostEvent, id?: string): Promise<boolean> => {
    const r = await host.dispatch(ev);
    if (!r.ok) {
      msg('reject', r.message ?? '被拒绝了');
      if (id) flash(id, 'red');
      return false;
    }
    for (const w of r.warnings ?? []) msg('warn', w);
    return true;
  };

  const openScreen = () => {
    const url = remote ? screenLink(creds, host.net) : pageUrl('screen.html', {});
    if (!url) return msg('reject', '这台电脑没有大屏口令（不是在这里建的房）：请到建房的电脑上复制大屏链接');
    if (SANDBOX) {
      // 模拟器里：大屏开成模拟器里的一个小窗口
      toSim({ kind: 'screen', url });
      return msg('info', '大屏开在模拟器的「大屏」小窗口里（真用时是一个新窗口，拖到投影上按 F 全屏）');
    }
    const w = window.open(url, 'srcx-screen');
    if (!w) return msg('reject', '浏览器拦住了弹出窗口：请允许本站打开新窗口');
    msg('info', '大屏窗口已打开：把它拖到投影上，在那边按 F 全屏（按了大屏才有声音）');
  };

  const act = (a: Action) => {
    const st = s;
    if (a.kind === 'escape') {
      if (liveArmed) {
        setArmed(null);
        msg('info', '已取消');
      } else if (st && alarming(st) && !locked) void send({ type: 'cancelEvent' }, 'event'); // 随机事件警报响着：Esc 取消
      return;
    }
    if (a.kind === 'legend') return setDialog({ k: 'legend' });
    if (a.kind === 'screen') return openScreen();
    if (!st) return;
    if (locked) return msg('reject', '只读：操作权在另一台设备上。要操作先按「接管」');
    if (needsDoublePress(a)) {
      const r = pressTwice(liveArmed, a, Date.now());
      if (!r.fire) {
        const what = a.kind === 'skip' ? `${sideName(a.side)}跳题` : '强制过关';
        setArmed({ ...r.armed!, text: `再按一次 ${hotkeyLabel(a)} 确认${what}（2 秒内），Esc 取消` });
        return;
      }
      setArmed(null);
    } else if (liveArmed) setArmed(null);
    const it = intentFor(a, st, voteId(), lastSp.current);
    switch (it.to) {
      case 'engine':
        void send(it.event, armId(a));
        break;
      case 'dialog':
        if (it.dialog === 'time') setDialog({ k: 'time', side: it.side ?? 'pro' });
        else setDialog({ k: it.dialog });
        break;
      case 'hint':
        msg('info', it.message);
        break;
    }
  };

  const ctl: Ctl = {
    host,
    act,
    send,
    open: setDialog,
    msg,
    armed: liveArmed,
    flashOf: (id) => {
      const f = flashes.current.get(id);
      return f && f.until > Date.now() ? f.tone : null;
    },
    locked,
    creds,
    topicText: (id) => topics.current.map.get(id),
    lastSpeaker: lastSp.current,
  };

  // 热键：页面级，打字时、对话框开着时不生效；按住不放不连发
  const latest = useRef({ act, dialog });
  latest.current = { act, dialog };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      if (latest.current.dialog) {
        // 焦点不在对话框里时（比如输入框刚失焦），Esc 也要能关掉它
        if (e.key === 'Escape') {
          e.preventDefault();
          setDialog(null);
        }
        return;
      }
      if (isTyping(e.target)) {
        // 输入框里按 Esc：离开输入框，热键回来（不用去点鼠标）
        if (e.key === 'Escape') (e.target as HTMLElement).blur();
        return;
      }
      const a = keyToAction(e);
      if (!a) return;
      e.preventDefault();
      if (e.repeat) return;
      latest.current.act(a);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useWakeLock(!!s && s.phase !== 'LOBBY' && s.phase !== 'WON' && s.phase !== 'LOST');

  const lastMsg: LastMsg = liveArmed
    ? { kind: 'armed', text: liveArmed.text ?? '再按一次确认' }
    : msgs.length && now - msgs[msgs.length - 1].at < MSG_TTL
      ? msgs[msgs.length - 1]
      : null;

  const close = () => setDialog(null);

  return (
    <div class="shell">
      <TopBar host={host} s={s} doc={doc} ctl={ctl} />
      <div class="deck">
        <main class={`main ${s?.phase === 'LOBBY' || !s ? 'is-scroll' : ''}`}>
          {!s ? (
            <Waiting host={host} cb={cb} />
          ) : s.phase === 'LOBBY' ? (
            <LobbyView s={s} doc={doc} ctl={ctl} applyRef={lobbyApply} last={lastMsg} />
          ) : (
            <MatchConsole s={s} doc={doc} ctl={ctl} last={lastMsg} />
          )}
        </main>
        <SideBar host={host} s={s} doc={doc} ctl={ctl} notice={notice} onNotice={onNotice} cb={cb} />
      </div>
      {dialog && s ? renderDialog(dialog, s, doc, ctl, close, lobbyApply.current) : null}
      {dialog && !s && dialog.k === 'legend' ? <LegendDialog onClose={close} /> : null}
    </div>
  );
}

function renderDialog(d: DialogState, s: State, doc: RoomDoc, ctl: Ctl, close: () => void, pending: PendingSetup | null) {
  switch (d.k) {
    case 'start':
      return <StartDialog s={s} ctl={ctl} onClose={close} pending={pending} />;
    case 'time':
      return <TimeDialog s={s} ctl={ctl} side={d.side} onClose={close} />;
    case 'topic':
      return <TopicDialog ctl={ctl} onClose={close} />;
    case 'judges':
      return <JudgesDialog s={s} ctl={ctl} onClose={close} />;
    case 'legend':
      return <LegendDialog onClose={close} />;
    case 'roster':
      return (
        <Modal title="名单" en="CREW · JUDGES" onClose={close} wide>
          <RosterPanel doc={doc} ctl={ctl} compact />
        </Modal>
      );
    case 'room':
      return (
        <Modal title="房间和座位" en="ROOM · SEATS" onClose={close} wide>
          <div class="room-dlg">
            <RoomCard ctl={ctl} doc={doc} />
            <AudienceCard ctl={ctl} s={s} />
            <SeatsCard ctl={ctl} doc={doc} judgeCount={s.params.judgeCount} />
          </div>
        </Modal>
      );
    case 'qr':
      return (
        <Modal title={`${d.seat} 号座位`} en="SEAT QR" onClose={close}>
          <SeatQr ctl={ctl} doc={doc} seat={d.seat} />
        </Modal>
      );
    case 'audqr':
      return (
        <Modal title="观众二维码" en="AUDIENCE QR" onClose={close}>
          <AudienceQr ctl={ctl} />
        </Modal>
      );
    case 'picks':
      return (
        <Modal title="观众选题" en="TOPIC PICKS" onClose={close} wide>
          <PicksCard ctl={ctl} s={s} bare />
        </Modal>
      );
    case 'confirm':
      return <ConfirmDialog title={d.title} body={d.body} ok={d.ok} run={d.run} onClose={close} />;
  }
}

function rememberTopics(map: Map<string, string>, doc: RoomDoc) {
  const s = doc.state;
  if (!s) return;
  if (s.topic) map.set(s.topic.id, s.topic.text);
  for (const t of s.pool) if (!map.has(t.id)) map.set(t.id, t.text);
  // 从日志补：贴过的题库、手动输过的题
  if (!map.has('__log')) {
    let pendingManual: string | null = null;
    for (const e of doc.log) {
      if (e.type === 'intent') {
        const ev = e.payload.event as HostEvent | undefined;
        if (!ev || e.payload.ok !== true) continue;
        if (ev.type === 'setPool') ev.topics.forEach((x, i) => map.has(`t${i + 1}`) || map.set(`t${i + 1}`, x));
        if (ev.type === 'setPoolText') parseTopics(ev.text).topics.forEach((x, i) => map.has(`t${i + 1}`) || map.set(`t${i + 1}`, x));
        if (ev.type === 'setTopic') pendingManual = ev.text.trim();
      } else if (e.type === 'draw' && e.payload.manual && pendingManual) {
        map.set(String(e.payload.topicId), pendingManual);
        pendingManual = null;
      }
    }
    map.set('__log', '');
  }
}

/* ------------------------------------------------------------------ 顶栏 */

const PHASES: State['phase'][] = ['LOBBY', 'DRAW', 'PLAY', 'BONUS', 'CLEARED', 'WON', 'LOST'];
const PHASE_LAMP: Record<string, 'white' | 'amber' | 'orange' | 'red'> = { BONUS: 'amber', CLEARED: 'orange', WON: 'orange', LOST: 'red' };

function TopBar({ host, s, doc, ctl }: { host: Host; s: State | null; doc: RoomDoc; ctl: Ctl }) {
  const net = host.net;
  return (
    <header class="pn top">
      <span class="top-id">
        <Stk n="SRCX">主控台</Stk>
        {doc.roster.title ? <span class="top-t run">{doc.roster.title}</span> : <span class="top-t">双人成行</span>}
        <Lamp tone="white" on>
          {net ? '联网' : '单机'}
        </Lamp>
        {net ? (
          <span class="top-room">
            房间 <b>{net.roomId}</b>
          </span>
        ) : null}
      </span>
      <span class="top-ph" aria-label="比赛状态">
        {PHASES.map((p) => (
          <Lamp key={p} tone={PHASE_LAMP[p] ?? 'white'} on={s?.phase === p}>
            {PHASE_NAME[p]}
          </Lamp>
        ))}
        <span class="top-gap" />
        <Lamp tone="white" on={!!s?.paused} blink>
          暂停
        </Lamp>
      </span>
      <span class="top-k">
        {net ? (
          <>
            <Lamp tone={net.link === 'open' ? 'green' : net.link === 'closed' ? 'red' : 'amber'} on>
              {LINK_NAME[net.link]}
            </Lamp>
            <Lamp tone={net.canControl ? 'green' : 'amber'} on>
              {net.canControl ? '操作权' : '只读'}
            </Lamp>
          </>
        ) : null}
        <Key hk="B" size="s" onPress={() => ctl.act({ kind: 'screen' })}>
          大屏
        </Key>
        <Key hk="H" size="s" onPress={() => ctl.act({ kind: 'legend' })}>
          热键
        </Key>
      </span>
    </header>
  );
}

/* ------------------------------------------------------------------ 联网：还没收到状态 */

function Waiting({ host, cb }: { host: Host; cb: RoomCallbacks }) {
  const [since] = useState(Date.now());
  const net = host.net!;
  const long = Date.now() - since > 6000;
  const closed = net.link === 'closed';
  return (
    <div class="wait">
      <Panel class="wait-p" label={<Eng cn="连接房间" en="CONNECTING" />}>
        <div class="dlg-row">
          <Lamp tone={closed ? 'red' : 'amber'} on blink={!closed}>
            {LINK_NAME[net.link]}
          </Lamp>
          <span>
            房间 <b class="mono">{net.roomId}</b>
          </span>
        </div>
        {closed ? (
          <p>服务器断开了这条连接：{host.saveError ?? '原因不明'}</p>
        ) : long ? (
          <p>
            连不上房间服务器。服务器可能还没上线，或者这里的网络不通；页面会一直自动重试。也可以先回去用单机模式（同一台电脑开两个窗口，票由主控代投）。
          </p>
        ) : (
          <p>正在连接房间服务器…</p>
        )}
        <div class="dlg-act">
          {closed ? <Key onPress={cb.onRejoin}>重新输入房间号和口令</Key> : null}
          <Key onPress={cb.onLeave}>回到选模式</Key>
        </div>
      </Panel>
    </div>
  );
}

/* ------------------------------------------------------------------ 入场（LOBBY）：参数、题库、名单、开赛 */

function LobbyView({ s, doc, ctl, applyRef, last }: { s: State; doc: RoomDoc; ctl: Ctl; applyRef: { current: PendingSetup | null }; last: LastMsg }) {
  const [draft, setDraft] = useState<Draft>(() => toDraft(s.params));
  const [text, setText] = useState(() => poolText(s, doc.stances));
  const parsed = fromDraft(draft).params;
  const paramsDirty = !parsed || !sameParams(parsed, s.params);
  const textDirty = !sameTopics(text, s, doc);
  const dirty = paramsDirty || textDirty;

  const apply = async (): Promise<boolean> => {
    if (paramsDirty) {
      if (!parsed) {
        ctl.msg('reject', '参数有格子填得不对');
        return false;
      }
      if (!(await ctl.send({ type: 'setParams', params: parsed }))) return false;
    }
    if (textDirty && !(await ctl.send({ type: 'setPoolText', text }))) return false;
    ctl.msg('ok', '设置已应用');
    return true;
  };
  applyRef.current = dirty ? { apply, params: parsed, topics: parseTopics(text).topics.length } : null;
  useEffect(() => () => void (applyRef.current = null), []);

  const net = ctl.host.net;
  const n = s.params.judgeCount;
  const bound = net ? net.seats.filter((x) => x.seat <= n && x.bound).length : 0;
  return (
    <div class="lb">
      <Panel class="lb-start">
        <div class="lb-sum">
          <Eng cn="入场" en="LOBBY" />
          <span>
            评委 <b>{n}</b> 位 · 过线 <b>{Math.floor((n * s.params.maxVotes) / 2) + 1}</b> 票
            {net && s.params.judgingMode === 'judges_plus_audience' && s.params.audienceScope !== 'fuse' ? (
              <>
                （开了观众票的题 <b>{topicThreshold(s.params, true)}</b> 票）
              </>
            ) : null}{' '}
            · 目标 <b>{s.params.targetLevels}</b> 关 · 题库 <b>{s.pool.length}</b> 题
          </span>
          <span class="note">{net ? `已入座 ${bound} / ${n} 位` : '单机模式：没有评委手机，票由主控代投（数字键 1–' + n + '）'}</span>
        </div>
        <div class="lb-act">
          <Lamp tone="amber" on={dirty}>
            未应用
          </Lamp>
          <Key off={!dirty} locked={ctl.locked} onPress={() => void apply()}>
            应用设置
          </Key>
          <Key hk="Enter" size="l" lit="orange" locked={ctl.locked} onPress={() => ctl.act({ kind: 'primary' })}>
            {primaryLabel(s)}
          </Key>
        </div>
        <LobbyAnn last={last} />
      </Panel>
      {net ? (
        <div class="lb-net">
          <div class="lb-net-l">
            <RoomCard ctl={ctl} doc={doc} />
            <AudienceCard ctl={ctl} s={s} />
          </div>
          <div class="lb-net-l">
            <SeatsCard ctl={ctl} doc={doc} judgeCount={n} />
            <PicksCard ctl={ctl} s={s} />
          </div>
        </div>
      ) : null}
      <div class="lb-cols">
        <ParamsPanel draft={draft} setDraft={setDraft} locked={ctl.locked} mode={ctl.host.mode} />
        <TopicsPanel text={text} setText={setText} locked={ctl.locked} />
        <RosterPanel doc={doc} ctl={ctl} />
      </div>
    </div>
  );
}

function LobbyAnn({ last }: { last: LastMsg }) {
  if (!last) return null;
  const tone = last.kind === 'reject' ? 'red' : last.kind === 'warn' ? 'amber' : last.kind === 'ok' ? 'green' : last.kind === 'armed' ? 'orange' : 'white';
  const cn = last.kind === 'reject' ? '拒绝' : last.kind === 'warn' ? '注意' : last.kind === 'ok' ? '完成' : '提示';
  return (
    <div class="ann lb-ann">
      <Lamp tone={tone} on>
        {cn}
      </Lamp>
      <span class="ann-t">{last.text}</span>
    </div>
  );
}

function sameTopics(text: string, s: State, doc: RoomDoc): boolean {
  const p = parseTopics(text);
  if (p.topics.length !== s.pool.length) return false;
  for (let i = 0; i < p.topics.length; i++) {
    const id = `t${i + 1}`;
    if (p.topics[i] !== s.pool[i].text) return false;
    const a = p.stances[id];
    const b = doc.stances[s.pool[i].id];
    if (!!a !== !!b || (a && b && (a[0] !== b[0] || a[1] !== b[1]))) return false;
  }
  return true;
}

/* ------------------------------------------------------------------ 侧栏 */

function SideBar({ host, s, doc, ctl, notice, onNotice, cb }: { host: Host; s: State | null; doc: RoomDoc; ctl: Ctl; notice: string | null; onNotice: (n: string | null) => void; cb: RoomCallbacks }) {
  const net = host.net;
  const running = !!s && s.phase !== 'LOBBY' && s.phase !== 'WON' && s.phase !== 'LOST';
  const fileBase = `srcx-${doc.id}-${stamp()}`;
  return (
    <aside class="side">
      {notice || net?.restored || host.saveError || (net && !net.canControl && net.link === 'open') ? (
        <Panel class="sb-notice" screws={false}>
          {notice ? (
            <div class="sb-n">
              <Lamp tone="amber" on>
                恢复
              </Lamp>
              <span>{notice}</span>
              <button type="button" class="sb-x" onClick={() => onNotice(null)} aria-label="知道了">
                知道了
              </button>
            </div>
          ) : null}
          {net?.restored ? (
            <div class="sb-n">
              <Lamp tone="amber" on>
                恢复
              </Lamp>
              <span>服务器重启过，房间已暂停。确认无误后按 P 继续。</span>
            </div>
          ) : null}
          {host.saveError ? (
            <div class="sb-n">
              <Lamp tone="red" on>
                {net ? '断开' : '存盘'}
              </Lamp>
              <span>{net ? host.saveError : `存盘失败：${host.saveError}`}</span>
            </div>
          ) : null}
          {net && !net.canControl && net.link === 'open' ? (
            <div class="sb-n">
              <Lamp tone="amber" on>
                只读
              </Lamp>
              <span>操作权在另一台设备上。</span>
              <TakeoverKey ctl={ctl} />
            </div>
          ) : null}
        </Panel>
      ) : null}
      <Panel class="sb-log" label={<Eng cn="最近" en="EVENTS" />}>
        <EventList doc={doc} ctl={ctl} />
      </Panel>
      <Panel class="sb-svc" label={<Eng cn="文件和设备" en="SERVICE" />}>
        <div class="svc">
          <Key size="s" onPress={() => ctl.open({ k: 'roster' })} off={!s}>
            名单
          </Key>
          {net ? (
            <Key size="s" onPress={() => ctl.open({ k: 'room' })} off={!s}>
              房间 · 座位
            </Key>
          ) : (
            <Key size="s" onPress={cb.onImport}>
              导入快照
            </Key>
          )}
          <Key size="s" onPress={() => download(`${fileBase}-log.json`, logJson(doc), 'application/json')}>
            日志 JSON
          </Key>
          <Key size="s" onPress={() => download(`${fileBase}-log.csv`, logCsv(doc), 'text/csv;charset=utf-8')}>
            日志 CSV
          </Key>
          <Key size="s" off={!s} onPress={() => s && download(`${fileBase}-snapshot.json`, snapshotJson(doc), 'application/json')}>
            导出快照
          </Key>
          <Key size="s" onPress={cb.onNewRoom} locked={ctl.locked}>
            新建房间
          </Key>
          <Key
            size="s"
            wide
            class="svc-wide"
            onPress={() =>
              running
                ? ctl.open({
                    k: 'confirm',
                    title: '离开这个房间',
                    body: net
                      ? '比赛还在进行。离开后房间仍在服务器上继续走钟；回到联网模式可以重新进入。'
                      : '比赛还在进行。离开前会先暂停；房间存在本机，回到单机模式可以继续。',
                    ok: '离开',
                    run: cb.onLeave,
                  })
                : cb.onLeave()
            }
          >
            换模式 / 离开房间
          </Key>
        </div>
        <p class="note">大屏窗口（B）拖到投影上，在那边按 F 全屏；按了以后大屏才有声音。导出快照可以在另一台电脑的单机模式里导入继续。</p>
      </Panel>
    </aside>
  );
}

function EventList({ doc, ctl }: { doc: RoomDoc; ctl: Ctl }) {
  const rows: { seq: number; at: number; text: string; tone: ReturnType<typeof eventTone> }[] = [];
  for (let i = doc.log.length - 1; i >= 0 && rows.length < 20; i--) {
    const e = doc.log[i];
    const text = describe(e, ctl.topicText);
    if (text === null) continue;
    rows.push({ seq: e.seq, at: e.serverTime, text, tone: eventTone(e.type, e.payload.manual === true) });
  }
  if (!rows.length) return <p class="note">还没有事件。</p>;
  return (
    <ol class="ev">
      {rows.map((r) => (
        <li key={r.seq}>
          <span class="ev-t">{wallTime(r.at)}</span>
          <Dot tone={r.tone} />
          <span class="ev-x">{r.text}</span>
        </li>
      ))}
    </ol>
  );
}
