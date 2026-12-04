import { FIELD, HOOP, NO_INPUT, Rng, clamp, dirOf, dist, mkPl, seek, skill, steer, toActor, type Pl, type PlayInput, type PlayOpts, type Playable } from './play';
import type { SceneState } from './scene';

const F = FIELD.basketball;
type Flight = { kind: 'pass' | 'shot'; t: number; dur: number; fx: number; fy: number; fz: number; tx: number; ty: number; tz: number; team: 0 | 1; target: number; made: boolean; pts: number };

/** 5-on-5. Space: hold to charge a shot, release near the top of the meter. E: pass (defence: swap to the nearest man). Space on defence: swipe for the ball. */
export class Basketball implements Playable {
  readonly sport = 'basketball' as const;
  score = { home: 0, away: 0 };
  over = false;
  msg = '';
  private msgT = 0;
  private clock: number;
  private pl: Pl[] = [];
  private rng: Rng;
  private sk: [number, number];
  private owner = -1;
  private flight: Flight | null = null;
  private ball = { x: 0, y: 0, z: 1 };
  private me = 2;
  private charge = 0;
  private charging = false;
  private poss: 0 | 1 = 0;
  private holdT = 0;
  private dead = 0; // seconds of dead ball (after a basket)
  private flashAt = -1e9;
  private t = 0;
  private lastFlash = '';
  private swipeCd = 0;
  private stealCd = 0;
  private ot = false;
  private otN = 0;

  constructor(o: PlayOpts) {
    this.rng = new Rng(o.seed);
    this.sk = [skill(o.homeStrength), skill(o.awayStrength)];
    this.clock = o.duration ?? 150;
    this.reset(0);
  }

  private idx(team: 0 | 1, i: number): number {
    return team * 5 + i;
  }
  private hoopX(team: 0 | 1): number {
    return dirOf(team) * (F.hx - HOOP.inset);
  }

  private reset(inbound: 0 | 1): void {
    this.pl = [];
    for (const team of [0, 1] as const)
      for (let i = 0; i < 5; i++) {
        const d = dirOf(team);
        const off = [[-5, -3], [-5, 3], [-2, 0], [-8, -6], [-8, 6]][i];
        this.pl.push(mkPl(team, i, d * (off[0] - 2) * (team === inbound ? 1 : 0.5) - d * 4, off[1]));
      }
    this.poss = inbound;
    this.owner = this.idx(inbound, 2);
    this.flight = null;
    this.holdT = 0;
    this.me = inbound === 0 ? this.idx(0, 2) : this.nearestTeam(0, 0, 0);
    this.charging = false;
    this.dead = 0.6;
  }

  private nearestTeam(team: 0 | 1, x: number, y: number): number {
    let best = this.idx(team, 0);
    let bd = 1e9;
    for (let i = 0; i < 5; i++) {
      const p = this.pl[this.idx(team, i)];
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bd) {
        bd = d;
        best = this.idx(team, i);
      }
    }
    return best;
  }

  private shotChance(shooter: Pl, quality: number): { p: number; pts: number } {
    const hx = this.hoopX(shooter.team);
    const dd = Math.hypot(shooter.x - hx, shooter.y);
    const pts = dd > 6.75 ? 3 : 2;
    let near = 9;
    for (let i = 0; i < 5; i++) near = Math.min(near, dist(shooter, this.pl[this.idx((1 - shooter.team) as 0 | 1, i)]));
    const contest = clamp((2.2 - near) / 1.6, 0, 1);
    const base = 0.78 - 0.045 * Math.max(0, dd - 1.5);
    const sk = this.sk[shooter.team] / this.sk[(1 - shooter.team) as 0 | 1];
    return { p: clamp(base * (0.45 + 0.55 * quality) * (1 - 0.4 * contest) * Math.pow(sk, 0.6), 0.03, 0.92), pts };
  }

  private shoot(who: number, quality: number): void {
    const s = this.pl[who];
    const { p, pts } = this.shotChance(s, quality);
    const hx = this.hoopX(s.team);
    const dd = Math.hypot(s.x - hx, s.y);
    this.flight = { kind: 'shot', t: 0, dur: clamp(0.55 + dd * 0.05, 0.7, 1.15), fx: s.x, fy: s.y, fz: 2.0, tx: hx, ty: 0, tz: HOOP.z, team: s.team, target: -1, made: this.rng.next() < p, pts };
    this.owner = -1;
    this.charging = false;
  }

  private pass(from: number, to: number): void {
    const a = this.pl[from];
    const b = this.pl[to];
    const dur = clamp(dist(a, b) / 14, 0.25, 0.8);
    this.flight = { kind: 'pass', t: 0, dur, fx: a.x, fy: a.y, fz: 1.2, tx: b.x + b.vx * dur * 0.6, ty: b.y + b.vy * dur * 0.6, tz: 1.1, team: a.team, target: to, made: false, pts: 0 };
    this.owner = -1;
    // Interception: a defender on the lane.
    let best = 0;
    for (let i = 0; i < 5; i++) {
      const d = this.pl[this.idx((1 - a.team) as 0 | 1, i)];
      const px = (a.x + b.x) / 2;
      const py = (a.y + b.y) / 2;
      const near = Math.hypot(d.x - px, d.y - py);
      if (near < 1.8) best = Math.max(best, (1.8 - near) / 1.8);
    }
    if (this.rng.next() < best * 0.28 * this.sk[(1 - a.team) as 0 | 1] / this.sk[a.team]) {
      const thief = this.nearestTeam((1 - a.team) as 0 | 1, (a.x + b.x) / 2, (a.y + b.y) / 2);
      this.flight.target = thief;
      const t = this.pl[thief];
      this.flight.tx = t.x;
      this.flight.ty = t.y;
    }
  }

  private flash(text: string): void {
    this.msg = text;
    this.msgT = 2.6;
    this.lastFlash = text;
    this.flashAt = this.t;
  }

  step(dt: number, inp: PlayInput = NO_INPUT): void {
    if (this.over) return;
    this.t += dt;
    this.msgT -= dt;
    if (this.msgT < 0) this.msg = '';
    this.swipeCd -= dt;
    this.stealCd -= dt;
    if (this.dead > 0) {
      this.dead -= dt;
      for (const p of this.pl) {
        p.run = 0;
      }
      this.moveBall();
      return;
    }
    this.clock -= dt;
    if (this.clock <= 0) {
      if (this.score.home === this.score.away && this.otN < 3) {
        this.otN++;
        this.clock = 30;
        this.ot = true;
        this.flash('OVERTIME!');
      } else {
        this.over = true;
        this.flash(this.score.home > this.score.away ? 'FINAL: you win!' : this.score.home < this.score.away ? 'FINAL: you lose' : 'FINAL: tie');
        return;
      }
    }
    this.control(dt, inp);
    this.bots(dt);
    this.advanceFlight(dt);
    this.moveBall();
  }

  private control(dt: number, inp: PlayInput): void {
    const me = this.pl[this.me];
    const hasBall = this.owner === this.me;
    const spd = inp.sprint ? 7.2 : 5.0;
    steer(me, inp.mx, inp.my, hasBall && inp.sprint ? 6.2 : spd, dt, F);
    if (hasBall) {
      if (inp.actionDown) this.charging = true;
      if (this.charging && inp.actionHeld) this.charge = Math.min(1.2, this.charge + dt / 0.85);
      if (this.charging && inp.actionUp) {
        const q = clamp(1 - Math.abs(this.charge - 0.8) / 0.8, 0, 1);
        this.charge = 0;
        this.shoot(this.me, q);
      }
      if (inp.second) {
        // Pass to the teammate best in line with where you are heading (or the one closest to the basket).
        let best = -1;
        let bs = -1e9;
        const dx = inp.mx || dirOf(0);
        const dy = inp.my;
        for (let i = 0; i < 5; i++) {
          const k = this.idx(0, i);
          if (k === this.me) continue;
          const o = this.pl[k];
          const vx = o.x - me.x;
          const vy = o.y - me.y;
          const sc = (vx * dx + vy * dy) / (Math.hypot(vx, vy) + 0.1) * 6 - Math.hypot(vx, vy) * 0.08;
          if (sc > bs) {
            bs = sc;
            best = k;
          }
        }
        if (best >= 0) this.pass(this.me, best);
      }
    } else {
      this.charge = 0;
      this.charging = false;
      if (this.owner >= 0 && this.pl[this.owner].team === 1) {
        if (inp.actionDown && this.swipeCd <= 0) {
          this.swipeCd = 0.8;
          if (dist(me, this.pl[this.owner]) < 1.7 && this.rng.next() < 0.5 * this.sk[0] / this.sk[1]) {
            this.owner = this.me;
            this.poss = 0;
            this.flash('Stolen!');
          }
        }
        if (inp.second || inp.cycle) this.me = this.nearestTeam(0, this.pl[this.owner].x, this.pl[this.owner].y);
      } else if (inp.second || inp.cycle) this.me = this.nearestTeam(0, this.ball.x, this.ball.y);
    }
  }

  private bots(dt: number): void {
    const held = this.owner >= 0 ? this.pl[this.owner] : null;
    if (held) this.poss = held.team;
    for (const p of this.pl) {
      const k = this.idx(p.team, p.i);
      if (k === this.me) continue;
      const sk = this.sk[p.team];
      const sp = 4.1 + sk * 0.7;
      const atk = this.poss;
      const d = dirOf(atk);
      const hx = this.hoopX(atk);
      if (p.team === atk) {
        if (k === this.owner) {
          this.holdT += dt;
          const dh = Math.hypot(p.x - hx, p.y);
          // Dribble toward a shooting spot, then shoot or pass.
          seek(p, hx - d * 5.5, p.y * 0.7, sp, dt);
          if (this.holdT > 1.3 + this.rng.next() * 1.2 && this.dead <= 0) {
            const open = this.openMate(p);
            if (dh < 8.5 && (this.rng.next() < 0.55 || !open)) this.shoot(k, clamp(0.6 + this.rng.next() * 0.4 * sk, 0, 1));
            else if (open) this.pass(k, open);
            this.holdT = 0;
          }
        } else {
          const spot = [[-6, -4.5], [-6, 4.5], [-2.5, 0], [-9.5, -1.5], [-9.5, 1.5]][p.i];
          seek(p, hx + d * spot[0] + Math.sin(this.t * 0.8 + p.i) * 0.8, spot[1] + Math.cos(this.t * 0.7 + p.i) * 0.8, sp * 0.9, dt);
        }
      } else {
        // Man-to-man: stay between your man and the basket.
        const mark = this.pl[this.idx(atk, p.i)];
        const ownHoop = this.hoopX(p.team);
        const toBall = held && mark === held ? 0.9 : 1.6;
        const dx = ownHoop - mark.x;
        const dy = -mark.y;
        const l = Math.hypot(dx, dy) || 1;
        seek(p, mark.x + (dx / l) * toBall, mark.y + (dy / l) * toBall, sp * 0.95, dt);
        // Steal attempts on the ball handler.
        if (held && mark === held && this.stealCd <= 0 && dist(p, held) < 1.1 && this.owner !== this.me) {
          this.stealCd = 0.9;
          if (this.rng.next() < 0.1 * sk / this.sk[atk] && k !== this.me) {
            this.owner = k;
            this.poss = p.team;
            this.holdT = 0;
            this.flash('Turnover!');
            if (p.team === 1) this.me = this.nearestTeam(0, p.x, p.y);
          }
        }
      }
    }
  }

  private openMate(p: Pl): number {
    let best = 0;
    let bd = -1;
    for (let i = 0; i < 5; i++) {
      const k = this.idx(p.team, i);
      if (k === this.idx(p.team, p.i)) continue;
      const o = this.pl[k];
      let near = 9;
      for (let j = 0; j < 5; j++) near = Math.min(near, dist(o, this.pl[this.idx((1 - p.team) as 0 | 1, j)]));
      const score = near + this.rng.next() * 1.5 - Math.abs(Math.hypot(o.x - this.hoopX(p.team), o.y)) * 0.08;
      if (score > bd) {
        bd = score;
        best = k;
      }
    }
    return best;
  }

  private advanceFlight(dt: number): void {
    const f = this.flight;
    if (!f) return;
    f.t += dt;
    const u = clamp(f.t / f.dur, 0, 1);
    this.ball = { x: f.fx + (f.tx - f.fx) * u, y: f.fy + (f.ty - f.fy) * u, z: f.fz + (f.tz - f.fz) * u + Math.sin(Math.PI * u) * (f.kind === 'shot' ? 2.4 : 0.4) };
    if (u < 1) return;
    if (f.kind === 'pass') {
      this.flight = null;
      this.owner = f.target;
      this.holdT = 0;
      this.poss = this.pl[f.target].team;
      if (this.pl[f.target].team !== f.team) this.flash('Intercepted!');
      if (this.pl[f.target].team === 0 && f.team === 0) this.me = f.target;
      else if (this.pl[f.target].team === 0) this.me = f.target;
      return;
    }
    // A shot reaches the rim.
    this.flight = null;
    if (f.made) {
      if (f.team === 0) this.score.home += f.pts;
      else this.score.away += f.pts;
      this.flash(`${f.team === 0 ? 'You score' : 'They score'} ${f.pts}!`);
      this.reset((1 - f.team) as 0 | 1);
      this.dead = 1.4;
      return;
    }
    // A miss: someone gets the rebound.
    let best = -1;
    let bs = -1e9;
    for (let k = 0; k < 10; k++) {
      const p = this.pl[k];
      const sc = -dist(p, { x: f.tx, y: f.ty }) + this.rng.next() * 3 + (p.team === f.team ? 0 : 0.8);
      if (sc > bs) {
        bs = sc;
        best = k;
      }
    }
    this.owner = best;
    this.poss = this.pl[best].team;
    this.holdT = 0;
    this.flash('Rebound!');
    if (this.pl[best].team === 0) this.me = best;
    else this.me = this.nearestTeam(0, this.pl[best].x, this.pl[best].y);
  }

  private moveBall(): void {
    if (this.flight) return;
    if (this.owner >= 0) {
      const p = this.pl[this.owner];
      const bob = Math.abs(Math.sin(this.t * 8)) * 0.6;
      this.ball = { x: p.x + Math.cos(p.face) * 0.4, y: p.y + Math.sin(p.face) * 0.4, z: this.charging ? 2.0 + this.charge : 0.4 + bob };
    }
  }

  you(): number {
    return this.me;
  }
  label(): string {
    const c = Math.max(0, Math.ceil(this.clock));
    return `${this.ot ? 'OT ' : ''}${Math.floor(c / 60)}:${String(c % 60).padStart(2, '0')}`;
  }
  hint(): string {
    if (this.owner === this.me) return `WASD move · Shift sprint · hold Space then release at the top of the meter to shoot${this.charging ? ` [${'█'.repeat(Math.round(this.charge * 10))}${'░'.repeat(Math.max(0, 10 - Math.round(this.charge * 10)))}]` : ''} · E pass`;
    if (this.owner >= 0 && this.pl[this.owner].team === 1) return 'Defence: WASD chase · Space swipe at the ball · E switch player';
    return 'WASD move · E switch to the nearest player';
  }
  cam(): null {
    return null;
  }
  scene(): SceneState {
    const actors = this.pl.map((p) => toActor(p));
    const age = (this.t - this.flashAt) * 1000;
    return { sport: 'basketball', actors, ball: { ...this.ball }, flash: this.msg ? this.lastFlash : '', flashAge: age, side: this.poss };
  }
}
