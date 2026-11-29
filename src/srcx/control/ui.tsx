/**
 * 主控台的零件：和大屏同一个白色飞船操作台世界（src/srcx/DESIGN.md）——白面板、坐在凹槽里的键帽、烟色透镜灯、深色玻璃屏、编号标签。
 * 主控台是工作台，零件小一号、排得密，但每个零件仍然是实物：键帽上印着它的热键。
 */

import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';

export type Tone = 'white' | 'blue' | 'amber' | 'green' | 'red' | 'orange';

/* ------------------------------------------------------------------ 键帽 */

export interface KeyProps {
  /** 印在键帽上的热键（没有就不印） */
  hk?: string;
  children: ComponentChildren;
  /** 灯亮着（颜色按 DESIGN.md 的意思） */
  lit?: Tone | false;
  /** 这个状态下用不了：画成备用键帽的灰；仍然可以按（引擎会说明为什么不行） */
  off?: boolean;
  /** 上膛：等第二下确认（保护罩橙） */
  armed?: boolean;
  /** 只读（联网时没有操作权）：真的按不下去 */
  locked?: boolean;
  size?: 's' | 'm' | 'l';
  wide?: boolean;
  class?: string;
  title?: string;
  onPress: () => void;
}

export function Key(p: KeyProps) {
  const cls = [
    'key',
    p.size ? `key-${p.size}` : '',
    p.wide ? 'key-wide' : '',
    p.lit ? `lit lit-${p.lit}` : '',
    p.off ? 'is-off' : '',
    p.armed ? 'is-armed' : '',
    p.class ?? '',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <button
      type="button"
      class={cls}
      title={p.title}
      disabled={p.locked}
      // 点键帽不抢焦点：焦点留在页面上，热键（尤其 Enter / Space）不会被某个按钮吃掉
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => p.onPress()}
    >
      <span class="cap">
        {p.hk ? <Kbd k={p.hk} /> : null}
        <span class="lg">{p.children}</span>
      </span>
    </button>
  );
}

/** 热键标签：黑底小块，像贴在键帽角上的编号贴纸 */
export function Kbd({ k }: { k: string }) {
  return (
    <span class="hk">
      {k.split(' ').map((part, i) => (
        // 逗号、句号字形太小，单独放大一号
        <kbd key={i} class={part === ',' || part === '.' ? 'pu' : undefined}>
          {part}
        </kbd>
      ))}
    </span>
  );
}

/* ------------------------------------------------------------------ 灯 */

/** 烟色透镜灯：不亮时只露灰色刻字，亮起时整窗透出灯色 */
export function Lamp(p: { tone: Tone; on: boolean; children: ComponentChildren; class?: string; title?: string; blink?: boolean }) {
  return (
    <span class={`lamp ${p.on ? `on on-${p.tone}` : ''} ${p.blink && p.on ? 'blink' : ''} ${p.class ?? ''}`} title={p.title}>
      {p.children}
    </span>
  );
}

/** 一颗小指示灯（日志列表、座位在线） */
export function Dot({ tone }: { tone: Tone | 'off' }) {
  return <i class={`dot dot-${tone}`} aria-hidden="true" />;
}

/* ------------------------------------------------------------------ 标签和面板 */

/** 编号标签：左边黑底编号，右边白底字 */
export function Stk({ n, children, yellow }: { n: string; children?: ComponentChildren; yellow?: boolean }) {
  return (
    <span class={`stk ${yellow ? 'stk-y' : ''} ${children ? '' : 'stk-n'}`}>
      <b>{n}</b>
      {children ? <span class="cn">{children}</span> : null}
    </span>
  );
}

export function Panel(p: { class?: string; children: ComponentChildren; style?: Record<string, string | number>; screws?: boolean; label?: ComponentChildren }) {
  return (
    <section class={`pn ${p.class ?? ''}`} style={p.style}>
      {p.screws === false ? null : <Screws />}
      {p.label ? <header class="pn-h">{p.label}</header> : null}
      {p.children}
    </section>
  );
}

/** 面板四角的紧固件 */
function Screws() {
  return (
    <>
      <i class="dz tl" aria-hidden="true" />
      <i class="dz tr" aria-hidden="true" />
      <i class="dz bl" aria-hidden="true" />
      <i class="dz br" aria-hidden="true" />
    </>
  );
}

/** 面板上的刻字：中文 + 英文小字 */
export function Eng({ cn, en }: { cn: string; en?: string }) {
  return (
    <span class="eng">
      {cn}
      {en ? <span class="eng-en">{en}</span> : null}
    </span>
  );
}

/* ------------------------------------------------------------------ 深色玻璃屏和数字 */

/** 数字放进固定宽度的格子里，跳秒时不晃。底下垫一层没亮的 8 */
export function Digits({ text, ghost, class: cls }: { text: string; ghost?: string; class?: string }) {
  const g = ghost ?? text.replace(/\d/g, '8');
  return (
    <span class={`dgs ${cls ?? ''}`} aria-label={text}>
      <span class="dg-ghost" aria-hidden="true">
        {[...g].map((c, i) => (
          <span key={i} class={c === ':' || c === '.' ? 'dc dc-sep' : 'dc'}>
            {c}
          </span>
        ))}
      </span>
      <span class="dg-lit" aria-hidden="true">
        {[...text].map((c, i) => (
          <span key={i} class={c === ':' || c === '.' ? 'dc dc-sep' : 'dc'}>
            {c}
          </span>
        ))}
      </span>
    </span>
  );
}

export function Glass(p: { class?: string; children: ComponentChildren }) {
  return (
    <div class={`bz ${p.class ?? ''}`}>
      <div class="gls">
        <i class="refl" aria-hidden="true" />
        {p.children}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ 对话框 */

/**
 * 盖在操作台上的一块面板。Esc 关闭；打开时焦点进第一个输入框（没有输入框就留在面板上，Enter 交给 onEnter）。
 * 对话框开着时，全局热键不生效（app.tsx 判断）。
 */
export function Modal(p: {
  title: string;
  en?: string;
  children: ComponentChildren;
  onClose: () => void;
  onEnter?: () => void;
  wide?: boolean;
  tone?: 'guard';
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const first = el.querySelector<HTMLElement>('input:not([type=file]),textarea,select');
    if (first) {
      first.focus();
      if (first instanceof HTMLInputElement) first.select();
    } else el.focus();
  }, []);
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      p.onClose();
    } else if ((e.key === 'Enter' || e.code === 'NumpadEnter') && p.onEnter && !(e.target instanceof HTMLTextAreaElement) && !e.isComposing) {
      e.preventDefault();
      e.stopPropagation();
      p.onEnter();
    }
  };
  return (
    <div class="veil" onMouseDown={(e) => e.target === e.currentTarget && p.onClose()}>
      <div class={`pn dlg ${p.wide ? 'dlg-wide' : ''} ${p.tone === 'guard' ? 'dlg-guard' : ''}`} ref={box} tabIndex={-1} onKeyDown={onKey} role="dialog" aria-label={p.title}>
        <Screws />
        <header class="dlg-h">
          <span class="dlg-t">{p.title}</span>
          {p.en ? <span class="eng-en">{p.en}</span> : null}
          <button type="button" class="dlg-x" onClick={p.onClose} aria-label="关闭">
            Esc
          </button>
        </header>
        <div class="dlg-b">{p.children}</div>
      </div>
    </div>
  );
}
