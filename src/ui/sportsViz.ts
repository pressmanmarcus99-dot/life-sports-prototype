// Animated top-down view of a simulated game. Everything is a pure function of (game, fraction played, wall time), so
// every viewer sees the same score and the same scoring moments; player motion in between is decorative.
import type { Game } from '../sports/league';
import { GAME_MS } from '../sports/league';
import { FIELD, choreograph, teamHex } from '../sports/scene';

export const VIZ_W = 300;
export const VIZ_H = 150;

const css = (n: number) => '#' + n.toString(16).padStart(6, '0');
const teamColors = (id: number): [string, string] => {
  const [a, b] = teamHex(id);
  return [css(a), css(b)];
};
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export interface VizArgs {
  g: Game;
  frac: number;
  live: boolean;
  nowMs: number;
  home: number;
  away: number;
  names: [string, string];
}

export function drawGame(ctx: CanvasRenderingContext2D, a: VizArgs): void {
  const { g } = a;
  const W = VIZ_W;
  const H = VIZ_H;
  const [hc, hc2] = teamColors(g.homeId);
  const [ac, ac2] = teamColors(g.awayId);
  ctx.clearRect(0, 0, W, H);
  const tg = a.live ? a.frac * GAME_MS : GAME_MS * 0.9992;
  const sc = choreograph(g, tg);
  const F = FIELD[g.sport];
  // Map pitch metres to canvas pixels (baseball uses a squashed outfield so the whole diamond fits).
  const mp = (x: number, y: number): [number, number] => {
    if (g.sport === 'baseball') return [W / 2 + clamp(x, -135, 135) * 2.4, H - 14 - (y <= 38.8 ? y * 2.4 : 93 + (y - 38.8) * 0.25)];
    return [W / 2 + (x / F.hx) * (W / 2 - 6), H / 2 + (y / F.hy) * (H / 2 - 6)];
  };

  // ---- surface
  if (g.sport === 'basketball') {
    ctx.fillStyle = '#c98f4f';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#fff8';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(4, 4, W - 8, H - 8);
    ctx.beginPath(); ctx.moveTo(W / 2, 4); ctx.lineTo(W / 2, H - 4); ctx.stroke();
    ctx.beginPath(); ctx.arc(W / 2, H / 2, 16, 0, 7); ctx.stroke();
    for (const s of [0, 1]) {
      const x0 = s ? W - 4 : 4;
      ctx.fillStyle = (s ? hc : ac) + '55';
      ctx.fillRect(s ? W - 54 : 4, H / 2 - 26, 50, 52);
      ctx.strokeRect(s ? W - 54 : 4, H / 2 - 26, 50, 52);
      ctx.beginPath(); ctx.arc(x0 + (s ? -54 : 54), H / 2, 26, s ? Math.PI / 2 : -Math.PI / 2, s ? Math.PI * 1.5 : Math.PI / 2); ctx.stroke();
      ctx.fillStyle = '#ff6a2a';
      ctx.beginPath(); ctx.arc(x0 + (s ? -10 : 10), H / 2, 4, 0, 7); ctx.fill();
    }
  } else if (g.sport === 'soccer') {
    for (let i = 0; i < 10; i++) { ctx.fillStyle = i % 2 ? '#2f8f46' : '#34a04e'; ctx.fillRect((W / 10) * i, 0, W / 10 + 1, H); }
    ctx.strokeStyle = '#fffd';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(5, 5, W - 10, H - 10);
    ctx.beginPath(); ctx.moveTo(W / 2, 5); ctx.lineTo(W / 2, H - 5); ctx.stroke();
    ctx.beginPath(); ctx.arc(W / 2, H / 2, 18, 0, 7); ctx.stroke();
    ctx.strokeRect(5, H / 2 - 30, 36, 60); ctx.strokeRect(W - 41, H / 2 - 30, 36, 60);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 3;
    ctx.strokeRect(1, H / 2 - 12, 4, 24); ctx.strokeRect(W - 5, H / 2 - 12, 4, 24);
  } else if (g.sport === 'football') {
    ctx.fillStyle = '#2d7d3c'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = hc + 'aa'; ctx.fillRect(0, 0, 26, H);
    ctx.fillStyle = ac + 'aa'; ctx.fillRect(W - 26, 0, 26, H);
    ctx.strokeStyle = '#fffb'; ctx.lineWidth = 1;
    for (let i = 0; i <= 10; i++) { const x = 26 + ((W - 52) / 10) * i; ctx.beginPath(); ctx.moveTo(x, 4); ctx.lineTo(x, H - 4); ctx.stroke(); }
    ctx.strokeRect(1, 1, W - 2, H - 2);
  } else {
    // baseball: a diamond seen from above, home plate at the bottom
    ctx.fillStyle = '#3f9a4a'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#b98b55';
    ctx.beginPath(); ctx.moveTo(W / 2, H - 14); ctx.lineTo(W / 2 + 54, H - 60.6); ctx.lineTo(W / 2, H - 107); ctx.lineTo(W / 2 - 54, H - 60.6); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#4fae5a';
    ctx.beginPath(); ctx.moveTo(W / 2, H - 22); ctx.lineTo(W / 2 + 44, H - 60.6); ctx.lineTo(W / 2, H - 99); ctx.lineTo(W / 2 - 44, H - 60.6); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff';
    for (const [x, y] of [[W / 2, H - 14], [W / 2 + 46.6, H - 60.6], [W / 2, H - 107.2], [W / 2 - 46.6, H - 60.6]]) ctx.fillRect(x - 3, y - 3, 6, 6);
  }

  // ---- players
  const dot = (x: number, y: number, col: string, edge: string, r = 3.6) => {
    ctx.fillStyle = col; ctx.strokeStyle = edge; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.stroke();
  };
  for (const p of sc.actors) {
    const [x, y] = mp(p.x, p.y);
    const home = p.team === 0;
    dot(x, y, home ? hc : ac, home ? hc2 : ac2, p.role === 'gk' ? 3.2 : 3.6);
  }
  // ---- ball (a shadow on the ground, the ball a little above it)
  const [bx, byy] = mp(sc.ball.x, sc.ball.y);
  ctx.fillStyle = '#0006';
  ctx.beginPath(); ctx.ellipse(bx, byy + 1, 2.6, 1.4, 0, 0, 7); ctx.fill();
  const lift = Math.min(18, sc.ball.z * (g.sport === 'baseball' ? 0.5 : 1.6));
  ctx.fillStyle = g.sport === 'soccer' ? '#fff' : g.sport === 'football' ? '#7a3b12' : g.sport === 'basketball' ? '#e8581c' : '#fff';
  ctx.strokeStyle = '#000';
  ctx.beginPath(); ctx.arc(bx, byy - lift, g.sport === 'baseball' ? 2.4 : 3.2, 0, 7); ctx.fill(); ctx.stroke();

  // ---- scoreboard overlay
  ctx.fillStyle = '#000b';
  ctx.fillRect(W / 2 - 70, 0, 140, 16);
  ctx.font = 'bold 11px system-ui,sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = hc2; ctx.fillText(String(a.home), W / 2 - 52, 8);
  ctx.fillStyle = '#fff'; ctx.fillText(a.live ? `${Math.round(a.frac * 100)}%` : 'FINAL', W / 2, 8);
  ctx.fillStyle = ac2; ctx.fillText(String(a.away), W / 2 + 52, 8);
  ctx.textAlign = 'left'; ctx.fillStyle = hc; ctx.fillRect(W / 2 - 68, 12, 24, 3); ctx.fillStyle = ac; ctx.fillRect(W / 2 + 44, 12, 24, 3);

  // ---- scoring flash
  if (a.live && sc.flash) {
    const alpha = clamp(1 - sc.flashAge / 4500, 0, 1);
    ctx.fillStyle = `rgba(0,0,0,${0.55 * alpha})`;
    ctx.fillRect(0, H / 2 - 16, W, 32);
    ctx.fillStyle = `rgba(255,255,255,${alpha})`;
    ctx.font = 'bold 13px system-ui,sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(sc.flash.slice(0, 44), W / 2, H / 2);
    ctx.textAlign = 'left';
  }
}
