/**
 * 几何（照样张 13 / 07）。舞台固定 1920 × 1080。
 * 会随参数变的部分（票数条格数、过线标记、评委人数和面板模式）在这里算好，参数变了就整台重建。
 */

import { threshold, type Params } from '../engine/index.ts';

export const W = 1920;
export const H = 1080;

/** 一票的光从评委跑到票数条要多久（毫秒） */
export const ARR = 110;
/** 发言方的时间剩这么多毫秒以内开始倒数（数字变红、每秒跳一下、告警灯闪；站主 2026-11-29 要从 5 秒开始） */
export const FINAL_MS = 5000;

/* 票数条 */
export const CX0 = 422;
export const CY = 660;
export const CH = 96;
/** 票数条下面带刻度的光导 */
export const FY = 772;
/** 评委总线 */
export const BUS = 868;
/** 评委位上沿 */
export const JLY = 892;
/** 交输光导：正方屏、反方屏底下的竖管 x，中控条里横管的 y */
export const RX = { pro: 462, con: 1458 } as const;
export const XFY = 430;

/* 计时屏数字：每位固定宽度的格子（十位、个位、冒号、十位、个位） */
export const DCW = 156;
export const DCC = 76;
export const DX0 = 31;
export const DCELL = [DX0, DX0 + DCW, DX0 + 2 * DCW, DX0 + 2 * DCW + DCC, DX0 + 3 * DCW + DCC];
export const DCWS = [DCW, DCW, DCC, DCW, DCW];
/** 计时屏玻璃 */
export const GLASS_W = 762;
export const GLASS_H = 250;
/** 数字笔画中心在玻璃里的高度 */
export const DIGIT_CY = 120;
/** 数字笔画高度（≥ 180px，样张是 189） */
export const DIGIT_H = 189;

export type JudgePanel = Params['judgePanel'];

export interface JudgeGeo {
  /** 组的左沿 */
  gx: number;
  /** 这位评委的竖光导 x */
  rx: number;
}

export interface Layout {
  key: string;
  judgeCount: number;
  maxVotes: number;
  maxCells: number;
  threshold: number;
  targetLevels: number;
  panel: JudgePanel;
  remote: boolean;
  /** 票数格 */
  cp: number;
  cw: number;
  judges: JudgeGeo[];
}

export function makeLayout(p: Params, remote: boolean): Layout {
  const n = p.judgeCount;
  const maxCells = p.maxCells;
  const span = 30 * 36; // 样张：30 格 × 36
  const cp = maxCells <= 30 ? 36 : Math.max(12, Math.floor(span / maxCells));
  const cw = cp - 4;
  const judges: JudgeGeo[] = [];
  if (p.judgePanel === 'named') {
    const c = Math.min(1808 / n, 262);
    const x0 = 56 + (1808 - c * n) / 2;
    for (let i = 0; i < n; i++) {
      const gx = Math.round(x0 + c * i + (c - 146) / 2);
      judges.push({ gx, rx: gx + 126 });
    }
  } else if (p.judgePanel === 'anonymous') {
    const gw = 166;
    const c = Math.min(1808 / n, 250);
    const x0 = 56 + (1808 - c * n) / 2;
    for (let i = 0; i < n; i++) {
      const gx = Math.round(x0 + c * i + (c - gw) / 2);
      judges.push({ gx, rx: gx + gw / 2 });
    }
  }
  const l: Omit<Layout, 'key'> = {
    judgeCount: n,
    maxVotes: Math.max(1, Math.min(3, p.maxVotes)),
    maxCells,
    threshold: threshold(p),
    targetLevels: p.targetLevels,
    panel: p.judgePanel,
    remote,
    cp,
    cw,
    judges,
  };
  return { ...l, key: [n, l.maxVotes, maxCells, l.threshold, p.targetLevels, p.judgePanel, remote ? 1 : 0].join('|') };
}

export const cellX = (L: Layout, i: number) => CX0 + i * L.cp;
export const cellCx = (L: Layout, i: number) => CX0 + i * L.cp + L.cw / 2;
/** 引信光导的右端（第 n 格的右沿） */
export const cellEnd = (L: Layout, n: number) => CX0 + n * L.cp - 4;
/** 过线标记 x */
export const markX = (L: Layout) => CX0 + L.threshold * L.cp - 2;
