import { FIELD, NO_INPUT, Rng, clamp, dirOf, dist, mkPl, seek, skill, steer, toActor, type Pl, type PlayInput, type PlayOpts, type Playable } from './play';
import type { SceneState } from './scene';

const F = FIELD.soccer;
const N = 7; // a keeper and six outfield players each
const GOAL_HALF = 3.66;
const GOAL_H = 2.44;

/** 7-a-side with boards round the pitch (the ball bounces back in). Space tap: pass. Space hold, release: shoot (W/S aims). E: tackle. */
export class Soccer implements Playable {
  readonly sport = 'soccer' as const;
  score = { home: 0, away: 0 };
  over = false;
  msg = '';
  private msgT = 0;
  private clock: number;
  private pl: Pl[] = [];
  private rng: Rng;
  private sk: [number, number];
  private owner = -1;
  private ball = { x: 0, y: 0, z: 0.11, vx: 0, vy: 0, vz: 0 };
  private me = 0;
  private held = 0;
  private noPick = 0;
  private t = 0;
  private flashAt = -1e9;
  private lastFlash = '';
  private pause = 0;
  private tackleCd = 0;
  private botTimer = 0;
  private ot = false;

  constructor(o: PlayOpts) {
    this.rng = new Rng(o.seed);
    this.sk = [skill(o.homeStrength), skill(o.awayStrength)];
    this.clock = o.duration ?? 180;
    this.kickoff(0);
  }

  private k(team: 0 | 1, i: number): number {
    return team * N + i;
  }

  private kickoff(team: 0 | 1): void {
    const slots: Array<[number, number]> = [[-0.93, 0], [-0.55, -0.55], [-0.55, 0.55], [-0.3, 0], [-0.12, -0.5], [-0.12, 0.5], [-0.02, 0]];
    this.pl = [];
    for (const t of [0, 1] as const)
      for (let i = 0; i < N; i++) {
        const [u, v] = slots[i];
        const p = mkPl(t, i, 0, v * F.hy * 0.8);
        p.x = t === 0 ? u * F.hx * 0.9 : -u * F.hx * 0.9;
        if (u === -0.02 && t === team) p.x = t === 0 ? -1.2 : 1.2;
        this.pl.push(p);
      }
    this.ball = { x: 0, y: 0, z: 0.11, vx: 0, vy: 0, vz: 0 };
    this.owner = this.k(team, 6);
    this.me = this.k(0, team === 0 ? 6 : 4);
    this.held = 0;
    this.pause = 1.5;
    this.noPick = 0;
  }

  private flash(text: string): void {
    this.msg = text;
    this.msgT = 2.6;
    this.lastFlash = text;
    this.flashAt = this.t;
  }

  private kick(who: number, tx: number, ty: number, power: number, lift: number, err = 0): void {
    const p = this.pl[who];
    const ang = Math.atan2(ty - p.y, tx - p.x) + (this.rng.next() - 0.5) * err;
    this.ball.vx = Math.cos(ang) * power;
    this.ball.vy = Math.sin(ang) * power;
    this.ball.vz = lift;
    this.ball.x = p.x + Math.cos(ang) * 0.5;
    this.ball.y = p.y + Math.sin(ang) * 0.5;
    this.owner = -1;
    this.noPick = 0.3;
    this.noPickBy = who;
  }
  private noPickBy = -1;

  step(dt: number, inp: PlayInput = NO_INPUT): void {
    if (this.over) return;
    this.t += dt;
    this.msgT -= dt;
    if (this.msgT < 0) this.msg = '';
    this.tackleCd -= dt;
    if (this.pause > 0) {
      this.pause -= dt;
      this.followBall();
      return;
    }
    this.clock -= dt;
    if (this.clock <= 0) {
      if (this.score.home === this.score.away && !this.ot) {
        this.clock = 30;
        this.ot = true;
        this.flash('EXTRA TIME - next goal wins');
      } else {
        this.over = true;
        this.flash(this.score.home > this.score.away ? 'FINAL: you win!' : this.score.home < this.score.away ? 'FINAL: you lose' : 'FINAL: draw');
        return;
      }
    }
    this.control(dt, inp);
    this.bots(dt);
    this.physics(dt);
    if (this.ot && this.score.home !== this.score.away) {
      this.over = true;
    }
  }

  private nearest(team: 0 | 1, x: number, y: number, skipKeeper = true): number {
    let best = this.k(team, skipKeeper ? 1 : 0);
    let bd = 1e9;
    for (let i = skipKeeper ? 1 : 0; i < N; i++) {
      const p = this.pl[this.k(team, i)];
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bd) {
        bd = d;
        best = this.k(team, i);
      }
    }
    return best;
  }

  private control(dt: number, inp: PlayInput): void {
    // You steer your own ball carrier; otherwise whoever of yours is nearest the ball.
    if (this.owner >= 0 && this.pl[this.owner].team === 0) this.me = this.owner;
    else if (inp.cycle || inp.second || this.pl[this.me].i === 0) this.me = this.nearest(0, this.ball.x, this.ball.y);
    const me = this.pl[this.me];
    const hasBall = this.owner === this.me;
    steer(me, inp.mx, inp.my, inp.sprint ? 9.2 : 7.0, dt, F);
    if (hasBall) {
      if (inp.actionDown) this.held = 0;
      if (inp.actionHeld) this.held += dt;
      if (inp.actionUp) {
        if (this.held < 0.2) this.passTo(this.me, inp);
        else {
          const power = clamp(this.held / 0.9, 0.25, 1);
          const goalY = clamp(inp.my * 3.2, -3.2, 3.2);
          this.kick(this.me, F.hx, goalY, 17 + 18 * power, 0.5 + 4 * power * (this.rng.next() * 0.6 + 0.4), (1 - power * 0.5) * 0.12 / this.sk[0] * 2);
          this.flash('Shot!');
        }
        this.held = 0;
      }
    } else if (inp.second && this.tackleCd <= 0) {
      this.tackleCd = 0.7;
      if (this.owner >= 0 && this.pl[this.owner].team === 1 && dist(me, this.pl[this.owner]) < 1.9 && this.rng.next() < 0.55 * this.sk[0] / this.sk[1]) {
        this.owner = this.me;
        this.flash('Tackle won!');
      }
    }
  }

  private passTo(from: number, inp: PlayInput): void {
    const a = this.pl[from];
    let best = -1;
    let bs = -1e9;
    const dx = inp.mx || dirOf(a.team);
    const dy = inp.my;
    for (let i = 0; i < N; i++) {
      const j = this.k(a.team, i);
      if (j === from) continue;
      const o = this.pl[j];
      const vx = o.x - a.x;
      const vy = o.y - a.y;
      const l = Math.hypot(vx, vy);
      const sc = ((vx * dx + vy * dy) / (l + 0.1)) * 10 - l * 0.05;
      if (sc > bs) {
        bs = sc;
        best = j;
      }
    }
    if (best < 0) return;
    const o = this.pl[best];
    const l = dist(a, o);
    this.kick(from, o.x + o.vx * (l / 20) * 0.8, o.y + o.vy * (l / 20) * 0.8, clamp(l * 1.1 + 8, 10, 24), 0, 0.08);
    this.flash('');
  }

  private bots(dt: number): void {
    this.botTimer += dt;
    const owner = this.owner >= 0 ? this.pl[this.owner] : null;
    const ballP = { x: this.ball.x, y: this.ball.y };
    for (const p of this.pl) {
      const k = this.k(p.team, p.i);
      if (k === this.me) continue;
      const sk = this.sk[p.team];
      const sp = 5.6 + sk * 1.6;
      const d = dirOf(p.team);
      const atkHas = owner ? owner.team === p.team : false;
      if (p.i === 0) {
        // Keeper: stays near the line, follows the ball across the goal.
        const gx = -d * (F.hx - 2.2);
        const outDist = Math.hypot(ballP.x - gx, ballP.y) < 14 ? 4 : 0;
        seek(p, gx + (outDist ? -d * 0 : 0), clamp(ballP.y * 0.35, -3.2, 3.2), 6.5, dt);
        if (Math.hypot(ballP.x - gx, ballP.y) < 4.5 && this.owner < 0 && this.noPick <= 0 && this.ball.z < 1) {
          // keeper collects a loose ball near the goal
          this.owner = k;
        }
        continue;
      }
      if (k === this.owner) {
        const goalX = d * F.hx;
        const dg = Math.hypot(goalX - p.x, p.y);
        seek(p, goalX, p.y * 0.8, sp * 0.92, dt);
        if (this.botTimer > 0.25) {
          const r = this.rng.next();
          if (dg < 26 && r < 0.22 * sk) this.kick(k, goalX, (this.rng.next() - 0.5) * 5.5, 20 + this.rng.next() * 14, 0.8 + this.rng.next() * 2.5, 0.22 / sk);
          else if (r < 0.12) {
            // pass to the most advanced teammate
            let best = -1;
            let bx = -1e9;
            for (let i = 1; i < N; i++) {
              const q = this.pl[this.k(p.team, i)];
              if (this.k(p.team, i) !== k && q.x * d > bx) {
                bx = q.x * d;
                best = this.k(p.team, i);
              }
            }
            if (best >= 0) {
              const q = this.pl[best];
              this.kick(k, q.x + d * 2, q.y, clamp(dist(p, q) * 1.1 + 8, 10, 24), 0, 0.12);
            }
          }
        }
      } else if (atkHas) {
        // Support runs: spread out ahead of the ball.
        const row = [0, -0.3, 0.3, 0.1, -0.4, 0.4, 0][p.i] ;
        const adv = clamp(owner!.x * d + 14 + p.i * 4, -F.hx * 0.5, F.hx * 0.85);
        seek(p, d * adv, row * F.hy * 1.4 + Math.sin(this.t + p.i) * 2, sp * 0.8, dt);
      } else {
        // Defending (or the ball is loose): the closest two go for it, the rest hold a line.
        const chaser = this.nearest(p.team, ballP.x, ballP.y);
        const second = this.nearestExcluding(p.team, ballP.x, ballP.y, chaser);
        if (k === chaser || k === second) {
          seek(p, ballP.x - (owner ? d * 0.4 : 0), ballP.y, sp * (k === chaser ? 1 : 0.85), dt);
          if (owner && owner.team !== p.team && dist(p, owner) < 1.1 && this.tackleCd <= 0 && this.rng.next() < 0.03 * sk / this.sk[owner.team]) {
            this.owner = k;
            this.flash('');
          }
        } else {
          const base = [0, -0.55, 0.55, -0.2, -0.45, 0.45, 0][p.i];
          const line = -d * (F.hx * 0.45) + ballP.x * 0.45;
          seek(p, line + (p.i > 3 ? d * 12 : 0), base * F.hy * 1.1 + ballP.y * 0.25, sp * 0.75, dt);
        }
      }
    }
    if (this.botTimer > 0.25) this.botTimer = 0;
  }

  private nearestExcluding(team: 0 | 1, x: number, y: number, skip: number): number {
    let best = this.k(team, 1);
    let bd = 1e9;
    for (let i = 1; i < N; i++) {
      const j = this.k(team, i);
      if (j === skip) continue;
      const d = Math.hypot(this.pl[j].x - x, this.pl[j].y - y);
      if (d < bd) {
        bd = d;
        best = j;
      }
    }
    return best;
  }

  private followBall(): void {
    if (this.owner >= 0) {
      const p = this.pl[this.owner];
      this.ball.x = p.x + Math.cos(p.face) * 0.55;
      this.ball.y = p.y + Math.sin(p.face) * 0.55;
      this.ball.z = 0.11;
    }
  }

  private physics(dt: number): void {
    const b = this.ball;
    this.noPick -= dt;
    if (this.owner >= 0) {
      this.followBall();
      b.vx = b.vy = 0;
      return;
    }
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.z += b.vz * dt;
    b.vz -= 9.8 * dt;
    if (b.z < 0.11) {
      b.z = 0.11;
      b.vz = Math.abs(b.vz) > 1.5 ? -b.vz * 0.5 : 0;
    }
    const fr = Math.exp(-(b.z > 0.2 ? 0.1 : 0.6) * dt);
    b.vx *= fr;
    b.vy *= fr;
    // boards
    if (Math.abs(b.y) > F.hy - 0.3) {
      b.y = Math.sign(b.y) * (F.hy - 0.3);
      b.vy *= -0.6;
    }
    if (Math.abs(b.x) > F.hx - 0.1) {
      const side: 0 | 1 = b.x > 0 ? 0 : 1; // team 0 attacks +x
      const inGoal = Math.abs(b.y) < GOAL_HALF && b.z < GOAL_H;
      if (inGoal) {
        // The keeper may stop it.
        const gk = this.pl[this.k((1 - side) as 0 | 1, 0)];
        const reach = Math.abs(gk.y - b.y) < 1.8 && b.z < 2.3;
        const strike = Math.hypot(b.vx, b.vy);
        const sv = clamp(0.5 * this.sk[(1 - side) as 0 | 1] / this.sk[side] - (strike - 20) * 0.01, 0.15, 0.85);
        if (reach && this.rng.next() < sv) {
          this.owner = this.k((1 - side) as 0 | 1, 0);
          this.flash('Great save!');
          b.vx = b.vy = 0;
          return;
        }
        if (side === 0) this.score.home++;
        else this.score.away++;
        this.flash(side === 0 ? 'GOAL! You score!' : 'GOAL! They score.');
        this.kickoff((1 - side) as 0 | 1);
        this.pause = 2.2;
        return;
      }
      b.x = Math.sign(b.x) * (F.hx - 0.1);
      b.vx *= -0.55;
    }
    // Pick-up: the nearest player to the loose ball takes it when it is low and slowish.
    if (this.noPick <= 0 && b.z < 1.0 && Math.hypot(b.vx, b.vy) < 18) {
      let best = -1;
      let bd = 1.05;
      for (let k = 0; k < this.pl.length; k++) {
        const p = this.pl[k];
        if (k === this.noPickBy && this.noPick > -0.6) continue;
        const d = Math.hypot(p.x - b.x, p.y - b.y);
        if (d < bd) {
          bd = d;
          best = k;
        }
      }
      if (best >= 0) {
        this.owner = best;
        b.vx = b.vy = 0;
      }
    }
  }

  you(): number {
    return this.me;
  }
  label(): string {
    const c = Math.max(0, Math.ceil(this.clock));
    return `${this.ot ? 'ET ' : ''}${Math.floor(c / 60)}:${String(c % 60).padStart(2, '0')}`;
  }
  hint(): string {
    if (this.owner === this.me) return `WASD run · Shift sprint · tap Space pass · hold Space then release to shoot (W/S aims)${this.held > 0.2 ? ` [${'█'.repeat(Math.round(clamp(this.held / 0.9, 0, 1) * 10))}]` : ''}`;
    return 'WASD run to the ball · E tackle / switch player';
  }
  cam(): null {
    return null;
  }
  scene(): SceneState {
    const actors = this.pl.map((p) => toActor(p, p.i === 0 ? 'gk' : 'p'));
    return { sport: 'soccer', actors, ball: { x: this.ball.x, y: this.ball.y, z: this.ball.z }, flash: this.msg ? this.lastFlash : '', flashAge: (this.t - this.flashAt) * 1000, side: this.owner >= 0 ? this.pl[this.owner].team : 0 };
  }
}
