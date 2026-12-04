// Playable matches: you control one player in a real-time arcade version of each sport (basketball, soccer, flag football,
// baseball), against bots, on the same field and arena you watch. Pure logic: step(dt, input) and read scene().
import { FIELD, HOOP, hash3, type Actor, type SceneState } from './scene';
import type { SportId } from './league';

export interface PlayInput {
  /** Move direction in field axes (x along the pitch, y across), each -1..1. */
  mx: number;
  my: number;
  sprint: boolean;
  /** Space: pressed this step / released this step / held. */
  actionDown: boolean;
  actionUp: boolean;
  actionHeld: boolean;
  /** E: pass / tackle / swap. */
  second: boolean;
  /** Q, Z: cycle target receiver / swap player. */
  cycle: boolean;
  /** Number keys 1-4 pressed this step (0 = none): pitch type, receiver. */
  pick?: number;
  /** Arrow keys (aiming), each -1..1. */
  ax?: number;
  ay?: number;
}
export const NO_INPUT: PlayInput = { mx: 0, my: 0, sprint: false, actionDown: false, actionUp: false, actionHeld: false, second: false, cycle: false };

export interface Playable {
  readonly sport: SportId;
  step(dt: number, inp: PlayInput): void;
  scene(): SceneState;
  score: { home: number; away: number };
  /** e.g. "1:23" or "Inning 2 ▲". */
  label(): string;
  over: boolean;
  /** One line of "what to press" for right now. */
  hint(): string;
  /** A short result line ("Goal!"), cleared after a few seconds. */
  msg: string;
  /** Index into scene().actors of the player you steer (or -1). */
  you(): number;
  /** Where the camera should look, or null for the arena's own camera. */
  cam(): { eye: [number, number, number]; target: [number, number, number] } | null;
}

export interface PlayOpts {
  /** 40..95 team strengths. */
  homeStrength: number;
  awayStrength: number;
  seed: number;
  /** Seconds of game clock (team sports) or innings for baseball. */
  duration?: number;
}

export class Rng {
  private s: number;
  constructor(seed: number) {
    this.s = (seed | 0) || 1;
  }
  next(): number {
    this.s = (this.s + 0x6d2b79f5) | 0;
    let t = Math.imul(this.s ^ (this.s >>> 15), 1 | this.s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a: number, b: number): number {
    return a + (b - a) * this.next();
  }
}

export const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
export const dist = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);
/** Skill 0.7..1.3 from a team strength. */
export const skill = (strength: number): number => clamp(0.7 + ((strength - 40) / 55) * 0.6, 0.7, 1.3);

export interface Pl {
  x: number;
  y: number;
  vx: number;
  vy: number;
  team: 0 | 1;
  i: number; // index within team
  face: number;
  run: number;
}
export function mkPl(team: 0 | 1, i: number, x: number, y: number): Pl {
  return { x, y, vx: 0, vy: 0, team, i, face: team === 0 ? 0 : Math.PI, run: 0 };
}
/** Move `p` toward (tx,ty) at up to `speed`, easing so it does not jitter on arrival. */
export function seek(p: Pl, tx: number, ty: number, speed: number, dt: number): void {
  const dx = tx - p.x;
  const dy = ty - p.y;
  const d = Math.hypot(dx, dy);
  if (d < 0.05) {
    p.vx = p.vy = 0;
    p.run = 0;
    return;
  }
  const s = Math.min(speed, d / Math.max(dt, 1e-3) * 0.9);
  p.vx = (dx / d) * s;
  p.vy = (dy / d) * s;
  p.x += p.vx * dt;
  p.y += p.vy * dt;
  p.face = Math.atan2(dy, dx);
  p.run = s > 0.4 ? 1 : 0;
}
export function steer(p: Pl, mx: number, my: number, speed: number, dt: number, F: { hx: number; hy: number }): void {
  const m = Math.hypot(mx, my);
  if (m > 0.05) {
    const k = Math.min(1, m);
    p.vx = (mx / m) * speed * k;
    p.vy = (my / m) * speed * k;
    p.face = Math.atan2(my, mx);
    p.run = 1;
  } else {
    p.vx = p.vy = 0;
    p.run = 0;
  }
  p.x = clamp(p.x + p.vx * dt, -F.hx * 0.98, F.hx * 0.98);
  p.y = clamp(p.y + p.vy * dt, -F.hy * 0.97, F.hy * 0.97);
}
export const toActor = (p: Pl, role: Actor['role'] = 'p'): Actor => ({ x: p.x, y: p.y, team: p.team, i: p.i, face: p.face, run: p.run, role });
export const dirOf = (team: 0 | 1): number => (team === 0 ? 1 : -1);
export { FIELD, HOOP, hash3 };
