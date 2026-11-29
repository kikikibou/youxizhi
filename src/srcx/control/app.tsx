/**
 * 主控台外壳：选模式（单机 / 联网）→ 新建房间、凭口令加入、继续上次的房间 → 进房间（room.tsx）。
 * 刷新页面时：单机从 localStorage 恢复（补一个暂停，spec §11）；联网凭本机记着的房间号和口令重连（不抢操作权）。
 */

import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Params } from '../engine/index.ts';
import { newDoc, type RoomDoc } from '../room/doc.ts';
import { readSnapshot } from '../room/export.ts';
import type { Host } from '../transport/host.ts';
import { loadDoc, LocalHost } from '../transport/local.ts';
import { apiBase, createRemoteRoom, RemoteHost } from '../transport/remote.ts';
import { ConfirmDialog } from './dialogs.tsx';
import { RoomView } from './room.tsx';
import { defaultDraft, draftError, fromDraft, ParamsPanel, TopicsPanel, type Draft } from './setup.tsx';
import { PHASE_NAME } from './text.ts';
import { Eng, Key, Lamp, Modal, Panel, Stk } from './ui.tsx';
import { embedCreds, pickText, randomSeed, SANDBOX, saveCreds, savedCreds, savedMode, saveMode, toSim, useFitZoom, type Mode, type RemoteCreds } from './util.ts';

type View = { k: 'mode' } | { k: 'create'; mode: Mode } | { k: 'join' } | { k: 'room' };

export interface Boot {
  host: Host | null;
  creds: RemoteCreds | null;
  view: View;
  notice: string | null;
}

export function restoredNotice(doc: RoomDoc, how = '已从存盘恢复'): string {
  const s = doc.state;
  if (s.paused && (s.phase === 'PLAY' || s.phase === 'BONUS')) return `${how}，处于暂停（spec §11）。确认双方时间和票数无误后按 P 继续。`;
  return `${how}（${PHASE_NAME[s.phase]}）。`;
}

export function boot(): Boot {
  // 导览里嵌着的主控台：直接进网址给的房间、拿操作权；把 host 挂在 window 上，导览页（同一个网站）借它读状态、改时间
  const e = embedCreds();
  if (e) {
    const host = new RemoteHost(e.roomId, e.controlKey, { takeover: true });
    (window as unknown as { __srcxCtl?: { host: Host } }).__srcxCtl = { host };
    return { host, creds: e, view: { k: 'room' }, notice: null };
  }
  // 模拟器里：每次都从选模式开始（不接着用本机记着的房间）
  if (SANDBOX) return { host: null, creds: null, view: { k: 'mode' }, notice: null };
  const mode = savedMode();
  if (mode === 'remote') {
    const c = savedCreds();
    // 刷新恢复：不抢操作权（spec S40）。别的设备接管过的话，这里连上是只读，要操作手动「接管」
    if (c) return { host: new RemoteHost(c.roomId, c.controlKey, { takeover: false }), creds: c, view: { k: 'room' }, notice: null };
  }
  if (mode === 'local') {
    const d = loadDoc();
    if (d?.state) {
      const h = new LocalHost(d, true);
      return { host: h, creds: null, view: { k: 'room' }, notice: restoredNotice(h.doc) };
    }
    return { host: null, creds: null, view: { k: 'create', mode: 'local' }, notice: null };
  }
  return { host: null, creds: null, view: { k: 'mode' }, notice: null };
}

type AppDialog = { k: 'import'; doc: RoomDoc } | { k: 'error'; text: string } | null;

export function App({ initial }: { initial?: Boot }) {
  const [b] = useState(() => initial ?? boot());
  const [host, setHost] = useState<Host | null>(b.host);
  const hostRef = useRef<Host | null>(b.host);
  const [hostKey, setHostKey] = useState(0);
  const [creds, setCreds] = useState<RemoteCreds | null>(b.creds);
  const [view, setView] = useState<View>(b.view);
  const [notice, setNotice] = useState<string | null>(b.notice);
  const [dlg, setDlg] = useState<AppDialog>(null);
  useFitZoom();

  // 模拟器：房间变了就告诉外面（外面据此开大屏、评委手机的小窗口）
  useEffect(() => {
    if (!SANDBOX) return;
    toSim({ kind: 'room', mode: host?.mode ?? null, creds: host?.mode === 'remote' ? creds : null });
  }, [host, creds]);
  // 模拟器：开了观众投票的房间，把观众口令告诉它（它要开观众手机、模拟一群观众）
  useEffect(() => {
    if (!SANDBOX || !host || host.mode !== 'remote') return;
    let last = '';
    const tell = () => {
      const k = host.net?.aud?.key ?? '';
      if (k && k !== last) {
        last = k;
        toSim({ kind: 'aud', key: k });
      }
    };
    tell();
    return host.onChange(tell);
  }, [host]);

  const swap = (next: Host | null) => {
    const cur = hostRef.current;
    if (cur && cur !== next) cur.dispose();
    hostRef.current = next;
    setHost(next);
    setHostKey((k) => k + 1);
  };

  const enterLocal = (doc: RoomDoc, restored: boolean, how?: string) => {
    const cur = hostRef.current;
    let h: LocalHost;
    if (cur instanceof LocalHost) {
      cur.replace(doc, restored);
      h = cur;
      setHostKey((k) => k + 1);
    } else {
      h = new LocalHost(doc, restored);
      swap(h);
    }
    saveMode('local');
    setCreds(null);
    setNotice(restored ? restoredNotice(h.doc, how) : null);
    setView({ k: 'room' });
  };

  const createLocal = async (params: Params, text: string): Promise<string | null> => {
    const r = newDoc({ params, topicsText: text, seed: randomSeed(), now: Date.now(), id: `local-${Date.now().toString(36)}` });
    if (!r.ok) return r.message;
    enterLocal(r.doc, false);
    return null;
  };

  const createRemote = async (params: Params, text: string): Promise<string | null> => {
    const r = await createRemoteRoom({ params, topicsText: text });
    if (!r.ok) return r.message;
    const c: RemoteCreds = { roomId: r.roomId, controlKey: r.controlKey, screenKey: r.screenKey, seats: r.seats, colo: r.colo };
    saveCreds(c);
    saveMode('remote');
    setCreds(c);
    setNotice(null);
    swap(new RemoteHost(r.roomId, r.controlKey, { takeover: true }));
    setView({ k: 'room' });
    return null;
  };

  /** 进联网房间。手输的房间号和口令要等服务器认了（收到第一份状态）才记进本机，免得一个错口令盖掉记着的好口令。 */
  const enterRemote = (c: RemoteCreds, takeover: boolean) => {
    setCreds(c);
    setNotice(null);
    const h = new RemoteHost(c.roomId, c.controlKey, { takeover });
    const off = h.onChange(() => {
      if (!h.ready) return;
      saveCreds(c);
      saveMode('remote');
      off();
    });
    swap(h);
    setView({ k: 'room' });
  };

  const leave = async () => {
    const h = hostRef.current;
    if (h && h.mode === 'local') {
      const s = h.peek();
      if (!s.paused && (s.phase === 'PLAY' || s.phase === 'BONUS')) await h.dispatch({ type: 'pause' });
    }
    swap(null);
    saveMode(null);
    setNotice(null);
    setView({ k: 'mode' });
  };

  const importSnap = async () => {
    const text = await pickText('.json,application/json');
    if (!text) return;
    try {
      setDlg({ k: 'import', doc: readSnapshot(text) });
    } catch (e) {
      setDlg({ k: 'error', text: e instanceof Error ? e.message : String(e) });
    }
  };

  let body;
  if (view.k === 'room' && host) {
    body = (
      <RoomView
        key={hostKey}
        host={host}
        creds={creds}
        notice={notice}
        onNotice={setNotice}
        cb={{
          onNewRoom: () => setView({ k: 'create', mode: host.mode }),
          onLeave: () => void leave(),
          onImport: () => void importSnap(),
          onRejoin: () => {
            swap(null);
            setView({ k: 'join' });
          },
        }}
      />
    );
  } else if (view.k === 'create') {
    const cur = host && host.doc.state ? host : null;
    body = (
      <CreateView
        mode={view.mode}
        existing={existingRoom(view.mode, host, creds)}
        onCreate={view.mode === 'local' ? createLocal : createRemote}
        onCancel={() => (cur ? setView({ k: 'room' }) : setView({ k: 'mode' }))}
      />
    );
  } else if (view.k === 'join') {
    body = <JoinView onJoin={(c) => enterRemote(c, true)} onCancel={() => setView({ k: 'mode' })} />;
  } else {
    body = (
      <ModeView
        onLocalNew={() => setView({ k: 'create', mode: 'local' })}
        onLocalContinue={(d) => enterLocal(d, true)}
        onImport={() => void importSnap()}
        onRemoteNew={() => setView({ k: 'create', mode: 'remote' })}
        onRemoteJoin={() => setView({ k: 'join' })}
        onRemoteContinue={(c) => enterRemote(c, false)}
      />
    );
  }

  return (
    <>
      {body}
      {dlg?.k === 'import' ? (
        <ConfirmDialog
          title="导入快照"
          body={`导入的房间：${PHASE_NAME[dlg.doc.state.phase]}，已过 ${dlg.doc.state.clearedCount} 关，日志 ${dlg.doc.log.length} 条。导入后在单机模式里继续，处于暂停${hostRef.current?.mode === 'local' ? '；本机现在的单机房间会被替换' : ''}。`}
          ok="导入并继续"
          run={() => enterLocal(dlg.doc, true, '已从快照导入')}
          onClose={() => setDlg(null)}
        />
      ) : dlg?.k === 'error' ? (
        <Modal title="导入失败" onClose={() => setDlg(null)} onEnter={() => setDlg(null)}>
          <p>{dlg.text}</p>
        </Modal>
      ) : null}
    </>
  );
}

/* ------------------------------------------------------------------ 顶栏（还没进房间时） */

function PlainTop({ children }: { children?: ComponentChildren }) {
  return (
    <header class="pn top">
      <span class="top-id">
        <Stk n="SRCX">主控台</Stk>
        <span class="top-t">双人成行</span>
      </span>
      <span class="top-k">{children}</span>
    </header>
  );
}

/* ------------------------------------------------------------------ 选模式 */

function ModeView(p: {
  onLocalNew: () => void;
  onLocalContinue: (d: RoomDoc) => void;
  onImport: () => void;
  onRemoteNew: () => void;
  onRemoteJoin: () => void;
  onRemoteContinue: (c: RemoteCreds) => void;
}) {
  const [saved] = useState(() => loadDoc());
  const [c] = useState(() => savedCreds());
  const s = saved?.state;
  return (
    <div class="shell">
      <PlainTop />
      <div class="mode">
        <Panel class="mode-p" label={<Eng cn="单机" en="LOCAL · ONE COMPUTER" />}>
          <p class="mode-d">同一台电脑开两个窗口：一个投影大屏、一个主控台。不联网，评委的票由主控代投（数字键 1–9）。用于排练，也是现场网络出问题时的兜底。</p>
          <div class="mode-k">
            {s ? (
              <Key size="l" wide lit="white" onPress={() => p.onLocalContinue(saved!)}>
                继续上次的房间
                <small>
                  {PHASE_NAME[s.phase]} · 已过 {s.clearedCount}/{s.params.targetLevels} 关 · {new Date(s.now).toLocaleString('zh-CN', { hour12: false })}
                </small>
              </Key>
            ) : null}
            <Key size="l" wide onPress={p.onLocalNew}>
              新建单机房间
            </Key>
            <Key wide onPress={p.onImport}>
              导入快照继续
              <small>从联网房间或另一台电脑导出的快照</small>
            </Key>
          </div>
        </Panel>
        <Panel class="mode-p" label={<Eng cn="联网" en="NETWORK · PHONES" />}>
          <p class="mode-d">评委用手机扫码入座、投票；大屏和主控台连房间服务器。换电脑时凭房间号和主控口令接管。</p>
          <div class="mode-k">
            {c ? (
              <Key size="l" wide lit="white" onPress={() => p.onRemoteContinue(c)}>
                回到房间 {c.roomId}
                <small>本机记着的房间（不抢操作权）</small>
              </Key>
            ) : null}
            <Key size="l" wide onPress={p.onRemoteNew}>
              新建联网房间
            </Key>
            <Key wide onPress={p.onRemoteJoin}>
              凭房间号和口令接管
              <small>换电脑、主控电脑坏了的时候</small>
            </Key>
          </div>
          <p class="note">房间服务器：{apiBase()}</p>
        </Panel>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ 新建房间 */

/** 建新房会替换掉的那个房间（要确认）：单机是本机存着的房间，联网是本机记着的房间号和口令 */
interface Existing {
  what: string;
  lose: string;
}

function existingRoom(mode: Mode, host: Host | null, creds: RemoteCreds | null): Existing | null {
  if (mode === 'local') {
    const d = host?.mode === 'local' ? host.doc : loadDoc();
    if (!d?.state) return null;
    return {
      what: `本机的单机房间（${PHASE_NAME[d.state.phase]}，已过 ${d.state.clearedCount} 关）`,
      lose: '建新房会丢弃它和它的日志。需要的话先回去导出日志或快照。',
    };
  }
  const c = creds ?? savedCreds();
  if (!c) return null;
  return {
    what: `本机记着的联网房间 ${c.roomId}`,
    lose: '建新房后本机改记新房间。旧房间仍在服务器上，要回去得凭它的房间号和主控口令。',
  };
}

function CreateView({
  mode,
  existing,
  onCreate,
  onCancel,
}: {
  mode: Mode;
  existing: Existing | null;
  onCreate: (p: Params, text: string) => Promise<string | null>;
  onCancel: () => void;
}) {
  const [rawDraft, setDraft] = useState<Draft>(defaultDraft);
  // 单机房间不能开观众投票（观众的手机要连服务器）：表单里开着也按关着建
  const draft: Draft = mode === 'local' && rawDraft.aud.on ? { ...rawDraft, aud: { ...rawDraft.aud, on: false } } : rawDraft;
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const bad = draftError(draft);
  // 改了表单，上一次建房失败的原因就过时了
  useEffect(() => setErr(null), [rawDraft, text]);

  const create = async () => {
    setConfirm(false);
    setBusy(true);
    setErr(null);
    const res = await onCreate(fromDraft(draft).params!, text);
    setBusy(false);
    if (res) setErr(res);
  };
  const submit = () => {
    if (busy) return;
    if (bad) return setErr(bad);
    if (existing) return setConfirm(true);
    void create();
  };
  const latest = useRef({ submit, onCancel, confirm });
  latest.current = { submit, onCancel, confirm };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (latest.current.confirm || e.isComposing) return;
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        latest.current.submit();
      } else if (e.key === 'Escape' && !(e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement)) {
        e.preventDefault();
        latest.current.onCancel();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div class="shell">
      <PlainTop />
      <div class="main is-scroll">
        <div class="cr">
          <Panel class="cr-h">
            <div class="lb-sum">
              <Eng cn={mode === 'local' ? '新建单机房间' : '新建联网房间'} en="NEW ROOM" />
              <span class="note">
                {mode === 'local'
                  ? '房间存在这台电脑的浏览器里；刷新、崩溃重开都能恢复。抽题顺序随机。'
                  : '建好后会给出房间号、主控口令、大屏链接，和每个座位的专属链接、二维码。'}
              </span>
            </div>
            <div class="lb-act">
              <Key hk="Esc" onPress={onCancel}>
                返回
              </Key>
              <Key hk="Ctrl Enter" size="l" lit={bad ? false : 'orange'} off={!!bad || busy} onPress={submit}>
                {busy ? '正在建房…' : '建房'}
              </Key>
            </div>
            {err ? (
              <div class="chk cr-err">
                <Lamp tone="red" on>
                  {mode === 'remote' ? '失败' : '拒绝'}
                </Lamp>
                <span>
                  {err}
                  {mode === 'remote' && /连不上|fetch|network/i.test(err) ? `。房间服务器（${apiBase()}）可能还没上线，或者网络不通；可以先用单机模式。` : ''}
                </span>
              </div>
            ) : null}
            {existing ? (
              <div class="chk">
                <Lamp tone="amber" on>
                  注意
                </Lamp>
                <span>
                  已经有{existing.what}。{existing.lose}
                </span>
              </div>
            ) : null}
          </Panel>
          <div class="cr-cols">
            <ParamsPanel draft={rawDraft} setDraft={setDraft} mode={mode} />
            <TopicsPanel text={text} setText={setText} />
          </div>
        </div>
      </div>
      {confirm ? (
        <ConfirmDialog
          title="新建房间"
          body={`已经有${existing?.what ?? '一个房间'}。${existing?.lose ?? ''}`}
          ok={mode === 'local' ? '丢弃旧房间并建房' : '建新房间'}
          run={() => void create()}
          onClose={() => setConfirm(false)}
        />
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ 凭口令接管（spec §10.1 换电脑） */

function JoinView({ onJoin, onCancel }: { onJoin: (c: RemoteCreds) => void; onCancel: () => void }) {
  const old = savedCreds();
  const [room, setRoom] = useState(old?.roomId ?? '');
  const [key, setKey] = useState('');
  const ok = room.trim() && key.trim();
  const go = () => {
    if (!ok) return;
    const r = room.trim();
    const k = key.trim();
    onJoin(old && old.roomId === r && old.controlKey === k ? old : { roomId: r, controlKey: k });
  };
  return (
    <div class="shell">
      <PlainTop />
      <div class="mode">
        <Panel class="mode-p join" label={<Eng cn="凭口令接管" en="TAKE OVER · §10.1" />}>
          <form
            class="join-f"
            onSubmit={(e) => {
              e.preventDefault();
              go();
            }}
            onKeyDown={(e) => {
              // 两个输入框、没有 submit 按钮时浏览器不会回车提交，这里自己接
              if (e.key === 'Enter' && !e.isComposing) {
                e.preventDefault();
                go();
              } else if (e.key === 'Escape') onCancel();
            }}
          >
            <label class="pf-row">
              <span class="pf-l">房间号</span>
              <input class="inp num" value={room} autoFocus onInput={(e) => setRoom((e.target as HTMLInputElement).value)} />
            </label>
            <label class="pf-row">
              <span class="pf-l">主控口令</span>
              <input class="inp num" value={key} onInput={(e) => setKey((e.target as HTMLInputElement).value)} />
            </label>
            <p class="note">接管后，原来的主控台变成只读。计时在服务器上照常进行，不受影响。</p>
            <div class="dlg-act">
              <Key hk="Esc" onPress={onCancel}>
                返回
              </Key>
              <Key hk="Enter" lit={ok ? 'orange' : false} off={!ok} onPress={go}>
                接管
              </Key>
            </div>
          </form>
        </Panel>
      </div>
    </div>
  );
}
