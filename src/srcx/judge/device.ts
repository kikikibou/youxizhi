/**
 * 手机上的小事：票号、复制链接、震动、防锁屏。全部按「微信内置浏览器 + 手机系统浏览器」都能用来写，
 * 哪一样不支持就安静地跳过，不影响投票。
 */

/** 每按一次生成一个新的票号（spec §6.1）。老的微信内核可能没有 crypto.randomUUID，所以自己拼。 */
export function newVoteId(): string {
  try {
    const b = new Uint8Array(12);
    crypto.getRandomValues(b);
    return 'v' + Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  } catch {
    return 'v' + Math.random().toString(36).slice(2) + Date.now().toString(36);
  }
}

/** 复制一段文字。先用剪贴板接口，不行（微信里常见）再用老办法；都不行返回 false，界面上把链接摆出来让人长按复制。 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* 换老办法 */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;font-size:16px';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

/** 震动（iOS 不支持，安卓上要先点过页面才生效）。 */
export function buzz(pattern: number[]) {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* 不支持就算了 */
  }
}

/**
 * 防锁屏：评委第一次按投票键时申请，回到前台时补申请。手机锁屏会掐断连接，下一票就要等重连。
 * 不支持（老 iOS、部分微信内核）就算了。
 */
let wanted = false;
let sentinel: { release(): Promise<void> } | null = null;

export function keepAwake() {
  wanted = true;
  void acquire();
}

async function acquire() {
  if (!wanted || sentinel || document.hidden) return;
  try {
    const wl = (navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<EventTarget & { release(): Promise<void> }> } }).wakeLock;
    if (!wl) return;
    const s = await wl.request('screen');
    sentinel = s;
    s.addEventListener('release', () => {
      sentinel = null;
    });
  } catch {
    /* 没批准或不支持 */
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void acquire();
  });
}
