/**
 * 规则动画里几块「纯画面」的字：第 11 章的搜索框、第 12 章主办方的可选项。
 * 旁白（字幕）在 steps.ts，照站主改过的文案（2026-12-05《介绍动画》）。
 */

import { DEFAULT_PARAMS as P } from '../engine/index.ts';

/** 第 11 章：去视频网站搜比赛视频（不点名哪个平台：文案只说「视频网站平台」） */
export const SEARCH = {
  query: '新国辩组委会',
  title: '「双人成行」辩论赛 · 比赛视频',
  meta: '新国辩组委会 · 赛制规则设计者 · 官方号',
};

/** 第 12 章：主办方能打开、能改的东西。前两行是文案里点到的两个选项，后面是建房时能改的设置（数字是这场演示的默认值） */
export const OPTION_ROWS: { label: string; sub: string; value: string; toggle: boolean }[] = [
  { label: '大众投票', sub: '按比例计入评委票数', value: '', toggle: true },
  { label: '观众推荐辩题', sub: '观众投票，推荐想让辩手打的辩题', value: '', toggle: true },
  { label: '每人初始时间', sub: '', value: `${P.initialTime / 60} 分钟`, toggle: false },
  { label: '闯关数', sub: '', value: `${P.targetLevels} 关`, toggle: false },
  { label: '评委', sub: '', value: `${P.judgeCount} 位 · 每题 ${P.maxVotes} 票`, toggle: false },
  { label: '突发事件', sub: '选哪几张卡、多久来一张', value: '', toggle: true },
];
