/**
 * 赛制介绍里的小动画：把页面上的 <figure class="mc" data-scene="…"> 换成一台会动的小操作台。
 * - 只在看得见的时候动（IntersectionObserver），同一时间只动一台（露出来最多的那台），只有它在跑 requestAnimationFrame。
 * - 演完停一会儿，从头再来。暂停 / 播放、重放两个键。
 * - 系统设了「减少动态效果」：先摆出最后一帧，不自动播；按「播放」演一遍，演完停住。
 */

import './anim.css';
import { SCENES } from './scenes.ts';
import { Sim } from './sim.ts';
import { View } from './view.ts';

/** 演完以后停多久再从头来（真实时间，毫秒） */
const HOLD_MS = 2400;
/** 露出来多少才算看得见 */
const MIN_RATIO = 0.35;

const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

class Player {
  readonly sim: Sim;
  readonly view: View;
  /** 用户想不想让它动（按了暂停就是 false） */
  playing = !reduced;
  /** 露出来的比例 */
  ratio = 0;
  private hold = HOLD_MS;

  constructor(host: HTMLElement, sceneId: string) {
    const scene = SCENES[sceneId];
    this.sim = new Sim(scene);
    this.view = new View(host, this.sim);
    if (reduced) this.sim.step(scene.end);
    else this.sim.step(0);
    this.view.setPlaying(this.playing);
    this.view.render(this.sim);
    this.view.play.addEventListener('click', () => {
      if (!this.playing && this.sim.done) this.restart();
      this.playing = !this.playing;
      this.view.setPlaying(this.playing);
      schedule();
    });
    this.view.again.addEventListener('click', () => {
      this.restart();
      this.playing = true;
      this.view.setPlaying(true);
      this.view.render(this.sim);
      schedule();
    });
  }

  restart() {
    this.sim.reset();
    this.sim.step(0);
    this.hold = HOLD_MS;
  }

  /** 走 dt 毫秒（真实时间） */
  frame(dt: number) {
    if (!this.playing) return;
    if (this.sim.done) {
      this.hold -= dt;
      if (this.hold > 0) return;
      if (reduced) {
        // 减少动态效果：演一遍就停在最后
        this.playing = false;
        this.view.setPlaying(false);
        return;
      }
      this.restart();
    } else {
      this.sim.step(this.sim.t + dt * this.sim.speed);
    }
    this.view.render(this.sim);
  }
}

const players: Player[] = [];
let active: Player | null = null;
let raf = 0;
let last = 0;

/** 选露出来最多、而且在播的那一台；需要时开动画循环 */
function schedule() {
  let best: Player | null = null;
  for (const p of players) if (p.playing && p.ratio >= MIN_RATIO && (!best || p.ratio > best.ratio)) best = p;
  active = best;
  if (active && !raf) {
    last = performance.now();
    raf = requestAnimationFrame(loop);
  }
}

function loop(now: number) {
  // 切到后台再回来时 dt 会很大：最多按 0.1 秒算
  const dt = Math.min(100, Math.max(0, now - last));
  last = now;
  if (!active || !active.playing) {
    raf = 0;
    return;
  }
  active.frame(dt);
  raf = requestAnimationFrame(loop);
}

export function mountAll() {
  const hosts = [...document.querySelectorAll<HTMLElement>('.mc[data-scene]')].filter((el) => SCENES[el.dataset.scene ?? '']);
  if (!hosts.length) return;
  const byEl = new Map<Element, Player>();
  for (const el of hosts) {
    const p = new Player(el, el.dataset.scene!);
    players.push(p);
    byEl.set(el, p);
  }
  if (typeof IntersectionObserver !== 'function') {
    // 很老的浏览器：只动第一台
    players[0].ratio = 1;
    schedule();
    return;
  }
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        const p = byEl.get(e.target);
        if (p) p.ratio = e.isIntersecting ? e.intersectionRatio : 0;
      }
      schedule();
    },
    { threshold: [0, 0.2, 0.35, 0.5, 0.65, 0.8, 1] },
  );
  for (const el of hosts) io.observe(el);
}
