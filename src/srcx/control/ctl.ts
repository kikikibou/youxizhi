/** 主控台各块界面共用的「操作入口」类型。实现在 app.tsx。 */

import type { Side } from '../engine/index.ts';
import type { Host } from '../transport/host.ts';
import type { Action, Armed } from './keys.ts';
import type { RemoteCreds } from './util.ts';

export type MsgKind = 'reject' | 'warn' | 'info' | 'ok';

export interface Msg {
  id: number;
  kind: MsgKind;
  text: string;
  at: number;
}

export type DialogState =
  | { k: 'start' }
  | { k: 'time'; side: Side }
  | { k: 'topic' }
  | { k: 'judges' }
  | { k: 'legend' }
  | { k: 'roster' }
  | { k: 'room' }
  | { k: 'qr'; seat: number }
  /** 观众二维码（放大） */
  | { k: 'audqr' }
  /** 观众选题：待审的投稿、点赞榜（方案第 12.1 节） */
  | { k: 'picks' }
  | { k: 'confirm'; title: string; body: string; ok: string; run: () => void };

/** 入场阶段表单里还没应用的改动：开始比赛前先应用；确认框里按改动后的数显示 */
export interface PendingSetup {
  apply: () => Promise<boolean>;
  params: import('../engine/index.ts').Params | null;
  topics: number;
}

export interface Ctl {
  host: Host;
  /** 和按热键走同一条路：按两下确认、对话框、发给引擎、拒绝时提示 */
  act(a: Action): void;
  /** 直接发一个意图（对话框确认之后用）。返回是否成功 */
  send(ev: Parameters<Host['dispatch']>[0]): Promise<boolean>;
  open(d: DialogState): void;
  msg(kind: MsgKind, text: string): void;
  armed: Armed | null;
  /** 某个键帽刚被按过：亮一下（来票蓝、被拒红） */
  flashOf(id: string): 'blue' | 'red' | null;
  /** 联网时没有操作权：整个操作区只读 */
  locked: boolean;
  creds: RemoteCreds | null;
  /** 题号 → 题目文字（日志里显示用） */
  topicText(id: string): string | undefined;
  /** 本题里上一位发言的是谁（空格换人用；没人说过是 null） */
  lastSpeaker: Side | null;
}
