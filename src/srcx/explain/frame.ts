/**
 * 规则动画的一帧：画面上每一样东西此刻的样子。每一帧都从 blank() 重新开始，由「第几步 + 这一步的第几秒」算出来，
 * 不留上一帧的状态：暂停、倒回、跳章节都不会留下残影（和大屏「由时间算出画面」同一个思路）。
 * 这个文件不碰 DOM，Node 里也能跑（算总时长、核对数字用）。
 */

/* ------------------------------------------------------------------ 布局（1920 × 1080 舞台） */

export const W = 1920;
export const H = 1080;

/** 票数条：30 格，从 x 330 起，每格 42（36 宽 + 6 缝） */
export const BAR = { x: 330, y: 632, pitch: 42, cell: 36, h: 66, n: 30 };
export const cellX = (i: number) => BAR.x + i * BAR.pitch + BAR.cell / 2;
export const cellY = BAR.y + BAR.h / 2;

/** 评委：7 位，中心 x 420 起每 180 一位；票位在人像下面 */
export const JUDGE = { x0: 420, pitch: 180, headY: 774, lampY: 857 };
export const judgeX = (i: number) => JUDGE.x0 + i * JUDGE.pitch;
export const lampX = (i: number, k: number) => judgeX(i) + (k - 1) * 30;

/** 双方：正方在左、反方在右（窗口、计时屏的中心） */
export const SIDE_X = { pro: 290, con: 1630 };
export const CLOCK_Y = 521;
export const WINDOW_Y = 290;

/** 关卡灯：第 i 盏（从 0 数）的中心 */
export const levelX = (i: number) => 638 + i * 92;
export const LEVEL_Y = 304;

/**
 * 右边那台评委的手机（舞台坐标，不跟镜头走）：里面的评委端按 390 × 772 排版，缩到 k 倍放进屏幕，外面一圈 pad 宽的机身。
 * 出现手机的几章，镜头（CAM_P）把其余的画面缩小、往左挪，给它让出右边一条。
 */
export const PHONE = { x: 1552, y: 178, w: 390, h: 772, k: 0.846, pad: 9 };
/** 评委端画面里几块的位置（页面坐标：上沿 y、高）：票数条、我的票、投票键 */
export const PHONE_HL = { bar: [286, 92], votes: [402, 150], button: [558, 152] } as const;

/* ------------------------------------------------------------------ 帧 */

export type Tone = 'ink' | 'white' | 'blue' | 'amber' | 'heal' | 'green' | 'red' | 'orange';
export type ClockTone = 'n' | 'heal' | 'last' | 'down';
export type BannerKind = 'cross' | 'clear' | 'perfect' | 'won' | 'lost';

export interface SideF {
  /** 整块（窗口、名牌、计时屏）的不透明度 */
  o: number;
  /** 从外面滑进来：0 = 在位，1 = 在画面外 */
  slide: number;
  /** 发言中（白框、说话气泡） */
  speak: number;
  /** 剩余时间（秒）；null = 不显示计时屏 */
  clock: number | null;
  /** 计时屏的不透明度（第一次出现时淡入） */
  clockO: number;
  tone: ClockTone;
  /** 最后 5 秒的跳动（0–1） */
  pulse: number;
  /** 倒地：人像压暗、歪下去（0–1） */
  down: number;
  /** 复活灯（0–1） */
  revive: number;
  /** 说话气泡上打叉（不能发言） */
  noSpeak: number;
  /** 跳题牌：null = 不显示 */
  skip: null | 'avail' | 'used';
  /** 突发事件「立场互换」：名牌上的立场对调（0–1） */
  swapped: number;
  /** 突发事件「发言锁定」：窗口上的锁牌 */
  lock: { o: number; text: string; got: number; need: number; open: boolean } | null;
}

export interface Callout {
  text: string;
  /** 字框中心 */
  x: number;
  y: number;
  /** 箭头指向；null = 没有箭头 */
  tx: number | null;
  ty: number | null;
  o: number;
  tone: Tone;
}

export interface Ring {
  x: number;
  y: number;
  w: number;
  h: number;
  o: number;
  tone: Tone;
}

export interface Dot {
  x: number;
  y: number;
  o: number;
  tone: 'blue' | 'amber';
}

export interface BoardLine {
  text: string;
  o: number;
  /** 字号（像素） */
  size: number;
  tone: Tone;
  /** 从下往上浮出来的距离 */
  dy: number;
}

export interface Frame {
  /** 顶上的章节标题 */
  head: { n: string; text: string; o: number };
  /** 片头 / 片尾的大字卡 */
  title: { big: string; sub: string; o: number; s: number };
  /** 「VS」被划掉，换成「一起闯关」 */
  vs: { o: number; strike: number; together: number };
  pro: SideF;
  con: SideF;
  /** 中间：辩题屏 + 8 盏关卡灯 */
  mid: { o: number; topic: string; prev: string; roll: number; levelsO: number; levels: number; lit: number; cur: number; reveal: number };
  /** 票数条 / 引信 */
  bar: {
    o: number;
    mode: 'vote' | 'fuse';
    /** 闯关：亮了几格 */
    lit: number;
    /** 蓝变琥珀的进度（按格错开，0–1） */
    wave: number;
    /** 引信：一共几格、已经烧掉几格（可以是小数） */
    total: number;
    burned: number;
    /** 刚续上的那一格（-1 = 没有）和它的亮度 */
    fresh: number;
    freshO: number;
    /** 过线标记的强调（0–1） */
    th: number;
    /** 整排闪一下（过线） */
    flash: number;
    /** 清空：已投的票作废时整排褪掉（0–1） */
    fade: number;
  };
  /** 评委：每人 3 个票位，值 0–1（1 = 有票，小数 = 回充中） */
  judges: { o: number; reveal: number; lamps: number[][]; hit: number[] };
  dots: Dot[];
  callouts: Callout[];
  rings: Ring[];
  board: { o: number; lines: BoardLine[] };
  /** 「演示加速」之类的小标签 */
  chip: { text: string; o: number };
  /** 剩余时间回复的光导：从发言方流向对方 */
  pipe: { o: number; from: 'pro' | 'con'; t: number };
  /** 中间的大读秒 */
  count: { o: number; n: number; k: number };
  /** 横幅：t = 出现了几秒，hold = 停多久 */
  banner: { kind: BannerKind; big: string; sub: string; t: number; hold: number } | null;
  /** 小结：三句话 */
  summary: { n: string; text: string; o: number }[];
  /** 镜头：s = 放大倍数（以舞台上沿 y 150 为基准往下放大），x / y = 往右 / 往下挪多少 */
  cam: { s: number; x: number; y: number };
  /** 右边那台评委的手机（里面是真的评委端 judge.html?embed，由 main.ts 喂状态）。hl = 手机上框出的一块（手机画面里的 y、高） */
  phone: { o: number; slide: number; hl: { y: number; h: number; o: number } | null };
  /** 突发事件的警报 / 事件卡（横在画面中间）：t = 这一段出现了几秒 */
  ev: { stage: 'alarm' | 'card'; t: number; close: number; hold: number; cat: string; catEn: string; name: string; en: string; line: string; tag: string } | null;
  /** 事件生效中：辩题屏下面的小牌 */
  evPlate: { o: number; text: string };
  /** 主持人后台的事件卡清单：每张卡的开关（0–1） */
  catalog: { o: number; on: number[] };
  /** 主办方的可选项：每一行出现 / 打开（0–1） */
  options: { o: number; rows: { o: number; on: number }[] };
  /** 搜索框：typed = 打了几成字，result = 结果卡出现 */
  search: { o: number; typed: number; result: number };
}

const side = (): SideF => ({ o: 0, slide: 0, speak: 0, clock: null, clockO: 1, tone: 'n', pulse: 0, down: 0, revive: 0, noSpeak: 0, skip: null, swapped: 0, lock: null });

export function blank(): Frame {
  return {
    head: { n: '', text: '', o: 0 },
    title: { big: '', sub: '', o: 0, s: 1 },
    vs: { o: 0, strike: 0, together: 0 },
    pro: side(),
    con: side(),
    mid: { o: 0, topic: '', prev: '', roll: -1, levelsO: 0, levels: 8, lit: 0, cur: -1, reveal: 8 },
    bar: { o: 0, mode: 'vote', lit: 0, wave: 0, total: 0, burned: 0, fresh: -1, freshO: 0, th: 0, flash: 0, fade: 0 },
    judges: { o: 0, reveal: 7, lamps: full(7, 3), hit: Array(7).fill(0) },
    dots: [],
    callouts: [],
    rings: [],
    board: { o: 0, lines: [] },
    chip: { text: '', o: 0 },
    pipe: { o: 0, from: 'pro', t: 0 },
    count: { o: 0, n: 0, k: 0 },
    banner: null,
    summary: [],
    cam: { s: 1, x: 0, y: 0 },
    phone: { o: 0, slide: 0, hl: null },
    ev: null,
    evPlate: { o: 0, text: '' },
    catalog: { o: 0, on: [] },
    options: { o: 0, rows: [] },
    search: { o: 0, typed: 0, result: 0 },
  };
}

export function full(n: number, votes: number): number[][] {
  return Array.from({ length: n }, () => Array.from({ length: 3 }, (_, k) => (k < votes ? 1 : 0)));
}

/* ------------------------------------------------------------------ 小工具 */

export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
export const ease = {
  outCubic: (x: number) => 1 - Math.pow(1 - clamp(x), 3),
  inOut: (x: number) => {
    const k = clamp(x);
    return k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
  },
  outBack: (x: number, s = 1.70158) => {
    const k = clamp(x);
    return 1 + (s + 1) * Math.pow(k - 1, 3) + s * Math.pow(k - 1, 2);
  },
};
/** 从 a 秒开始、d 秒内淡入（0 → 1） */
export const fadeIn = (t: number, a: number, d = 0.5) => ease.outCubic((t - a) / d);
/** 从 a 秒开始、d 秒内淡出（1 → 0） */
export const fadeOut = (t: number, a: number, d = 0.4) => 1 - ease.outCubic((t - a) / d);
/** 从 a 秒到 b 秒之间亮着（两头各淡 d 秒） */
export const during = (t: number, a: number, b: number, d = 0.35) => Math.min(fadeIn(t, a, d), fadeOut(t, b, d));
/** 一下强调：a 秒时冲到 1，再落回 0 */
export const pulseAt = (t: number, a: number, d = 0.6) => (t < a || t > a + d ? 0 : Math.sin((Math.PI * (t - a)) / d));
