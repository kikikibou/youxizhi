/**
 * 主控台和大屏看到的「房间」接口。单机模式（LocalHost）和联网模式（RemoteHost）都实现它，
 * 界面只认这个接口，不关心规则引擎跑在本页还是服务器上。
 */

import type { Emitted, Event, State } from '../engine/index.ts';
import type { RoomDoc, Roster, Stances } from '../room/doc.ts';
import type { AudienceLive, Submission } from '../shared/protocol.ts';

/** 处理一个意图的结果。联网时要等服务器回话，所以一律是 Promise。 */
export interface DispatchResult {
  ok: boolean;
  reason?: string;
  message?: string;
  warnings?: string[];
}

export type HostEvent = Event | { type: 'setPoolText'; text: string };

/** 联网房间才有的信息（单机模式下是 null） */
export interface NetInfo {
  roomId: string;
  /** 连接状态 */
  link: 'connecting' | 'open' | 'reconnecting' | 'closed';
  /** 本机是否拿着操作权（spec §10.1：同一房间只有一个主控有操作权，其他只读） */
  canControl: boolean;
  /** 服务器时间 − 本机时间（毫秒），画面用 Date.now() + offset 当「现在」 */
  offset: number;
  /** 房间实际所在的机房（方案 2.5） */
  colo: string;
  /** 每个座位：是否已绑定手机、是否在线 */
  seats: { seat: number; bound: boolean; online: boolean }[];
  /** 服务器重启后恢复，处于暂停（spec §11） */
  restored: boolean;
  /** 大屏口令（服务器在 hello 里发给主控台） */
  screenKey?: string;
  /** 观众投票实况（开了观众投票的房间才有） */
  aud?: AudienceLive | null;
  /** 观众选题（方案第 12.1 节）：每道题的赞（开了题库点赞的房间）、投稿列表（开了投稿的房间） */
  likes?: Record<string, number>;
  subs?: Submission[];
}

export interface Host {
  readonly mode: 'local' | 'remote';
  /** 最近一份文档。联网时是服务器最近发来的（主控台拿得到完整日志） */
  readonly doc: RoomDoc;
  readonly net: NetInfo | null;
  /** 存盘失败的原因（单机模式 localStorage 满了之类） */
  readonly saveError: string | null;
  dispatch(event: HostEvent): Promise<DispatchResult>;
  setRoster(roster: Roster): Promise<DispatchResult>;
  /** 文档或连接状态变了就回调；emitted 是这次新发出的事件 */
  onChange(cb: (doc: RoomDoc, emitted: Emitted[]) => void): () => void;
  /** 「现在」的状态，只用来显示 */
  peek(): State;
  /** 本机的「现在」换算成服务器时间 */
  now(): number;
  dispose(): void;
}

/** 大屏收到的东西。单机和联网一样。 */
export interface Feed {
  roomId: string;
  state: State;
  roster: Roster;
  stances: Stances;
  /** 这次更新新发出的事件（full 时是最近两分钟的） */
  events: Emitted[];
  full: boolean;
  /** 服务器时间 − 本机时间；单机模式是 0 */
  offset: number;
  /** 观众投票实况（联网、开了观众投票的房间才有） */
  aud?: AudienceLive | null;
}
