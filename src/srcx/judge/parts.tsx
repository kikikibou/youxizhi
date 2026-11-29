/**
 * 评委手持面板的零件：灯钮键帽、票位、保护罩、票数条 / 引信、玻璃屏、编号标签、紧固件。
 * 长相按 src/srcx/DESIGN.md（白色飞船操作台），缩到手机上：零件少、键大、字大。
 */

import type { ComponentChildren } from 'preact';
import type { Bar as BarModel, Slot, Tone } from './view.ts';

const cx = (...xs: (string | false | null | undefined)[]) => xs.filter(Boolean).join(' ');

/** 自锁紧固件（圆头、六角凹槽）。只放在面板四角。 */
export function Fasteners() {
  return (
    <>
      <span class="dz tl" aria-hidden="true">
        <i style={{ transform: 'rotate(12deg)' }} />
      </span>
      <span class="dz tr" aria-hidden="true">
        <i style={{ transform: 'rotate(41deg)' }} />
      </span>
      <span class="dz bl" aria-hidden="true">
        <i style={{ transform: 'rotate(-17deg)' }} />
      </span>
      <span class="dz br" aria-hidden="true">
        <i style={{ transform: 'rotate(28deg)' }} />
      </span>
    </>
  );
}

/** 等宽格子里的数字：跳秒时不晃（DESIGN.md Digits）。 */
export function Digits({ text, class: cls }: { text: string; class?: string }) {
  return (
    <span class={cx('dg', cls)} aria-label={text}>
      {Array.from(text).map((ch, i) => (
        <span key={i} class={ch === ':' ? 'dg-c' : ch === '/' ? 'dg-s' : 'dg-d'} aria-hidden="true">
          {ch}
        </span>
      ))}
    </span>
  );
}

/** 编号标签：左边黑底编号块，右边白底名字。 */
export function Sticker({ no, children }: { no: string; children: ComponentChildren }) {
  return (
    <span class="stk">
      <b>{no}</b>
      <span>{children}</span>
    </span>
  );
}

/**
 * 灯钮：凹槽里的白键帽，中间一块烟色透镜窗。不亮时只看得见灰色刻字；亮起时整窗透出灯色，字变成同色系的深色。
 */
export function Lamp(props: {
  tone: Tone;
  lit: boolean;
  blink?: boolean;
  class?: string;
  children: ComponentChildren;
}) {
  return (
    <span class={cx('lamp', props.lit && 'is-lit', props.blink && 'is-blink', props.class)} data-tone={props.tone}>
      <span class="cap">
        <span class="spill" />
        <span class="lens">
          <span class="lens-on" />
          <span class="legend">{props.children}</span>
        </span>
      </span>
    </span>
  );
}

/** 橙色翻盖保护罩：closed = 扣下来罩住下面的键；打开时翻上去，只看得见罩子内侧窄窄一条。 */
export function Guard({ closed }: { closed: boolean }) {
  return (
    <span class={cx('guard', closed ? 'is-closed' : 'is-open')} aria-hidden="true">
      <span class="guard-frame" />
      <span class="guard-cover">
        <span class="guard-tab" />
      </span>
      <span class="guard-hinge" />
    </span>
  );
}

/** 一个票位：有票 = 蓝色透镜亮；回充中 = 透镜从下往上渐渐亮起来；已用 = 暗。 */
export function SlotKey({ slot, index, blank }: { slot: Slot; index: number; blank?: boolean }) {
  const p = slot.kind === 'charging' ? slot.progress : 0;
  const label = blank ? '—' : slot.kind === 'ready' ? '有票' : slot.kind === 'charging' ? (slot.stalled ? '回充暂停' : '回充中') : '已用';
  return (
    <span class={cx('slot-col', `k-${slot.kind}`)} role="img" aria-label={`第 ${index + 1} 票：${label}`}>
      <span
        class={cx('lamp', 'slot', slot.kind === 'ready' && 'is-lit', `k-${slot.kind}`, slot.stalled && 'is-stalled')}
        data-tone="blue"
        style={{ '--p': p.toFixed(3) }}
      >
        <span class="cap">
          <span class="spill" />
          <span class="lens">
            <span class="lens-on" />
            <span class="lens-fill" />
            <span class="slot-bar" />
          </span>
        </span>
      </span>
      <span class="slot-label" aria-hidden="true">
        {label}
      </span>
    </span>
  );
}

/** 票数条 / 引信：同一排键帽的两种状态（DESIGN.md）。闯关时亮蓝、到「过线」标记为止；奖励时间亮琥珀，从第 1 格往右烧。 */
export function Bar({ bar, lastCell }: { bar: BarModel; lastCell: boolean }) {
  if (!bar.cells) {
    // 格子太多（maxCells > 40）时画成一根连续的条
    return (
      <div class={cx('bar', 'bar-cont', `mode-${bar.mode}`, lastCell && 'is-last')} aria-hidden="true">
        <span class="bar-fill" style={{ width: `${Math.max(0, Math.min(1, bar.fill)) * 100}%` }} />
        {bar.mark !== null && <span class="bar-mark" style={{ left: `${bar.mark * 100}%` }} />}
      </div>
    );
  }
  const n = bar.cells.length;
  let last = -1;
  if (lastCell) for (let i = n - 1; i >= 0; i--) if (bar.cells[i].kind === 'fuse') { last = i; break; }
  return (
    <div class={cx('bar', `mode-${bar.mode}`)} style={{ '--n': String(n) }} aria-hidden="true">
      {bar.cells.map((c, i) => (
        <span
          key={i}
          class={cx('cell', `c-${c.kind}`, c.burn > 0 && c.burn < 1 && 'is-burning', i === last && 'is-last', bar.mode === 'vote' && i === bar.of - 1 && 'is-th')}
          style={c.burn > 0 && c.burn < 1 ? { '--b': c.burn.toFixed(3) } : undefined}
        >
          <span class="cell-on" />
          <span class="cell-red" />
          <span class="ember" />
        </span>
      ))}
    </div>
  );
}
