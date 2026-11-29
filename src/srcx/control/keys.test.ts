/** 主控台热键：站主定的发言键（逗号 / 句号 / 空格 / P），键帽上印的和按键对得上 */

import { describe, expect, it } from 'vitest';
import type { State } from '../engine/index.ts';
import { hotkeyLabel, intentFor, keyToAction, swapTarget, type KeyLike } from './keys.ts';

const k = (code: string, shift = false): KeyLike => ({ key: '', code, shiftKey: shift, ctrlKey: false, metaKey: false, altKey: false });
const st = (phase: State['phase'], speaker: State['speaker']) => ({ phase, speaker }) as unknown as State;

describe('发言键', () => {
  it('逗号正方、句号反方、空格换人、N 无人、P 暂停', () => {
    expect(keyToAction(k('Comma'))).toEqual({ kind: 'speaker', speaker: 'pro' });
    expect(keyToAction(k('Period'))).toEqual({ kind: 'speaker', speaker: 'con' });
    expect(keyToAction(k('Space'))).toEqual({ kind: 'swap' });
    expect(keyToAction(k('KeyN'))).toEqual({ kind: 'speaker', speaker: 'none' });
    expect(keyToAction(k('KeyP'))).toEqual({ kind: 'pause' });
  });

  it('Shift+逗号 / Shift+句号 跳题；A / L 还当别名', () => {
    expect(keyToAction(k('Comma', true))).toEqual({ kind: 'skip', side: 'pro' });
    expect(keyToAction(k('Period', true))).toEqual({ kind: 'skip', side: 'con' });
    expect(keyToAction(k('KeyA'))).toEqual({ kind: 'speaker', speaker: 'pro' });
    expect(keyToAction(k('KeyL', true))).toEqual({ kind: 'skip', side: 'con' });
  });

  it('键帽上印的键按下去就是这个操作', () => {
    const codeOf: Record<string, string> = { ',': 'Comma', '.': 'Period', Space: 'Space', N: 'KeyN', P: 'KeyP' };
    for (const a of [
      { kind: 'speaker', speaker: 'pro' },
      { kind: 'speaker', speaker: 'con' },
      { kind: 'speaker', speaker: 'none' },
      { kind: 'swap' },
      { kind: 'pause' },
    ] as const) {
      expect(keyToAction(k(codeOf[hotkeyLabel(a)]))).toEqual(a);
    }
    expect(keyToAction(k('Comma', hotkeyLabel({ kind: 'skip', side: 'pro' }).startsWith('⇧')))).toEqual({ kind: 'skip', side: 'pro' });
    expect(keyToAction(k('Period', hotkeyLabel({ kind: 'skip', side: 'con' }).startsWith('⇧')))).toEqual({ kind: 'skip', side: 'con' });
  });
});

describe('空格换人', () => {
  it('正方在说换反方，反方在说换正方', () => {
    expect(swapTarget(st('PLAY', 'pro'), null)).toBe('con');
    expect(swapTarget(st('BONUS', 'con'), 'pro')).toBe('pro');
  });

  it('没人在说时，让上一位的对方开始；不知道上一位就提示', () => {
    expect(swapTarget(st('PLAY', 'none'), 'con')).toBe('pro');
    expect(swapTarget(st('PLAY', 'none'), 'pro')).toBe('con');
    expect(intentFor({ kind: 'swap' }, st('PLAY', 'none'), 'v', null).to).toBe('hint');
    expect(intentFor({ kind: 'swap' }, st('PLAY', 'none'), 'v', 'pro')).toEqual({ to: 'engine', event: { type: 'setSpeaker', speaker: 'con' } });
  });

  it('不在闯关或奖励时间里只给提示', () => {
    expect(intentFor({ kind: 'swap' }, st('DRAW', 'none'), 'v', 'pro').to).toBe('hint');
  });
});
