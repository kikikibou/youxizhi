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
export { audienceAny, audienceCountsIn, audienceMode, audienceNeeds, checkParams, DEFAULT_PARAMS, likeWeights, threshold, topicThreshold } from './params.ts';
export {
  ALARM_MS,
  CARD_INFO,
  CARD_MS,
  CAT_EN,
  CAT_NAME,
  HOLD_MS,
  alarming,
  cardText,
  crossTotal,
  curEvent,
  doubleOn,
  eligibleCards,
  eventsOn,
  eventView,
  fuseFrozen,
  holding,
  lastEvent,
  lockedSide,
  platinumNeed,
  platinumOn,
  platinumWait,
  raisedThreshold,
  speakRate,
  stanceSwapped,
  windowCount,
} from './events.ts';
export type { CardInfo, EventCat, EventStage, EventView } from './events.ts';
export { DEFAULT_EVENTS, EVENT_CARDS, eventParams } from './params.ts';
export type * from './types.ts';
