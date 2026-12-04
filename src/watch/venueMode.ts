// Inside a sport arena: watch the shared live game from the stands or the sky, with the players and ball staged by the
// choreography (src/sports/scene.ts) so every score you see is the real one. Press P to play the sport yourself.
import type { Game } from '../game/game';
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
import { MeshBuilder, hex } from '../engine/mesh';
import type { GpuMesh } from '../engine/renderer';
import { mat4Identity, mat4Multiply, mat4RotationZ, mat4Translation } from '../engine/mat4';
import { GAME_MS, SPORTS, board, leagueAt, roundStart, scoreAt, type Game as LGame, type SportId } from '../sports/league';
import { FIELD, choreograph, teamHex, type SceneState } from '../sports/scene';
import type { Pose } from './avatars';
import { buildBall, buildVenue } from './venueScene';
import type { PlayInput, Playable } from '../sports/play';
import { createMatch, prizeFor } from '../sports/playFactory';

export interface VenueCtx {
  game: Game;
  avatarMesh(color: number, pose: Pose, id: number): GpuMesh;
  hud: HTMLElement;
  now(): number;
  /** Called once when a match you played ends. */
  onResult(sport: SportId, home: number, away: number, prize: number): void;
}

const CAM_NAMES = ['Broadcast', 'Sky cam', 'End zone'];

export class VenueClient {
  active = false;
  /** True when this is the TV's sports channel rather than standing inside the arena. */
  tv = false;
  sport: SportId = 'basketball';
  /** Which of the round's four games is on. */
  idx = 0;
  camMode = 0;
  private venue: { key: string; mesh: GpuMesh } | null = null;
  private ballMesh = new Map<SportId, GpuMesh>();
  private eye: [number, number, number] = [0, -30, 15];
  private tgt: [number, number, number] = [0, 0, 0];
  private hudKey = '';
  private t = 0;
  /** Called by the owner so a playable match can take over rendering. */
  scene: SceneState | null = null;
  /** A match you are playing, or null while you are just watching. */
  play: Playable | null = null;
  private playIds: [number, number] = [0, 1];
  private paid = false;
  private prevKeys = new Set<string>();
  private playCount = 0;

  constructor(private readonly ctx: VenueCtx) {}

  enter(sport: SportId): void {
    this.sport = sport;
    this.idx = 0;
    this.camMode = 0;
    this.active = true;
    this.tv = false;
    this.play = null;
    this.hudKey = '';
    this.eye = [0, -30, 15];
    this.ctx.hud.classList.remove('hidden');
  }

  enterTv(sport: SportId): void {
    this.enter(sport);
    this.tv = true;
  }

  leave(): void {
    this.tv = false;
    this.play = null;
    this.active = false;
    this.ctx.hud.classList.add('hidden');
  }

  /** Start a match on this field: you play the home team of the game on screen against its away team. */
  startPlay(): void {
    const v = this.view();
    const teams = leagueAt(this.sport, v.game.season).teams;
    this.playIds = [v.game.homeId, v.game.awayId];
    this.playCount++;
    this.play = createMatch(this.sport, { homeStrength: teams[v.game.homeId].strength, awayStrength: teams[v.game.awayId].strength, seed: (this.ctx.now() & 0x7fffffff) ^ (this.playCount * 7919) });
    this.paid = false;
    this.hudKey = '';
  }

  stopPlay(): void {
    this.play = null;
    this.hudKey = '';
  }

  onKey(code: string): boolean {
    if (this.play) {
      if (this.play.over && (code === 'Enter' || code === 'KeyR')) {
        if (code === 'KeyR') this.startPlay();
        else this.stopPlay();
        return true;
      }
      if (code === 'KeyC') this.camMode = (this.camMode + 1) % CAM_NAMES.length;
      return code === 'KeyC';
    }
    if (code === 'KeyP') {
      this.startPlay();
      return true;
    }
    const n = /^Digit([1-4])$/.exec(code);
    if (n) this.idx = Number(n[1]) - 1;
    else if (code === 'KeyC') this.camMode = (this.camMode + 1) % CAM_NAMES.length;
    else if (code === 'BracketRight' || code === 'KeyE') this.idx = (this.idx + 1) % 4;
    else if (code === 'BracketLeft' || code === 'KeyQ') this.idx = (this.idx + 3) % 4;
    else return false;
    this.hudKey = '';
    return true;
  }

  update(dt: number, keys: ReadonlySet<string> = new Set()): void {
    this.t += dt;
    if (!this.play) {
      this.prevKeys = new Set(keys);
      return;
    }
    const down = (c: string) => keys.has(c);
    const edge = (c: string) => keys.has(c) && !this.prevKeys.has(c);
    const released = (c: string) => !keys.has(c) && this.prevKeys.has(c);
    const inp: PlayInput = {
      mx: (down('KeyD') || (this.sport !== 'football' && down('ArrowRight')) ? 1 : 0) - (down('KeyA') || (this.sport !== 'football' && down('ArrowLeft')) ? 1 : 0),
      my: (down('KeyW') || (this.sport !== 'football' && down('ArrowUp')) ? 1 : 0) - (down('KeyS') || (this.sport !== 'football' && down('ArrowDown')) ? 1 : 0),
      sprint: down('ShiftLeft') || down('ShiftRight'),
      actionDown: edge('Space'),
      actionUp: released('Space'),
      actionHeld: down('Space'),
      second: edge('KeyE'),
      cycle: edge('KeyQ'),
      ax: this.sport === 'football' ? (down('ArrowRight') ? 1 : 0) - (down('ArrowLeft') ? 1 : 0) : 0,
      ay: this.sport === 'football' ? (down('ArrowUp') ? 1 : 0) - (down('ArrowDown') ? 1 : 0) : 0,
      pick: edge('Digit1') ? 1 : edge('Digit2') ? 2 : edge('Digit3') ? 3 : edge('Digit4') ? 4 : 0,
    };
    this.prevKeys = new Set(keys);
    // Run the match in fixed steps so fast frames and slow frames play the same.
    let left = Math.min(dt, 0.1);
    while (left > 1e-6) {
      const h = Math.min(left, 1 / 60);
      this.play.step(h, left === Math.min(dt, 0.1) ? inp : { ...inp, actionDown: false, actionUp: false, second: false, cycle: false, pick: 0 });
      left -= h;
    }
    if (this.play.over && !this.paid) {
      this.paid = true;
      const { home, away } = this.play.score;
      this.ctx.onResult(this.sport, home, away, prizeFor(this.sport, home, away));
    }
  }

  /** The game on screen, how far into it, and whether it is live or a replay of the finished one. */
  view(): { game: LGame; tMs: number; live: boolean; home: number; away: number; into: number } {
    const now = this.ctx.now();
    const bd = board(this.sport, now);
    const gm = bd.games[this.idx];
    const live = gm.phase === 'live';
    const tMs = live ? gm.frac * GAME_MS : (now - roundStart(bd.clock.season, Math.min(bd.clock.round, 13))) % GAME_MS;
    const sc = scoreAt(gm.game, tMs / GAME_MS);
    return { game: gm.game, tMs: Math.max(0, tMs), live, home: sc.home, away: sc.away, into: tMs };
  }

  private cam(s: SceneState, dt: number, you = -1): void {
    const F = FIELD[this.sport];
    const ball = s.ball;
    // When you are playing, the camera always keeps you in frame: it looks at you, drifting toward the ball only as far as still shows you.
    let f = { x: ball.x, y: ball.y };
    const me = you >= 0 ? s.actors[you] : null;
    if (me) {
      const reach = this.sport === 'basketball' ? 5 : 11;
      const dx = ball.x - me.x;
      const dy = ball.y - me.y;
      const d = Math.hypot(dx, dy) || 1;
      const k = Math.min(1, reach / d) * 0.6;
      f = { x: me.x + dx * k, y: me.y + dy * k };
    }
    let e: [number, number, number];
    let t: [number, number, number];
    if (this.sport === 'baseball') {
      if (this.camMode === 0) {
        const far = ball.y > 40;
        e = [-7, -11, 4.6];
        t = far ? [ball.x * 0.5, ball.y * 0.55, 4] : [0, 18, 2];
      } else if (this.camMode === 1) {
        e = [0, 30, 120];
        t = [0, 48, 0];
      } else {
        e = [0, 128, 22];
        t = [0, 10, 2];
      }
    } else if (this.camMode === 0) {
      const pl = !!this.play;
      const h = this.sport === 'basketball' ? 9 : this.sport === 'soccer' ? (pl ? 15 : 24) : pl ? 17 : 26;
      const back = this.sport === 'basketball' ? F.hy + 7 : pl ? F.hy * 0.45 + 9 : F.hy + 16;
      e = [f.x * 0.8, -back, h];
      t = [f.x, f.y * 0.5, 0.5];
    } else if (this.camMode === 1) {
      e = [f.x * 0.9, f.y * 0.5 - F.hy * 0.3, this.sport === 'basketball' ? 26 : this.play ? 45 : 75];
      t = [f.x, f.y * 0.8, 0];
    } else {
      // Behind the end the action is heading to, low, looking back at it.
      const d = (me ? Math.sign(f.x) || 1 : s.side === 0 ? 1 : -1) * 1;
      const reach = this.sport === 'basketball' ? 7 : 22;
      e = [clamp(f.x + d * reach, -(F.hx + 14), F.hx + 14), f.y * 0.6, this.sport === 'basketball' ? 5.5 : 8];
      t = [f.x - d * 6, f.y, 1];
    }
    const k = 1 - Math.pow(0.02, dt);
    for (let i = 0; i < 3; i++) {
      this.eye[i] += (e[i] - this.eye[i]) * k;
      this.tgt[i] += (t[i] - this.tgt[i]) * k;
    }
  }

  /** Draw a scene (from the choreography or from a match you are playing). */
  drawScene(s: SceneState, homeId: number, awayId: number, dt: number, camOverride?: { eye: [number, number, number]; target: [number, number, number] }, you = -1): void {
    const g = this.ctx.game;
    const r = g.renderer;
    if (camOverride) {
      this.eye = [...camOverride.eye];
      this.tgt = [...camOverride.target];
    } else this.cam(s, dt, you);
    g.beginView(this.eye, this.tgt, this.sport === 'baseball' ? 60 : 55, 0.3);
    g.drawSky(this.eye);
    const key = `${this.sport}:${homeId}:${awayId}`;
    if (!this.venue || this.venue.key !== key) {
      this.venue?.mesh && void 0;
      this.venue = { key, mesh: r.createMesh(buildVenue(this.sport, teamHex(homeId)[0], teamHex(awayId)[0])) };
    }
    r.draw(this.venue.mesh, mat4Identity(), { doubleSided: true });
    const cols: [number, number] = [teamHex(homeId)[0], teamHex(awayId)[0]];
    for (const mk of s.marks ?? []) {
      const col = mk.kind === 'aim' ? 0xff3b3b : mk.kind === 'target' ? 0xffffff : teamHex(mk.team === 1 ? awayId : homeId)[0];
      r.draw(this.ring(mk.r, col, mk.kind === 'aim' ? 0.28 : 0.18), mat4Translation(mk.x, mk.y, 0.07), {});
      if (mk.kind === 'aim') r.draw(this.ring(mk.r * 0.45, 0xffffff, 0.2), mat4Translation(mk.x, mk.y, 0.08), {});
    }
    for (let ai = 0; ai < s.actors.length; ai++) {
      const a = s.actors[ai];
      if (ai === you) r.draw(this.marker(), mat4Translation(a.x, a.y, 0.05), {});
      let color = cols[a.team];
      if (a.role === 'gk') color = 0xf2c230;
      const bob = a.run ? Math.abs(Math.sin(this.t * 9 + a.i)) * 0.08 : 0;
      r.draw(this.ctx.avatarMesh(color, 'stand', a.i), mat4Multiply(mat4Translation(a.x, a.y, bob), mat4RotationZ(a.face)), { spec: 0.1 });
    }
    let bm = this.ballMesh.get(this.sport);
    if (!bm) {
      bm = r.createMesh(buildBall(this.sport));
      this.ballMesh.set(this.sport, bm);
    }
    r.draw(bm, mat4Translation(s.ball.x, s.ball.y, Math.max(0.1, s.ball.z)), { spec: 0.3 });
  }

  private rings = new Map<string, GpuMesh>();
  private ring(r: number, color: number, thick = 0.2): GpuMesh {
    const key = `${r}:${color}:${thick}`;
    let m = this.rings.get(key);
    if (!m) {
      const b = new MeshBuilder();
      const n = Math.max(12, Math.round(r * 14));
      for (let i = 0; i < n; i++) {
        const an = (i / n) * Math.PI * 2;
        b.box(Math.cos(an) * r, Math.sin(an) * r, 0, thick * 1.1, thick * 1.1, 0.05, hex(color));
      }
      m = this.ctx.game.renderer.createMesh(b.build());
      this.rings.set(key, m);
    }
    return m;
  }
  private marker(): GpuMesh {
    return this.ring(0.85, 0xffe14a, 0.24);
  }

  render(dt: number): void {
    if (this.play) {
      const sc = this.play.scene();
      this.scene = sc;
      const co = this.play.cam();
      this.drawScene(sc, this.playIds[0], this.playIds[1], dt, co ?? undefined, this.play.you());
      this.drawPlayHud();
      return;
    }
    const v = this.view();
    const s = choreograph(v.game, v.tMs);
    this.scene = s;
    this.drawScene(s, v.game.homeId, v.game.awayId, dt);
    this.drawHud(v, s);
  }

  private drawPlayHud(): void {
    const p = this.play!;
    const teams = leagueAt(this.sport, this.view().game.season).teams;
    const hn = teams[this.playIds[0]].name;
    const an = teams[this.playIds[1]].name;
    const info = SPORTS.find((x) => x.id === this.sport)!;
    const sc = p.scene();
    const over = p.over
      ? `<div class="vn-play">${p.score.home > p.score.away ? '🏆 You win!' : p.score.home < p.score.away ? 'You lose.' : 'A tie.'} Prize $${prizeFor(this.sport, p.score.home, p.score.away)} · Enter: back to watching · R: rematch</div>`
      : '';
    const html = `<div class="vn-board"><span>${hn} (you)</span><b>${p.score.home}</b><i>${p.label()}</i><b>${p.score.away}</b><span>${an}</span></div>
<div class="vn-title">${info.icon} Playing ${info.name.toLowerCase()} · camera: ${CAM_NAMES[this.camMode]}</div>
${over}${sc.flash && Math.max(0, 1.4 - sc.flashAge / 3600) > 0 ? `<div class="vn-flash" style="opacity:${Math.max(0, Math.min(1, 1.4 - sc.flashAge / 3600)).toFixed(2)}">${sc.flash}</div>` : ''}
<div class="vn-help vn-hint">${p.hint()}</div>
<div class="vn-help vn-esc">Esc: quit match (you forfeit the prize)</div>`;
    if (html !== this.hudKey) {
      this.hudKey = html;
      this.ctx.hud.innerHTML = html;
    }
  }

  private drawHud(v: ReturnType<VenueClient['view']>, s: SceneState): void {
    const teams = leagueAt(this.sport, v.game.season).teams;
    const hn = teams[v.game.homeId].name;
    const an = teams[v.game.awayId].name;
    const [hc] = teamHex(v.game.homeId);
    const [ac] = teamHex(v.game.awayId);
    const css = (n: number) => '#' + n.toString(16).padStart(6, '0');
    const info = SPORTS.find((x) => x.id === this.sport)!;
    const bd = board(this.sport, this.ctx.now());
    const others = bd.games
      .map((g, i) => `<div class="vn-g${i === this.idx ? ' on' : ''}">${i + 1} · ${teams[g.game.homeId].name.split(' ').pop()} ${g.home}–${g.away} ${teams[g.game.awayId].name.split(' ').pop()}${g.phase === 'live' ? ' ●' : ''}</div>`)
      .join('');
    const pct = Math.round((v.tMs / GAME_MS) * 100);
    const html = `<div class="vn-board"><span style="border-bottom:3px solid ${css(hc)}">${hn}</span><b>${v.home}</b><i>${v.live ? `● LIVE ${pct}%` : `REPLAY ${pct}%`}</i><b>${v.away}</b><span style="border-bottom:3px solid ${css(ac)}">${an}</span></div>
<div class="vn-title">${info.icon} ${info.name} · camera: ${CAM_NAMES[this.camMode]}</div>
<div class="vn-games">${others}</div>
${s.flash ? `<div class="vn-flash" style="opacity:${Math.max(0, Math.min(1, 1.4 - s.flashAge / 3600)).toFixed(2)}">${s.flash}</div>` : ''}
<div class="vn-help">${this.tv ? '←/→ or 1–4 game · C camera · S sport · B bets &amp; standings · ↑/↓ channel · Esc stand up' : `1–4 or Q/E switch game · C camera · P play ${info.name.toLowerCase()} yourself ($) · Esc leave`}</div>`;
    const key = html;
    if (key !== this.hudKey) {
      this.hudKey = key;
      this.ctx.hud.innerHTML = html;
    }
  }
}

export const VENUE_CSS = `
#w-venue{position:absolute;inset:0;pointer-events:none;font:600 13px/1.3 system-ui,sans-serif;color:#fff}
#w-venue.hidden{display:none}
#w-venue .vn-board{position:absolute;left:50%;top:12px;transform:translateX(-50%);display:flex;gap:14px;align-items:center;background:#000c;border-radius:12px;padding:8px 18px;font-size:15px}
#w-venue .vn-board b{font-size:26px;font-variant-numeric:tabular-nums;min-width:34px;text-align:center}
#w-venue .vn-board i{font-style:normal;color:#ff6a6a;font-size:11px}
#w-venue .vn-title{position:absolute;left:14px;top:12px;background:#000a;border-radius:8px;padding:6px 10px}
#w-venue .vn-games{position:absolute;right:14px;top:12px;background:#000a;border-radius:10px;padding:6px 10px;font-size:12px}
#w-venue .vn-games div{padding:2px 0;opacity:.7}
#w-venue .vn-games div.on{opacity:1;color:#ffd24a}
#w-venue .vn-flash{position:absolute;left:50%;bottom:16%;transform:translateX(-50%);background:#000c;border-radius:14px;padding:10px 24px;font-size:22px;text-align:center}
#w-venue .vn-help{position:absolute;left:50%;bottom:10px;transform:translateX(-50%);background:#0008;border-radius:8px;padding:5px 12px;font-size:12px;font-weight:500}
#w-venue .vn-hint{white-space:pre-line;bottom:34px;line-height:1.2;font-size:13px}
#w-venue .vn-esc{bottom:8px;opacity:.7}
#w-venue .vn-play{position:absolute;left:50%;top:84px;transform:translateX(-50%);background:#000c;border-radius:12px;padding:8px 16px;font-size:15px;text-align:center}
`;
