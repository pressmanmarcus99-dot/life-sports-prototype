import { FIELD, NO_INPUT, Rng, clamp, dirOf, dist, mkPl, seek, skill, steer, toActor, type Pl, type PlayInput, type PlayOpts, type Playable } from './play';
import type { SceneState } from './scene';

const F = FIELD.football;
const N = 7;
const LEN = F.hx * 2; // metres end line to end line
const GOAL_AT = LEN - 10; // progress at which the ball is over the goal line (10 m end zone)

/** 7-on-7 flag football. On offence you are the QB: Q/E pick a receiver, Space throws; after the catch you run it (Shift sprint,
 *  Space juke). On defence you steer the defender nearest the ball: Space dives to tackle. Four downs to gain 10 m. */
export class Football implements Playable {
  readonly sport = 'football' as const;
  score = { home: 0, away: 0 };
  over = false;
  msg = '';
  private msgT = 0;
  private clock: number;
  private pl: Pl[] = [];
  private rng: Rng;
  private sk: [number, number];
  private off: 0 | 1 = 0;
  private prog = 25; // line of scrimmage, progress from the offence's own end line
  private toGo = 35;
  private down = 1;
  private phase: 'set' | 'play' | 'dead' = 'set';
  private phaseT = 0;
  private owner = -1;
  private qb = 0;
  private ball = { x: 0, y: 0, z: 1.2 };
  private flight: { t: number; dur: number; fx: number; fy: number; tx: number; ty: number; target: number } | null = null;
  private me = 0;
  private target = 1;
  private offX = 0;
  private offY = 0;
  private t = 0;
  private flashAt = -1e9;
  private lastFlash = '';
  private routeT = 0;
  private dive = 0;
  private juke = 0;
  private jukeCd = 0;
  private broke = new Map<number, number>();
  private decide = 1.8;
  private ot = false;
  private otN = 0;

  constructor(o: PlayOpts) {
    this.rng = new Rng(o.seed);
    this.sk = [skill(o.homeStrength), skill(o.awayStrength)];
    this.clock = o.duration ?? 150;
    this.setUp();
  }

  private k(team: 0 | 1, i: number): number {
    return team * N + i;
  }
  private xOf(prog: number, off: 0 | 1 = this.off): number {
    return dirOf(off) * (-F.hx + prog);
  }

  private flash(text: string): void {
    this.msg = text;
    this.msgT = 2.8;
    this.lastFlash = text;
    this.flashAt = this.t;
  }

  private setUp(): void {
    const d = dirOf(this.off);
    const los = this.xOf(this.prog);
    const defTeam = (1 - this.off) as 0 | 1;
    this.pl = [];
    const offY = [0, -15, 15, 6, -3, 0, 3];
    const offX = [-5, 0, 0, 0, 0, 0, 0];
    const mk: Pl[] = [];
    for (let i = 0; i < N; i++) mk.push(mkPl(this.off, i, los - d * (offX[i] === -5 ? 5 : 0.5), offY[i] + (i >= 4 ? [-4, 0, 4][i - 4] - offY[i] : 0)));
    const defY = [-4, 4, -15, 15, 6, -8, 8];
    const defX = [1.5, 1.5, 5, 5, 4, 14, 14];
    const dl: Pl[] = [];
    for (let i = 0; i < N; i++) dl.push(mkPl(defTeam, i, los + d * defX[i], defY[i]));
    this.pl = this.off === 0 ? [...mk, ...dl] : [...dl, ...mk];
    for (const p of this.pl) p.face = p.team === this.off ? (d > 0 ? 0 : Math.PI) : d > 0 ? Math.PI : 0;
    this.qb = this.k(this.off, 0);
    this.owner = this.qb;
    this.flight = null;
    this.phase = 'set';
    this.phaseT = 1.3;
    this.routeT = 0;
    this.decide = 1.5 + this.rng.next() * 1.2;
    this.target = 1;
    this.dive = 0;
    this.broke.clear();
    this.me = this.off === 0 ? this.qb : this.nearDef();
    this.ball = { x: this.pl[this.qb].x, y: this.pl[this.qb].y, z: 1.2 };
  }

  private nearDef(): number {
    const defTeam = (1 - this.off) as 0 | 1;
    const ref = this.owner >= 0 ? this.pl[this.owner] : { x: this.ball.x, y: this.ball.y };
    let best = this.k(defTeam, 0);
    let bd = 1e9;
    for (let i = 0; i < N; i++) {
      const p = this.pl[this.k(defTeam, i)];
      const dd = Math.hypot(p.x - ref.x, p.y - ref.y);
      if (dd < bd) {
        bd = dd;
        best = this.k(defTeam, i);
      }
    }
    return best;
  }

  private progOf(x: number): number {
    return dirOf(this.off) * x + F.hx;
  }

  step(dt: number, inp: PlayInput = NO_INPUT): void {
    if (this.over) return;
    this.t += dt;
    this.msgT -= dt;
    if (this.msgT < 0) this.msg = '';
    if (this.phase === 'set') {
      this.phaseT -= dt;
      this.ballFollow();
      if (this.phaseT <= 0) this.phase = 'play';
      return;
    }
    if (this.phase === 'dead') {
      this.phaseT -= dt;
      this.ballFollow();
      if (this.phaseT <= 0) {
        if (this.clock <= 0) {
          if (this.score.home !== this.score.away || this.otN >= 2) {
            this.over = true;
            this.flash(this.score.home > this.score.away ? 'FINAL: you win!' : this.score.home < this.score.away ? 'FINAL: you lose' : 'FINAL: tie');
            return;
          }
          this.clock = 20;
          this.ot = true;
          this.otN++;
        }
        this.setUp();
      }
      return;
    }
    this.clock -= dt;
    this.routeT += dt;
    this.jukeCd -= dt;
    this.juke -= dt;
    this.dive -= dt;
    this.player(dt, inp);
    this.bots(dt);
    this.flightStep(dt);
    this.ballFollow();
    this.tackles();
    this.checkTd();
  }

  private ballFollow(): void {
    if (this.flight) return;
    if (this.owner >= 0) {
      const p = this.pl[this.owner];
      this.ball = { x: p.x + Math.cos(p.face) * 0.4, y: p.y + Math.sin(p.face) * 0.4, z: 1.2 };
    }
  }

  private player(dt: number, inp: PlayInput): void {
    const offTeam = this.off === 0;
    if (offTeam) {
      // You are whoever holds the ball (QB until the catch).
      if (this.owner >= 0 && this.pl[this.owner].team === 0) this.me = this.owner;
      else if (this.flight) this.me = this.flight.target;
      if (this.owner === this.qb && !this.flight) {
        if (inp.cycle || inp.second) {
          this.target = (this.target % 3) + 1;
          this.offX = this.offY = 0;
        }
        if (inp.pick && inp.pick >= 1 && inp.pick <= 3 && inp.pick !== this.target) {
          this.target = inp.pick;
          this.offX = this.offY = 0;
        }
        this.offX = clamp(this.offX + (inp.ax ?? 0) * dt * 12, -12, 12);
        this.offY = clamp(this.offY + (inp.ay ?? 0) * dt * 12, -12, 12);
        if (inp.actionDown) {
          this.throwTo(this.k(0, this.target), this.reticle());
          this.offX = this.offY = 0;
        }
      } else if (this.owner >= 0 && this.owner === this.me && inp.actionDown && this.jukeCd <= 0) {
        this.juke = 0.4;
        this.jukeCd = 2.2;
      }
      const me = this.pl[this.me];
      const sp = this.owner === this.me ? (inp.sprint ? 8.2 : 6.6) * (this.juke > 0 ? 1.35 : 1) : 6.0;
      if (this.owner === this.qb && !this.flight) steer(me, inp.mx, inp.my, 4.8, dt, F);
      else steer(me, inp.mx, inp.my, sp, dt, F);
    } else {
      this.me = this.nearDef();
      const me = this.pl[this.me];
      if (inp.actionDown && this.dive <= 0) this.dive = 0.45;
      const sp = this.dive > 0.1 ? 10.5 : inp.sprint ? 7.6 : 6.4;
      const ref = this.owner >= 0 ? this.pl[this.owner] : { x: this.ball.x, y: this.ball.y };
      // Light assist toward the ball carrier when you are not steering.
      if (Math.hypot(inp.mx, inp.my) < 0.1) seek(me, ref.x, ref.y, 5.4, dt);
      else steer(me, inp.mx, inp.my, sp, dt, F);
    }
  }

  /** Where a throw to receiver `idx` would land if you led them a little downfield. */
  private lead(idx: number): { x: number; y: number } {
    const r = this.pl[idx];
    const d = dirOf(this.off);
    return { x: r.x + r.vx * 0.95 + d * 2.5, y: r.y + r.vy * 0.95 };
  }
  /** The ring you are aiming with (your offence only). */
  private reticle(): { x: number; y: number } {
    const l = this.lead(this.k(0, this.target));
    return { x: clamp(l.x + this.offX, -F.hx, F.hx), y: clamp(l.y + this.offY, -F.hy, F.hy) };
  }

  private throwTo(idx: number, at?: { x: number; y: number }): void {
    const q = this.pl[this.owner];
    const l = at ?? this.lead(idx);
    const d = Math.hypot(l.x - q.x, l.y - q.y);
    const dur = clamp(d / 21, 0.5, 1.6);
    this.flight = { t: 0, dur, fx: q.x, fy: q.y, tx: l.x, ty: l.y, target: idx };
    this.owner = -1;
  }

  private bots(dt: number): void {
    const d = dirOf(this.off);
    const offSk = this.sk[this.off];
    const defSk = this.sk[(1 - this.off) as 0 | 1];
    const carrier = this.owner >= 0 ? this.pl[this.owner] : null;
    for (const p of this.pl) {
      const k = this.k(p.team, p.i);
      if (k === this.me) continue;
      if (p.team === this.off) {
        if (p.i === 0) {
          if (this.owner === k && !this.flight) {
            // The bot QB drops back, then throws or scrambles.
            if (this.routeT < 1.2) seek(p, p.x - d * 1, p.y, 3.5, dt);
            else seek(p, p.x, p.y, 0, dt);
            if (this.off === 1 && this.routeT > this.decide) {
              if (this.rng.next() < 0.62) this.throwTo(this.k(1, this.bestReceiver()));
              else seek(p, p.x + d * 8, p.y, 6 * offSk, dt);
            }
          } else if (this.owner === k) seek(p, p.x + d * 8, p.y - Math.sign(p.y) * 2, 6 * offSk, dt);
          continue;
        }
        if (this.owner === k && p.i !== 0) {
          // A bot ball carrier runs for the end zone, veering away from the nearest defender.
          let near: Pl | null = null;
          let nd = 1e9;
          for (let i = 0; i < N; i++) {
            const q = this.pl[this.k((1 - this.off) as 0 | 1, i)];
            const dd = dist(p, q);
            if (dd < nd) {
              nd = dd;
              near = q;
            }
          }
          const veer = near && nd < 6 ? -Math.sign(near.y - p.y || 1) * 5 : 0;
          seek(p, p.x + d * 12, clamp(p.y + veer, -F.hy * 0.9, F.hy * 0.9), 6.4 * offSk, dt);
        } else if (p.i <= 3 && this.flight && this.flight.target === k) {
          seek(p, this.flight.tx, this.flight.ty, 7.4 * offSk, dt);
        } else if (p.i <= 3) {
          // Receivers run a route: straight up the field, then drift inward.
          const run = this.routeT < 2.4 ? 6.2 * offSk : 1.2;
          const lat = p.i === 1 ? 6 : p.i === 2 ? -6 : 0;
          const goY = this.routeT > 1.2 ? p.y + (lat - p.y * 0.3) * 0.0 : p.y;
          if (!carrier || carrier.team !== this.off || carrier === this.pl[this.qb]) seek(p, p.x + d * 10, goY + (this.routeT > 1.5 ? -Math.sign(p.y || 1) * 2.5 : 0), run, dt);
          else seek(p, carrier.x + d * 10, p.y * 0.8, 5.5, dt); // block downfield
        } else {
          seek(p, p.x, p.y, 0, dt);
        }
      } else {
        const sp = (4.4 + defSk * 1.1) * 1.0;
        if (carrier && carrier.team === this.off && carrier.i !== 0 && this.owner !== this.qb) seek(p, carrier.x + carrier.vx * 0.25, carrier.y + carrier.vy * 0.25, sp * 1.08, dt);
        else if (this.flight) seek(p, this.flight.tx, this.flight.ty, sp, dt);
        else if (p.i <= 1) seek(p, this.pl[this.qb].x, this.pl[this.qb].y, sp * 0.85 * (this.routeT > 0.6 ? 1 : 0.4), dt);
        else if (p.i <= 4) {
          const rec = this.pl[this.k(this.off, Math.min(3, p.i - 1))];
          seek(p, rec.x + d * 1.6, rec.y, sp, dt);
        } else {
          const rec = this.pl[this.k(this.off, p.i - 4)];
          seek(p, rec.x + d * 6, rec.y, sp * 0.9, dt);
        }
      }
    }
  }

  private bestReceiver(): number {
    let best = 1;
    let bs = -1;
    for (let i = 1; i <= 3; i++) {
      const r = this.pl[this.k(this.off, i)];
      let nd = 20;
      for (let j = 0; j < N; j++) nd = Math.min(nd, dist(r, this.pl[this.k((1 - this.off) as 0 | 1, j)]));
      const sc = nd + this.rng.next() * 2;
      if (sc > bs) {
        bs = sc;
        best = i;
      }
    }
    return best;
  }

  private flightStep(dt: number): void {
    const f = this.flight;
    if (!f) return;
    f.t += dt;
    const u = clamp(f.t / f.dur, 0, 1);
    this.ball = { x: f.fx + (f.tx - f.fx) * u, y: f.fy + (f.ty - f.fy) * u, z: 1.5 + Math.sin(Math.PI * u) * Math.min(7, f.dur * 5) };
    if (u < 1) return;
    this.flight = null;
    // Who is under it? The closest of your side within reach catches it; a defender nearby contests.
    const near = (team: 0 | 1, reach: number): number => {
      let best = -1;
      let bd = reach;
      for (let j = 0; j < N; j++) {
        const q = this.pl[this.k(team, j)];
        const dd = Math.hypot(q.x - f.tx, q.y - f.ty);
        if (dd < bd) {
          bd = dd;
          best = this.k(team, j);
        }
      }
      return best;
    };
    const defT = (1 - this.off) as 0 | 1;
    const mate = near(this.off, 2.1);
    const foe = near(defT, 1.9);
    const ratio = Math.pow(this.sk[this.off] / this.sk[defT], 0.5);
    const roll = this.rng.next();
    if (mate >= 0) {
      const p = (foe >= 0 ? 0.55 : 0.92) * ratio;
      if (roll < p) {
        this.owner = mate;
        this.flash('Catch!');
        return;
      }
      if (foe >= 0 && roll > 0.85) {
        this.owner = foe;
        this.flash('INTERCEPTED!');
        this.endPlay(f.tx, true);
        return;
      }
      this.flash('Dropped - incomplete');
    } else if (foe >= 0 && roll < 0.3 / ratio) {
      this.owner = foe;
      this.flash('INTERCEPTED!');
      this.endPlay(f.tx, true);
      return;
    } else this.flash(foe >= 0 ? 'Broken up - incomplete' : 'Incomplete');
    this.ball = { x: f.tx, y: f.ty, z: 0.2 };
    this.endPlay(this.xOf(this.prog), false, true);
  }

  private tackles(): void {
    if (this.phase !== 'play' || this.owner < 0 || this.flight) return;
    const c = this.pl[this.owner];
    if (c.team !== this.off) return;
    for (let i = 0; i < N; i++) {
      const dk = this.k((1 - this.off) as 0 | 1, i);
      const q = this.pl[dk];
      const diving = dk === this.me && this.dive > 0;
      const reach = diving ? 1.45 : 0.85;
      if (dist(c, q) > reach) continue;
      if ((this.broke.get(dk) ?? -1) > this.t) continue;
      const shake = this.juke > 0 && this.owner === this.me ? 0.65 : 0.12;
      const sk = this.sk[this.off] / this.sk[(1 - this.off) as 0 | 1];
      if (this.rng.next() < clamp(shake * sk, 0.05, 0.9)) {
        this.broke.set(dk, this.t + 1.2);
        continue;
      }
      this.flash(c.i === 0 ? 'Sacked!' : 'Tackled');
      this.endPlay(c.x, false);
      return;
    }
  }

  private checkTd(): void {
    if (this.phase !== 'play' || this.owner < 0) return;
    const c = this.pl[this.owner];
    if (c.team !== this.off) return;
    if (this.progOf(c.x) >= GOAL_AT) {
      if (this.off === 0) this.score.home += 7;
      else this.score.away += 7;
      this.flash(this.off === 0 ? 'TOUCHDOWN! You score 7' : 'Touchdown for them (7)');
      this.phase = 'dead';
      this.phaseT = 2.4;
      this.flip(25);
    }
  }

  /** The play is over at x. */
  private endPlay(x: number, turnover: boolean, incomplete = false): void {
    this.phase = 'dead';
    this.phaseT = 1.6;
    if (this.clock <= 0 || (this.ot && this.score.home !== this.score.away)) this.phaseT = 1.0;
    if (turnover) {
      this.flip(clamp(LEN - this.progOf(x), 12, 80));
      return;
    }
    const newProg = incomplete ? this.prog : Math.max(this.prog - 5, this.progOf(x));
    const gained = newProg - this.prog;
    this.toGo -= gained;
    this.prog = newProg;
    if (this.toGo <= 0) {
      this.down = 1;
      this.toGo = Math.min(10, GOAL_AT - this.prog);
      this.flash(this.msg ? `${this.msg} · FIRST DOWN` : 'First down');
    } else {
      this.down++;
      if (this.down > 4) {
        this.flash('Turnover on downs');
        this.flip(clamp(LEN - this.prog, 12, 80));
      }
    }
  }

  private flip(prog: number): void {
    this.off = (1 - this.off) as 0 | 1;
    this.prog = prog;
    this.down = 1;
    this.toGo = Math.min(10, GOAL_AT - prog);
  }

  you(): number {
    return this.me;
  }
  label(): string {
    const c = Math.max(0, Math.ceil(this.clock));
    const dn = ['1st', '2nd', '3rd', '4th'][this.down - 1] ?? '4th';
    return `${this.ot ? 'OT ' : ''}${Math.floor(c / 60)}:${String(c % 60).padStart(2, '0')} · ${dn} & ${Math.max(1, Math.ceil(this.toGo))}`;
  }
  hint(): string {
    if (this.phase === 'set') return this.off === 0 ? 'Get set: you are the QB' : 'On defence: you steer the nearest defender';
    if (this.off === 0) {
      if (this.owner === this.qb && !this.flight) return `QB: WASD scramble · Q/E or 1-3 pick a receiver (white ring) · arrow keys move the red landing ring · Space throws it there`;
      if (this.flight) return 'Ball in the air: WASD steer the receiver to the red ring';
      return 'Run it in: WASD · Shift sprint · Space juke';
    }
    return 'Defence: WASD chase the ball carrier · Space dive tackle';
  }
  cam(): null {
    return null;
  }
  scene(): SceneState {
    // If the possession flipped, set up the next play when the dead ball ends (handled in step via setUp).
    const actors = this.pl.map((p) => toActor(p));
    const marks: NonNullable<SceneState['marks']> = [];
    // Your receivers wear your colour and carry a ring in it; the one you are looking at has a white ring, and the red ring is where the throw lands.
    for (let i = 1; i <= 3; i++) {
      const rp = this.pl[this.k(this.off, i)];
      if (this.off === 0) marks.push({ x: rp.x, y: rp.y, r: i === this.target && this.owner === this.qb ? 0.95 : 0.65, kind: i === this.target && this.owner === this.qb ? 'target' : 'mate', team: 0 });
    }
    if (this.off === 0 && this.phase !== 'dead') {
      if (this.owner === this.qb && !this.flight) {
        const rt = this.reticle();
        marks.push({ x: rt.x, y: rt.y, r: 1.7, kind: 'aim' });
      } else if (this.flight) marks.push({ x: this.flight.tx, y: this.flight.ty, r: 1.7, kind: 'aim' });
    }
    return { sport: 'football', actors, ball: { ...this.ball }, flash: this.msg ? this.lastFlash : '', flashAge: (this.t - this.flashAt) * 1000, side: this.off, marks };
  }
  /** The receiver the QB is looking at (index into actors), for a marker. */
  targetActor(): number {
    return this.owner === this.qb && this.off === 0 ? this.k(0, this.target) : -1;
  }
}
