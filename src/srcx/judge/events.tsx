/**
 * 评委端的随机事件（方案第 12.2 节）。
 * - EventPlate：辩题屏下面的一块事件牌。警报时整块红色闪、手机震一下；揭晓以后是类别色条、卡名、一句话规则、
 *   右边一个读数（还剩几秒 / 拿到几票 / 过线几票），底下一条进度。解除以后收起来。
 * - CoolRing：白金时刻投票键外面的一圈蓝线，同一位评委两票之间隔几秒，这一圈画满了才能再投。
 */

import { useEffect, useRef } from 'preact/hooks';
import { CARD_MS, CAT_EN, CAT_NAME, type EventView } from '../engine/index.ts';
import { buzz } from './device.ts';
import './events.css';

interface Read {
  big: string;
  unit: string;
  frac: number | null;
}

const sec = (ms: number) => Math.max(0, Math.ceil(ms / 1000 - 1e-6));

function read(e: EventView): Read {
  if (e.stage === 'alarm') return { big: String(Math.max(0, Math.ceil((e.hold - CARD_MS) / 1000))), unit: '秒后揭晓', frac: null };
  if (e.stage === 'card') return { big: String(sec(e.hold)), unit: '秒后继续', frac: e.hold / CARD_MS };
  const frac = e.left !== null && e.span ? e.left / e.span : null;
  switch (e.card) {
    case 'lock':
      return { big: `${e.got ?? 0}/${e.need ?? 0}`, unit: '票解锁', frac: e.need ? (e.got ?? 0) / e.need : null };
    case 'challenge':
      return { big: `${e.got ?? 0}/${e.need ?? 0}`, unit: `票 · 剩 ${sec(e.left ?? 0)} 秒`, frac };
    case 'platinum':
      return { big: `${e.win ?? 0}/${e.winNeed ?? 0}`, unit: `票 / ${e.winSecs ?? 0} 秒`, frac: e.winNeed ? Math.min(1, (e.win ?? 0) / e.winNeed) : null };
    case 'melee': {
      const t = e.turn;
      if (!t || !t.side) return { big: '—', unit: '等发言', frac: null };
      if (t.fast) return { big: '×2', unit: '钟走双倍', frac: null };
      return { big: String(sec(t.of - t.ms)), unit: '秒后双倍', frac: 1 - t.ms / t.of };
    }
    case 'raise':
    case 'lower':
      return { big: String(e.thr ?? ''), unit: '票过线', frac: null };
    case 'swap':
      return { big: '⇄', unit: '到本题结束', frac: null };
    default:
      return e.left !== null ? { big: String(sec(e.left)), unit: '秒', frac } : { big: '', unit: '', frac: null };
  }
}

export function EventPlate({ e }: { e: EventView | null }) {
  // 警报一响就震一下（和最后一格的告警震法不同：两短一长）
  const alarm = e?.stage === 'alarm';
  const was = useRef(false);
  useEffect(() => {
    if (alarm && !was.current) buzz([90, 70, 90, 70, 260]);
    was.current = alarm;
  }, [alarm]);

  if (!e) return null;
  if (e.stage === 'alarm') {
    const r = read(e);
    return (
      <div class="evj evj-alarm" role="alert">
        <span class="evj-glass">
          <span class="evj-hz" aria-hidden="true" />
          <span class="evj-beacon" aria-hidden="true">
            <i />
          </span>
          <span class="evj-txt">
            <b>随机事件</b>
            <small>全场停表 · 马上揭晓</small>
          </span>
          <span class="evj-read">
            <b>{r.big}</b>
            <small>{r.unit}</small>
          </span>
          <span class="evj-hz evj-hz-r" aria-hidden="true" />
        </span>
      </div>
    );
  }
  const info = e.info!;
  const r = read(e);
  return (
    <div class={`evj evj-${e.stage} k-${info.cat}`} role="status" aria-label={`随机事件：${info.name}。${e.line}`}>
      <span class="evj-glass">
        <span class="evj-stripe" aria-hidden="true" />
        <span class="evj-txt">
          <span class="evj-tag">
            <em>{CAT_NAME[info.cat]}</em>
            <i>{CAT_EN[info.cat]}</i>
          </span>
          <b>{info.name}</b>
          <small>{e.line}</small>
        </span>
        <span class="evj-read" aria-hidden="true">
          <b>{r.big}</b>
          <small>{r.unit}</small>
        </span>
        {r.frac !== null && (
          <span class="evj-bar" aria-hidden="true">
            <i style={{ transform: `scaleX(${Math.max(0, Math.min(1, r.frac)).toFixed(3)})` }} />
          </span>
        )}
      </span>
    </div>
  );
}

/** 白金时刻的冷却圈：wait = 还要等多少毫秒，gap = 一共隔多少毫秒。从正上方顺时针画满一圈就能再投。不在白金时刻不画。 */
export function CoolRing({ on, wait, gap }: { on: boolean; wait: number; gap: number }) {
  if (!on) return null;
  const f = gap > 0 ? Math.max(0, Math.min(1, 1 - wait / gap)) : 1;
  return <span class={wait > 0 ? 'cool is-wait' : 'cool is-ready'} aria-hidden="true" style={{ '--f': f.toFixed(3) }} />;
}
