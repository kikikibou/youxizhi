/** 「双人成行」规则引擎的出口。单机模式（浏览器）和房间服务器都从这里引用。 */

export { advance, apply, createRoom, nextDeadline } from './engine.ts';
export type { CreateInput } from './engine.ts';
export {
  clockText,
  currentThreshold,
  fuseRemaining,
  fuseTotal,
  graceRemaining,
  inGrace,
  isDown,
  isLowTime,
  lastCellWarning,
  other,
  speakerAt,
} from './derive.ts';
export { checkParams, DEFAULT_PARAMS, threshold } from './params.ts';
export type * from './types.ts';
