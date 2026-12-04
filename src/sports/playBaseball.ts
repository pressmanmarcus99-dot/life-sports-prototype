import { NO_INPUT, Rng, clamp, skill, type PlayInput, type PlayOpts, type Playable } from './play';
import { hash3, type Actor, type SceneState } from './scene';

const BASES = [{ x: 0, y: 0 }, { x: 19.4, y: 19.4 }, { x: 0, y: 38.8 }, { x: -19.4, y: 19.4 }];
const FIELDERS = [{ x: 21, y: 22 }, { x: 10, y: 40 }, { x: -10, y: 40 }, { x: -22, y: 22 }, { x: -48, y: 82 }, { x: 0, y: 98 }, { x: 48, y: 82 }];
const MOUND = { x: 0, y: 18.4 };

type PitchType = 'fast' | 'curve' | 'slider' | 'change';
const PITCHES: Record<PitchType, { name: string; dur: number; err: number; hard: number; lift: number; bend: number }> = {
  fast: { name: 'Fastball', dur: 0.5, err: 0.2, hard: 0.25, lift: 0, bend: 0 },
  curve: { name: 'Curveball', dur: 0.8, err: 0.32, hard: 0.6, lift: 1.7, bend: 0 },
  slider: { name: 'Slider', dur: 0.62, err: 0.28, hard: 0.5, lift: 0.3, bend: 1.6 },
  change: { name: 'Changeup', dur: 0.86, err: 0.2, hard: 0.4, lift: 0.2, bend: -0.5 },
};
const TYPE_KEYS: PitchType[] = ['fast', 'curve', 'slider', 'change'];

type Outcome = 'strike' | 'ball' | 'foul' | 'out-ground' | 'out-fly' | 'single' | 'double' | 'homer';

/** Baseball, three innings. You bat for the home team (Space swings: time it as the ball crosses the plate; A/D pull left/right) and
 *  pitch when they bat (WASD aims, Shift = fastball / off = changeup, Space throws). */
export class Baseball implements Playable {
  readonly sport = 'baseball' as const;
  score = { home: 0, away: 0 };
  over = false;
  msg = '';
  private msgT = 0;
  private rng: Rng;
  private sk: [number, number];
  private innings: number;
  private inning = 1;
  private top = true; // away bats in the top
  private outs = 0;
  private balls = 0;
  private strikes = 0;
  private bases = [false, false, false];
  private phase: 'ready' | 'pitch' | 'result' = 'ready';
  private pt = 0;
  private t = 0;
  private flashAt = -1e9;
  private lastFlash = '';
  private pitch = { dur: 0.7, tx: 0, ty: 0, fast: true, ball: false, type: 'fast' as PitchType };
  private sel: PitchType = 'fast';
  private swung = false;
  private swingT = -1;
  private swingAim = 0;
  private aim = { x: 0, y: 0 };
  private res: { kind: Outcome; dur: number; hx: number; hy: number; fielder: number } | null = null;
  private ball = { x: 0, y: 18.4, z: 1.5 };
  private botDelay = 0.8;

  constructor(o: PlayOpts) {
    this.rng = new Rng(o.seed);
    this.sk = [skill(o.homeStrength), skill(o.awayStrength)];
    this.innings = o.duration && o.duration <= 9 ? o.duration : 3;
    this.startAtBat();
  }

  /** The team at bat: 0 (you) bats in the bottom. */
  private get batTeam(): 0 | 1 {
    return this.top ? 1 : 0;
  }
  private get youBat(): boolean {
    return this.batTeam === 0;
  }

  private flash(text: string): void {
    this.msg = text;
    this.msgT = 2.6;
    this.lastFlash = text;
    this.flashAt = this.t;
  }

  private startAtBat(): void {
    this.balls = 0;
    this.strikes = 0;
    this.nextPitch();
  }
  private nextPitch(): void {
    this.phase = 'ready';
    this.pt = 0;
    this.swung = false;
    this.swingT = -1;
    this.res = null;
    this.botDelay = 1.0 + this.rng.next() * 0.5;
    this.ball = { x: MOUND.x, y: MOUND.y, z: 1.5 };
  }

  private runnersBases(): Array<{ x: number; y: number }> {
    return this.bases.map((on, i) => (on ? BASES[i + 1] : null)).filter(Boolean) as Array<{ x: number; y: number }>;
  }

  step(dt: number, inp: PlayInput = NO_INPUT): void {
    if (this.over) return;
    this.t += dt;
    this.msgT -= dt;
    if (this.msgT < 0) this.msg = '';
    this.pt += dt;
    if (this.phase === 'ready') {
      if (this.youBat) {
        if (this.pt > this.botDelay) this.bot_pitch();
      } else {
        this.aim.x = clamp(this.aim.x + inp.mx * dt * 1.8, -1, 1);
        this.aim.y = clamp(this.aim.y + inp.my * dt * 1.8, -1, 1);
        if (inp.pick && inp.pick >= 1 && inp.pick <= 4) this.sel = TYPE_KEYS[inp.pick - 1];
        if (inp.actionDown && this.pt > 0.5) this.you_pitch();
      }
    } else if (this.phase === 'pitch') {
      const u = this.pt / this.pitch.dur;
      const pp = PITCHES[this.pitch.type] ?? PITCHES.fast;
      const arc = Math.sin(Math.PI * Math.pow(Math.min(1, u), 0.8));
      const zEnd = 0.9 + this.pitch.ty * 0.35;
      this.ball = { x: this.pitch.tx * u + pp.bend * arc * (this.pitch.tx >= 0 ? 1 : 1), y: MOUND.y + (-0.2 - MOUND.y) * u, z: 1.7 + (zEnd - 1.7) * u + pp.lift * arc };
      if (this.youBat) {
        if (inp.actionDown && !this.swung) {
          this.swung = true;
          this.swingT = this.pt;
          this.swingAim = inp.my !== 0 ? inp.my : 0;
        }
      } else if (!this.swung && u > 0.62) {
        // The bot decides to swing near the plate.
        this.swung = true;
        const inZone = !this.pitch.ball;
        const breaking = this.pitch.type === 'curve' || this.pitch.type === 'slider';
        if (this.rng.next() < (inZone ? 0.58 : breaking ? 0.38 : 0.2)) {
          const corner = Math.abs(this.aimSnap.x) > 0.5 || Math.abs(this.aimSnap.y) > 0.5 ? 1 : 0;
          const sigma = (0.15 * (1 + corner * 0.55 + (PITCHES[this.pitch.type] ?? PITCHES.fast).hard)) / this.sk[this.batTeam];
          this.swingT = this.pitch.dur + Math.abs(this.gauss()) * sigma * (this.rng.next() < 0.5 ? -1 : 1);
        }
      }
      if (this.pt >= this.pitch.dur + 0.12) this.resolve();
    } else {
      this.resultStep();
      if (this.pt >= (this.res?.dur ?? 1.5)) this.afterPlay();
    }
  }

  private aimSnap = { x: 0, y: 0 };
  private gauss(): number {
    return (this.rng.next() + this.rng.next() + this.rng.next() - 1.5) * 1.4;
  }

  private bot_pitch(): void {
    // A mix of pitches; roughly 60% in the zone, with the usual corners.
    const strike = this.rng.next() < 0.6;
    const x = strike ? this.rng.range(-0.5, 0.5) : this.rng.range(0.6, 1) * (this.rng.next() < 0.5 ? -1 : 1);
    const y = strike ? this.rng.range(-0.5, 0.5) : this.rng.range(-1, 1);
    this.aimSnap = { x, y };
    const r = this.rng.next();
    const type: PitchType = r < 0.45 ? 'fast' : r < 0.65 ? 'curve' : r < 0.85 ? 'slider' : 'change';
    const pp = PITCHES[type];
    this.pitch = { dur: pp.dur / (0.9 + this.sk[1] * 0.1), tx: x * 0.5, ty: y, fast: type === 'fast', ball: !strike, type };
    this.phase = 'pitch';
    this.pt = 0;
  }
  private you_pitch(): void {
    const pp = PITCHES[this.sel];
    const err = pp.err;
    // aim.x is screen-right (you look from the mound toward the plate, so field x is the opposite way).
    const x = -clamp(this.aim.x + (this.rng.next() - 0.5) * 2 * err / this.sk[0], -1.4, 1.4);
    const y = clamp(this.aim.y + (this.rng.next() - 0.5) * 2 * err / this.sk[0], -1.4, 1.4);
    this.aimSnap = { x, y };
    this.pitch = { dur: pp.dur, tx: x * 0.5, ty: y, fast: this.sel === 'fast', ball: Math.abs(x) > 0.6 || Math.abs(y) > 0.6, type: this.sel };
    this.phase = 'pitch';
    this.pt = 0;
  }

  /** The pitch has arrived: decide what the swing (or the lack of one) did. */
  private resolve(): void {
    const bat = this.batTeam;
    let kind: Outcome;
    const swung = this.swung && this.swingT >= 0;
    if (!swung) kind = this.pitch.ball ? 'ball' : 'strike';
    else {
      const e = Math.abs(this.swingT - this.pitch.dur);
      const chase = (this.pitch.ball ? 1.5 : 1) * (1 + (PITCHES[this.pitch.type] ?? PITCHES.fast).hard * 0.4);
      const k = e * chase;
      const sk = this.sk[bat] / this.sk[(1 - bat) as 0 | 1];
      const r = this.rng.next();
      const aimBonus = this.youBat ? Math.abs(this.swingAim) * 0.02 : 0;
      const win = this.youBat ? 1 : 1;
      if (k < 0.025 * win) kind = r < 0.2 * sk ? 'homer' : r < 0.45 ? 'double' : r < 0.8 ? 'single' : 'out-fly';
      else if (k < 0.05 * win - aimBonus * 0) kind = r < 0.3 ? 'single' : r < 0.36 ? 'double' : r < 0.66 ? 'out-fly' : 'out-ground';
      else if (k < 0.085 * win) kind = r < 0.5 ? 'out-ground' : r < 0.72 ? 'out-fly' : r < 0.92 ? 'foul' : 'single';
      else kind = 'strike';
    }
    // Where it goes.
    const ang = (this.rng.next() - 0.5) * 1.4 + (this.youBat ? -this.swingAim * 0.25 : 0);
    let hx = Math.sin(ang) * 60;
    let hy = Math.cos(ang) * 60;
    let fielder = Math.floor(this.rng.next() * 4);
    let dur = 1.5;
    if (kind === 'homer') {
      hx = Math.sin(ang) * 118;
      hy = Math.cos(ang) * 118;
      dur = 3.4;
    } else if (kind === 'double' || kind === 'single') {
      hx = Math.sin(ang) * (kind === 'double' ? 92 : 58);
      hy = Math.cos(ang) * (kind === 'double' ? 92 : 58);
      dur = kind === 'double' ? 2.6 : 2.0;
    } else if (kind === 'out-fly') {
      fielder = 4 + Math.floor(this.rng.next() * 3);
      hx = FIELDERS[fielder].x;
      hy = FIELDERS[fielder].y;
      dur = 1.9;
    } else if (kind === 'out-ground') {
      hx = FIELDERS[fielder].x;
      hy = FIELDERS[fielder].y;
      dur = 1.8;
    } else if (kind === 'foul') {
      hx = (this.rng.next() < 0.5 ? -1 : 1) * 35;
      hy = -8;
      dur = 1.3;
    } else dur = 0.9;
    this.res = { kind, dur, hx, hy, fielder };
    this.phase = 'result';
    this.pt = 0;
    const text: Record<Outcome, string> = {
      strike: this.swung && this.swingT >= 0 ? 'Swing and a miss!' : 'Strike!',
      ball: 'Ball',
      foul: 'Foul ball',
      'out-ground': 'Grounds out',
      'out-fly': 'Flies out',
      single: 'SINGLE!',
      double: 'DOUBLE!',
      homer: 'HOME RUN!',
    };
    this.flash(text[kind]);
  }

  private resultStep(): void {
    const r = this.res!;
    const u = clamp(this.pt / r.dur, 0, 1);
    if (r.kind === 'strike' || r.kind === 'ball') {
      this.ball = { x: this.pitch.tx * 1.1, y: -1.4, z: 0.8 };
      return;
    }
    const arc = r.kind === 'homer' ? 32 : r.kind === 'out-fly' ? 22 : r.kind === 'double' ? 10 : r.kind === 'single' ? 5 : r.kind === 'foul' ? 8 : 0.9 * Math.abs(Math.sin(u * 12)) * (1 - u);
    this.ball = { x: r.hx * u, y: r.hy * u, z: 1 + Math.sin(Math.PI * Math.min(1, u)) * arc * (r.kind === 'out-ground' ? 0.15 : 1) };
    if (r.kind === 'homer' && u >= 1) this.ball = { x: r.hx * 1.05, y: r.hy * 1.05, z: 0.2 };
  }

  private score_runs(n: number): void {
    if (n <= 0) return;
    if (this.batTeam === 0) this.score.home += n;
    else this.score.away += n;
    this.flash(`${this.msg || ''} ${this.batTeam === 0 ? 'You score' : 'They score'} ${n}`.trim());
  }

  private advance(n: number): number {
    // Everyone moves n bases (a home run clears them); returns runs scored.
    let runs = 0;
    const nb = [false, false, false];
    for (let i = 2; i >= 0; i--)
      if (this.bases[i]) {
        const to = i + 1 + n;
        if (to >= 3) runs++;
        else nb[to] = true;
      }
    if (n >= 4) runs++;
    else if (n - 1 < 3) nb[n - 1] = true;
    this.bases = nb;
    return runs;
  }

  private afterPlay(): void {
    const r = this.res!;
    switch (r.kind) {
      case 'ball':
        this.balls++;
        if (this.balls >= 4) {
          // Walk: forced runners advance.
          let runs = 0;
          const b = this.bases;
          if (b[0] && b[1] && b[2]) runs = 1;
          if (b[0] && b[1]) b[2] = true;
          if (b[0]) b[1] = true;
          b[0] = true;
          this.flash('Walk');
          this.score_runs(runs);
          this.startAtBat();
          return;
        }
        break;
      case 'strike':
        this.strikes++;
        if (this.strikes >= 3) return this.out('Strikeout!');
        break;
      case 'foul':
        if (this.strikes < 2) this.strikes++;
        break;
      case 'single': {
        let runs = this.advance(1);
        if (this.rng.next() < 0.5 && this.bases[1] && !this.bases[2]) {
          this.bases[1] = false;
          this.bases[2] = true;
        }
        this.score_runs(runs);
        runs = 0;
        this.startAtBat();
        return;
      }
      case 'double':
        this.score_runs(this.advance(2));
        this.startAtBat();
        return;
      case 'homer':
        this.score_runs(this.advance(4));
        this.startAtBat();
        return;
      case 'out-ground':
        if (this.bases[0] && this.outs < 2 && this.rng.next() < 0.3) {
          this.bases[0] = false;
          this.outs++;
          return this.out('Double play!');
        }
        return this.out('Grounds out');
      case 'out-fly':
        if (this.bases[2] && this.outs < 2 && this.rng.next() < 0.55) {
          this.bases[2] = false;
          this.outs++;
          if (this.outs >= 3) return this.endHalf();
          this.score_runs(1);
          return this.out('Sacrifice fly');
        }
        return this.out('Flies out');
    }
    this.nextPitch();
  }

  private out(text: string): void {
    this.outs++;
    this.flash(text);
    if (this.outs >= 3) return this.endHalf();
    this.startAtBat();
  }

  private endHalf(): void {
    this.outs = 0;
    this.bases = [false, false, false];
    if (this.top) {
      // Bottom of the last inning isn't needed if the home team already leads.
      if (this.inning >= this.innings && this.score.home > this.score.away) return this.finish();
      this.top = false;
    } else {
      if (this.inning >= this.innings && this.score.home !== this.score.away) return this.finish();
      this.inning++;
      this.top = true;
      if (this.inning > this.innings + 3) return this.finish();
    }
    this.flash(`${this.top ? 'Top' : 'Bottom'} of inning ${this.inning}`);
    this.startAtBat();
  }

  private finish(): void {
    this.over = true;
    this.flash(this.score.home > this.score.away ? 'FINAL: you win!' : this.score.home < this.score.away ? 'FINAL: you lose' : 'FINAL: tie');
  }

  you(): number {
    return this.youBat ? 9 : 7;
  }
  label(): string {
    return `${this.top ? '▲' : '▼'} ${this.inning} · ${this.outs} out · ${this.balls}-${this.strikes}`;
  }
  hint(): string {
    if (this.phase === 'ready' && !this.youBat) {
      const g = [-1, 0, 1].map((r) => [-1, 0, 1].map((c) => (Math.abs(this.aim.x - c * 0.66) < 0.34 && Math.abs(this.aim.y + r * 0.66) < 0.34 ? '■' : '□')).join(' ')).join('\n');
      const sel = TYPE_KEYS.map((k, i) => (k === this.sel ? `[${i + 1}] ${PITCHES[k].name}` : `${i + 1} ${PITCHES[k].name}`)).join('   ');
      return `Pitching: WASD aim · 1-4 pick the pitch · Space throw\n${sel}\n${g}`;
    }
    if (this.youBat) return 'Batting: press Space just as the ball crosses the plate (breaking balls and changeups arrive later or lower) · Don\'t chase balls';
    return 'Pitch on the way…';
  }
  cam(): { eye: [number, number, number]; target: [number, number, number] } | null {
    if (!this.youBat) {
      // Over the pitcher's shoulder: you in the foreground (lower left), the plate and batter ahead.
      return { eye: [3.6, 25.5, 3.2], target: [0, 4, 1.3] };
    }
    const b = this.ball;
    const far = clamp((b.y - 14) / 50, 0, 1);
    return { eye: [-7 - far * 3, -11 + far * 8, 4.6 + far * 6], target: [b.x * 0.4 * far, 12 + far * 36, 1.8] };
  }
  scene(): SceneState {
    const bat = this.batTeam;
    const field = (1 - bat) as 0 | 1;
    const actors: Actor[] = [];
    FIELDERS.forEach((p, i) => actors.push({ x: p.x, y: p.y, team: field, i, face: Math.PI / 2, run: 0, role: 'fld' }));
    actors.push({ x: MOUND.x, y: MOUND.y, team: field, i: 7, face: -Math.PI / 2, run: 0, role: 'pit' });
    actors.push({ x: 0.2, y: -2.2, team: field, i: 8, face: Math.PI / 2, run: 0, role: 'cat' });
    let bx = -1.1;
    let by = 0.2;
    const swingProg = this.swung && this.swingT >= 0 ? clamp((this.pt - (this.swingT - 0.12)) / 0.25, 0, 1) : 0;
    actors.push({ x: bx, y: by, team: bat, i: 9, face: Math.PI / 2 - swingProg * 1.6, run: 0, role: 'bat' });
    this.runnersBases().forEach((p, k) => actors.push({ x: p.x + 1.2, y: p.y - 0.4, team: bat, i: 10 + k, face: Math.PI / 4, run: 0, role: 'runner' }));
    void bx;
    void by;
    // After a hit the batter runs for it.
    if (this.phase === 'result' && this.res && ['single', 'double', 'homer'].includes(this.res.kind)) {
      const n = this.res.kind === 'single' ? 1 : this.res.kind === 'double' ? 2 : 4;
      const prog = Math.min(n, this.pt / 0.9);
      const k = Math.min(3, Math.floor(prog));
      const f = prog - k;
      const a = BASES[k];
      const b = BASES[(k + 1) % 4];
      const bt = actors.find((x) => x.role === 'bat')!;
      bt.x = a.x + (b.x - a.x) * f;
      bt.y = a.y + (b.y - a.y) * f;
      bt.run = 1;
    }
    void hash3;
    return { sport: 'baseball', actors, ball: { ...this.ball }, flash: this.msg ? this.lastFlash : '', flashAge: (this.t - this.flashAt) * 1000, side: bat };
  }
}
