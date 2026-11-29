/** 主控台的小工具：本机存储、照片压缩、下载文件、复制、屏幕常亮、唯一编号。 */

import { useEffect, useReducer, useState } from 'preact/hooks';
import type { SeatLink } from '../shared/protocol.ts';

/* ------------------------------------------------------------------ 本机存储（主控台自己的，不是房间文档） */

const MODE_KEY = 'srcx:control:mode';
const REMOTE_KEY = 'srcx:control:remote';

export type Mode = 'local' | 'remote';

/** 联网房间的入场凭据。建房的那台电脑还记着大屏口令和座位 token；凭口令加入的只有前两项。 */
export interface RemoteCreds {
  roomId: string;
  controlKey: string;
  screenKey?: string;
  seats?: SeatLink[];
  colo?: string;
}

/**
 * 嵌在「全流程导览」（tour.html）里的主控台：control.html?embed#<凭据 JSON>。
 * 房间从网址来，什么都不往本机存：导览和站主自己用的主控台在同一个网站下，不能盖掉站主记着的房间。
 */
export const EMBED = (() => {
  try {
    return new URLSearchParams(location.search).has('embed');
  } catch {
    return false;
  }
})();
/**
 * 「多窗口模拟器」（sim.html）里的主控台：control.html?sandbox&ns=sim。
 * 和平常一样从选模式开始，但什么都不往本机存（选的模式、联网房间的口令），单机房间另存一份（ns）。
 * 进了房间就把房间信息告诉外面的模拟器（postMessage），「打开大屏」也交给模拟器开一个小窗口。
 */
export const SANDBOX = (() => {
  try {
    return new URLSearchParams(location.search).has('sandbox') && window.parent !== window;
  } catch {
    return false;
  }
})();
export function toSim(msg: Record<string, unknown>) {
  if (!SANDBOX) return;
  try {
    window.parent.postMessage({ srcxSim: true, ...msg }, location.origin);
  } catch {
    /* 外面不是模拟器就算了 */
  }
}

export function embedCreds(): RemoteCreds | null {
  if (!EMBED) return null;
  try {
    const c = JSON.parse(decodeURIComponent(location.hash.slice(1))) as RemoteCreds;
    return c && typeof c.roomId === 'string' && typeof c.controlKey === 'string' ? c : null;
  } catch {
    return null;
  }
}

function get(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function set(key: string, value: string | null) {
  if (EMBED || SANDBOX) return;
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* 存不了就算了：刷新后回到选模式 */
  }
}

export function savedMode(): Mode | null {
  const m = get(MODE_KEY);
  return m === 'local' || m === 'remote' ? m : null;
}
export function saveMode(m: Mode | null) {
  set(MODE_KEY, m);
}
export function savedCreds(): RemoteCreds | null {
  try {
    const raw = get(REMOTE_KEY);
    const c = raw ? (JSON.parse(raw) as RemoteCreds) : null;
    return c && typeof c.roomId === 'string' && typeof c.controlKey === 'string' ? c : null;
  } catch {
    return null;
  }
}
export function saveCreds(c: RemoteCreds | null) {
  set(REMOTE_KEY, c ? JSON.stringify(c) : null);
}

/* ------------------------------------------------------------------ 照片 */

/** 上传的照片在本机缩到长边 ≤ 320px、JPEG 0.8，免得 localStorage 和广播被撑爆。 */
export async function shrinkPhoto(file: File, max = 320, quality = 0.8): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('这不是图片文件');
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * k));
    const h = Math.max(1, Math.round(img.naturalHeight * k));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    if (!g) throw new Error('浏览器不支持画布');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, w, h);
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, w, h);
    return c.toDataURL('image/jpeg', quality);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/* ------------------------------------------------------------------ 文件 */

export function download(name: string, text: string, type: string) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** 文件名里的时间：20261129-1532 */
export function stamp(ms = Date.now()): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

/** 让用户挑一个文件，读成文字 */
export function pickText(accept: string): Promise<string | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = async () => {
      const f = input.files?.[0];
      resolve(f ? await f.text() : null);
    };
    input.click();
  });
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    ta.remove();
    return ok;
  }
}

/* ------------------------------------------------------------------ 编号 */

let counter = 0;
/** 代投 / 手动票的 voteId（spec §6.1：每一票一个唯一编号） */
export function voteId(): string {
  counter += 1;
  const rnd = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10);
  return `ctl-${Date.now().toString(36)}-${counter}-${rnd}`;
}

export function randomSeed(): number {
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) return crypto.getRandomValues(new Uint32Array(1))[0];
  return Math.floor(Math.random() * 2 ** 32);
}

/* ------------------------------------------------------------------ hooks */

/** 比赛进行时保持屏幕常亮（浏览器支持时） */
export function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return;
    let lock: { release: () => Promise<void> } | null = null;
    let stopped = false;
    const request = async () => {
      try {
        if (document.visibilityState === 'visible' && !stopped) {
          lock = await (navigator as unknown as { wakeLock: { request(t: 'screen'): Promise<{ release: () => Promise<void> }> } }).wakeLock.request('screen');
        }
      } catch {
        /* 用户或系统不允许 */
      }
    };
    void request();
    document.addEventListener('visibilitychange', request);
    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', request);
      void lock?.release().catch(() => {});
    };
  }, [on]);
}

/** 每隔 ms 重画一次（读数要连续走） */
export function useTicker(ms: number, on = true): number {
  const [n, bump] = useReducer((x: number) => x + 1, 0);
  useEffect(() => {
    if (!on) return;
    const id = setInterval(bump, ms);
    return () => clearInterval(id);
  }, [ms, on]);
  return n;
}

/** 一个会在 ms 之后自己变回 false 的开关（「已复制」之类的小反馈） */
export function useFlash(ms = 1400): [boolean, () => void] {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!on) return;
    const id = setTimeout(() => setOn(false), ms);
    return () => clearTimeout(id);
  }, [on, ms]);
  return [on, () => setOn(true)];
}

/**
 * 整台按 1366×768 排版，按窗口等比缩放（1920×1080 时约 1.4 倍，1280×720 时约 0.94 倍）。
 * 用 CSS zoom（点击、滚动、文字都按缩放后的尺寸走），shell 的高度用缩放前的像素给，免得 vh 和 zoom 叠加。
 */
export function useFitZoom() {
  useEffect(() => {
    const root = document.documentElement;
    const fit = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const z = Math.min(1.5, Math.max(0.9, Math.min(w / 1366, h / 768)));
      root.style.setProperty('--z', String(z));
      root.style.setProperty('--sh', `${h / z}px`);
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);
}
