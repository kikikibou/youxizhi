/** 主控台的对话框：开始比赛、改时间、手动输题、评委人数、热键表、通用确认。对话框开着时全局热键不生效。 */

import { useState } from 'preact/hooks';
import { checkParams, clockText, threshold, type Side, type State } from '../engine/index.ts';
import type { Ctl, PendingSetup } from './ctl.ts';
import { parseClock } from './keys.ts';
import { sideName } from './text.ts';
import { Kbd, Key, Lamp, Modal } from './ui.tsx';

/* ------------------------------------------------------------------ 开始比赛（spec §4.1：评委没坐满也可以开始，要确认） */

export function StartDialog({ s, ctl, onClose, pending }: { s: State; ctl: Ctl; onClose: () => void; pending: PendingSetup | null }) {
  const [busy, setBusy] = useState(false);
  // 有没应用的改动时，按改动后的数说（开始前会先应用）
  const p = pending?.params ?? s.params;
  const pool = pending ? pending.topics : s.pool.length;
  const n = p.judgeCount;
  const net = ctl.host.net;
  const bound = net ? net.seats.filter((x) => x.seat <= n && x.bound).length : 0;
  const online = net ? net.seats.filter((x) => x.seat <= n && x.online).length : 0;
  const go = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (pending && !(await pending.apply())) return;
      if (await ctl.send({ type: 'startMatch' })) onClose();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="开始比赛" en="START MATCH · §4.1" onClose={onClose} onEnter={go} tone="guard">
      <p>
        评委 <b>{n}</b> 位，过线 <b>{threshold(p)}</b> 票；目标 <b>{p.targetLevels}</b> 关；题库 <b>{pool}</b> 题。
      </p>
      {net ? (
        <>
          <p>
            已入座 <b>{bound}</b> / {n} 位，在线 <b>{online}</b> 位。评委没坐满也可以开始；离线的评委由主控代投（数字键 1–{n}）。
          </p>
          {bound >= 3 && bound < n ? (
            <div class="dlg-row">
              <Key size="s" onPress={() => ctl.send({ type: 'setJudgeCount', judgeCount: bound })}>
                把评委人数改成 {bound} 位
              </Key>
              <span class="note">开赛后只能在题与题之间改</span>
            </div>
          ) : null}
        </>
      ) : (
        <p>
          <b>单机模式没有评委手机：票由主控代投</b>，数字键 1–{n} 对应 1–{n} 号座位，⇧ + 数字减票。
        </p>
      )}
      {pending ? (
        <div class="chk">
          <Lamp tone="amber" on>
            注意
          </Lamp>
          <span>参数或题库有改动还没应用：开始前会先应用。</span>
        </div>
      ) : null}
      {pool === 0 ? (
        <div class="chk">
          <Lamp tone="amber" on>
            注意
          </Lamp>
          <span>题库是空的：每一题都要按 I 手动输入。</span>
        </div>
      ) : null}
      <div class="dlg-act">
        <Key hk="Esc" onPress={onClose}>
          取消
        </Key>
        <Key hk="Enter" size="l" lit="orange" onPress={go}>
          {busy ? '正在开始…' : '开始比赛'}
        </Key>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ 改时间（§10.1：直接设定任一方的 remaining） */

export function TimeDialog({ s, ctl, side: side0, onClose }: { s: State; ctl: Ctl; side: Side; onClose: () => void }) {
  const [side, setSide] = useState<Side>(side0);
  const [text, setText] = useState(() => clockText(s[side0].remaining));
  const ms = parseClock(text);
  const choose = (x: Side) => {
    setSide(x);
    setText(clockText(s[x].remaining));
  };
  const go = async () => {
    if (ms === null) return;
    if (await ctl.send({ type: 'setRemaining', side, ms })) onClose();
  };
  return (
    <Modal title="改时间" en="SET REMAINING · §10.1" onClose={onClose} onEnter={go} tone="guard">
      <div
        class="dlg-row"
        onKeyDown={(e) => {
          // 对话框里 , / . 切换哪一方（A / L 也认；输入框只收数字和冒号）
          const pick = e.code === 'Comma' || e.code === 'KeyA' ? 'pro' : e.code === 'Period' || e.code === 'KeyL' ? 'con' : null;
          if (pick && !e.ctrlKey && !e.metaKey && !e.altKey) {
            e.preventDefault();
            choose(pick);
          }
        }}
      >
        {(['pro', 'con'] as Side[]).map((x) => (
          <Key key={x} hk={x === 'pro' ? ',' : '.'} lit={side === x ? 'white' : false} onPress={() => choose(x)}>
            {sideName(x)}
            <small>现在 {clockText(s[x].remaining)}</small>
          </Key>
        ))}
        <input
          class={`inp num tm-in ${ms === null ? 'bad' : ''}`}
          value={text}
          onInput={(e) => setText((e.target as HTMLInputElement).value)}
          aria-label={`${sideName(side)}剩余时间`}
        />
      </div>
      <p class="note">
        写成 分:秒（比如 2:30）或秒数。改成 0 即倒地；倒地方改成正数即复活；读秒中改成正数则读秒取消。可以撤销（Ctrl Z），撤销按差值退回。
      </p>
      <div class="dlg-act">
        <Key hk="Esc" onPress={onClose}>
          取消
        </Key>
        <Key hk="Enter" lit={ms === null ? false : 'orange'} off={ms === null} onPress={go}>
          把{sideName(side)}改成 {ms === null ? '—' : clockText(ms)}
        </Key>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ 手动输题（§8 兜底） */

export function TopicDialog({ ctl, onClose }: { ctl: Ctl; onClose: () => void }) {
  const [text, setText] = useState('');
  const go = async () => {
    if (!text.trim()) return;
    if (await ctl.send({ type: 'setTopic', text })) onClose();
  };
  return (
    <Modal title="手动输题" en="MANUAL TOPIC · §8" onClose={onClose} onEnter={go}>
      <input class="inp" value={text} placeholder="输入一道辩题" maxLength={80} onInput={(e) => setText((e.target as HTMLInputElement).value)} />
      <p class="note">替换当前抽到的题，不算跳题；可以撤销（Ctrl Z）换回上一题。手动输入的题没有立场字。</p>
      <div class="dlg-act">
        <Key hk="Esc" onPress={onClose}>
          取消
        </Key>
        <Key hk="Enter" off={!text.trim()} onPress={go}>
          用这道题
        </Key>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ 评委人数（§3：入场随意改，开赛后只能在题与题之间改） */

export function JudgesDialog({ s, ctl, onClose }: { s: State; ctl: Ctl; onClose: () => void }) {
  const [n, setN] = useState(s.params.judgeCount);
  const p = { ...s.params, judgeCount: n };
  const c = checkParams(p);
  const go = async () => {
    if (!c.ok) return;
    if (n === s.params.judgeCount || (await ctl.send({ type: 'setJudgeCount', judgeCount: n }))) onClose();
  };
  return (
    <Modal title="评委人数" en="JUDGE COUNT · §3" onClose={onClose} onEnter={go}>
      <div
        class="dlg-row"
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
            e.preventDefault();
            setN((x) => Math.min(9, x + 1));
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
            e.preventDefault();
            setN((x) => Math.max(3, x - 1));
          }
        }}
      >
        <Key hk="↓" onPress={() => setN((x) => Math.max(3, x - 1))}>
          少一位
        </Key>
        <input
          class="inp num jc-in"
          value={String(n)}
          onInput={(e) => {
            const v = Number((e.target as HTMLInputElement).value);
            if (Number.isInteger(v) && v >= 1 && v <= 9) setN(v);
          }}
        />
        <Key hk="↑" onPress={() => setN((x) => Math.min(9, x + 1))}>
          多一位
        </Key>
        <span class="note">
          过线 <b>{threshold(p)}</b> 票（现在 {threshold(s.params)}）
        </span>
      </div>
      {!c.ok ? (
        <div class="chk">
          <Lamp tone="red" on>
            拒绝
          </Lamp>
          <span>{c.message}</span>
        </div>
      ) : c.warnings.length ? (
        <div class="chk">
          <Lamp tone="amber" on>
            注意
          </Lamp>
          <span>{c.warnings.join('；')}</span>
        </div>
      ) : null}
      <p class="note">{s.phase === 'LOBBY' ? '入场阶段可以随意改。' : '比赛中只能在题与题之间改，下一题生效。'}改少时去掉编号最大的座位。</p>
      <div class="dlg-act">
        <Key hk="Esc" onPress={onClose}>
          取消
        </Key>
        <Key hk="Enter" off={!c.ok} onPress={go}>
          改成 {n} 位
        </Key>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ 热键表 */

const LEGEND: { group: string; rows: [string, string][] }[] = [
  {
    group: '流程',
    rows: [
      ['Enter', '开始比赛（要确认） / 开始本题 / 下一题 / 确认通关'],
      ['P', '暂停 / 继续（所有计时一起停）'],
      ['R', '重抽（开始本题之前）'],
      ['I', '手动输题（开始本题之前）'],
      ['J', '评委人数（入场或题与题之间）'],
    ],
  },
  {
    group: '发言',
    rows: [
      [',', '正方开始发言（逗号）'],
      ['.', '反方开始发言（句号）'],
      ['Space', '换人：正方 ↔ 反方；没人在说时，让上一位的对方开始'],
      ['N', '无人发言（两边的钟停，读秒照走；要全部停用 P）'],
    ],
  },
  {
    group: '票',
    rows: [
      ['1 – 9', '代投：替这个座位的评委投一票（小键盘也行）'],
      ['⇧ 1 – 9', '减票：撤掉这位评委最近的一票'],
      ['M', '手动票（不属于任何评委，只做应急）'],
      ['⇧ M', '减掉最近一张手动票'],
    ],
  },
  {
    group: '兜底（要确认）',
    rows: [
      ['⇧ ,', '正方跳题：2 秒内按两下'],
      ['⇧ .', '反方跳题：2 秒内按两下'],
      ['G', '强制过关：2 秒内按两下'],
      ['T', '改时间：打开对话框，, / . 选哪一方'],
      ['Ctrl Z', '撤销最近一步（跳题、强制过关、代投、手动票、减票、改时间、重抽、手动输题、随机事件）'],
    ],
  },
  {
    group: '随机事件（设置里开了才有）',
    rows: [
      ['E', '手动出一张：警报 2 秒 + 揭晓 6 秒，期间所有钟停（奖励时间只会抽到 评委回满 / 双倍票 / 引信冻结）'],
      ['Esc', '警报响着（揭晓之前）时取消这张'],
      ['Ctrl Z', '撤销刚揭晓的这张：恢复它改过的过线、票、时间'],
    ],
  },
  {
    group: '其他',
    rows: [
      ['B', '打开大屏窗口：拖到投影上，在那边按 F 全屏（按了大屏才有声音）'],
      ['H 或 ?', '这张热键表'],
      ['Esc', '取消上膛的确认 / 关掉对话框'],
    ],
  },
];

export function LegendDialog({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="热键表" en="HOTKEYS" onClose={onClose} onEnter={onClose} wide>
      <div class="lgd">
        {LEGEND.map((g) => (
          <div class="lgd-g" key={g.group}>
            <div class="lgd-h">{g.group}</div>
            {g.rows.map(([k, t]) => (
              <div class="lgd-r" key={k}>
                <Kbd k={k.replace(/ – /g, '–').replace(/ 或 /, ' ')} />
                <span>{t}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
      <p class="note">在输入框里打字时热键不生效。中文输入法开着也能用（认的是键位）。按住不放不会连发。</p>
    </Modal>
  );
}

/* ------------------------------------------------------------------ 通用确认 */

export function ConfirmDialog({ title, body, ok, run, onClose }: { title: string; body: string; ok: string; run: () => void; onClose: () => void }) {
  const go = () => {
    onClose();
    run();
  };
  return (
    <Modal title={title} onClose={onClose} onEnter={go} tone="guard">
      <p>{body}</p>
      <div class="dlg-act">
        <Key hk="Esc" onPress={onClose}>
          取消
        </Key>
        <Key hk="Enter" lit="orange" onPress={go}>
          {ok}
        </Key>
      </div>
    </Modal>
  );
}

