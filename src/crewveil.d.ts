// crewveil.js 的类型（「双人成行」入口页从 TypeScript 里调它）
export function crewArrive(target: () => Element | null): void;
export function consoleGlass(W: number, H: number): { x: number; y: number; w: number; h: number };
export function leaveNote(clock: { left: number[]; who: number }): void;
export function crewVeil(
  host: HTMLElement,
  opts: { face: () => { pts: { x: number; y: number }[]; left: number[]; who: number } | null },
): {
  el: HTMLElement;
  end: number;
  clock(): { left: number[]; who: number };
  sync(): void;
  play(d?: number): Promise<void>;
  seek(t: number): void;
  remove(): void;
};
