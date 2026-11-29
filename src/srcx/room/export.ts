/** 事件日志导出（spec §12：JSON 和 CSV）和状态快照的导出 / 导入（spec §11：单机模式里导入继续）。 */

import type { LogEntry, RoomDoc } from './doc.ts';

export function logJson(doc: RoomDoc): string {
  return JSON.stringify({ room: doc.id, exportedAt: new Date().toISOString(), log: doc.log }, null, 1);
}

/** CSV：每行一个事件。payload 里常用的字段单独成列，其余整段放进最后一列。Excel 打开不乱码（带 BOM）。 */
export function logCsv(doc: RoomDoc): string {
  const cols = ['seq', 'serverTime', 'time', 'type', 'seat', 'side', 'phase', 'speaker', 'speaker3sAgo', 'manual', 'payload'];
  const esc = (v: unknown) => {
    const s = v === undefined || v === null ? '' : typeof v === 'string' ? v : JSON.stringify(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = doc.log.map((e: LogEntry) => {
    const p = e.payload as Record<string, unknown>;
    return [
      e.seq,
      e.serverTime,
      new Date(e.serverTime).toISOString(),
      e.type,
      p.seat,
      p.side,
      p.phase,
      p.speaker,
      p.speaker3sAgo,
      p.manual ? 'manual' : '',
      p,
    ]
      .map(esc)
      .join(',');
  });
  return '﻿' + [cols.join(','), ...rows].join('\n');
}

export function snapshotJson(doc: RoomDoc): string {
  return JSON.stringify({ kind: 'srcx-snapshot', v: 1, doc });
}

export function readSnapshot(text: string): RoomDoc {
  const o = JSON.parse(text);
  if (!o || o.kind !== 'srcx-snapshot' || !o.doc?.state) throw new Error('这不是双人成行的状态快照');
  return o.doc as RoomDoc;
}
