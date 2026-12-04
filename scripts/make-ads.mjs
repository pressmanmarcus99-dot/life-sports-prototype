// Renders the in-game commercials into public/ads/*.mp4: animated 2D scenes (drawn in a canvas, captured frame by frame in
// Chromium) plus a synthesized jingle, encoded with ffmpeg. Run:  node scripts/make-ads.mjs [id ...]
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public/ads');
await mkdir(out, { recursive: true });
const W = 640, H = 360, FPS = 24, SECS = 12;
const ids = process.argv.slice(2).length ? process.argv.slice(2) : ['bets', 'bnb', 'ticket', 'burger', 'arena', 'realty'];

const SCENES = String.raw`
const W = 640, H = 360;
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const ease = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };
const out3 = (x) => 1 - Math.pow(1 - clamp(x), 3);
const seg = (t, a, b) => clamp((t - a) / (b - a));
const rnd = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
function grad(c, a, b) { const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, a); g.addColorStop(1, b); c.fillStyle = g; c.fillRect(0, 0, W, H); }
function text(c, s, x, y, size, col, o = {}) { c.save(); c.globalAlpha = o.a ?? 1; c.font = (o.w ?? '800') + ' ' + size + 'px system-ui, Helvetica, Arial, sans-serif'; c.textAlign = o.align ?? 'center'; c.textBaseline = 'middle'; if (o.shadow) { c.shadowColor = o.shadow; c.shadowBlur = o.blur ?? 18; } c.fillStyle = col; c.fillText(s, x, y); c.restore(); }
function rr(c, x, y, w, h, r, col) { c.beginPath(); c.roundRect(x, y, w, h, r); c.fillStyle = col; c.fill(); }
function vignette(c, t) { const g = c.createRadialGradient(W / 2, H / 2, H * 0.4, W / 2, H / 2, H * 0.95); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.55)'); c.fillStyle = g; c.fillRect(0, 0, W, H); }
function endCard(c, t, brand, cta, col) { const k = ease(seg(t, 9.4, 10.2)); if (k <= 0) return; c.save(); c.globalAlpha = k; c.fillStyle = 'rgba(8,10,16,0.92)'; c.fillRect(0, 0, W, H); text(c, brand, W / 2, H / 2 - 24, 46, col, { shadow: col, blur: 24 }); text(c, cta, W / 2, H / 2 + 28, 20, '#e8ecf4', { w: '600' }); const p = 0.5 + 0.5 * Math.sin(t * 5); rr(c, W / 2 - 110, H / 2 + 62, 220, 38, 19, col); text(c, 'IN-GAME NOW', W / 2, H / 2 + 81, 15, '#10141c', { a: 0.7 + 0.3 * p }); c.restore(); }
function badge(c, t) { text(c, 'AD', 24, 20, 12, '#fff', { a: 0.7, w: '700' }); }
function star(c, x, y, r, col) { c.save(); c.translate(x, y); c.fillStyle = col; c.beginPath(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 - Math.PI / 2, rad = i % 2 ? r * 0.45 : r; c.lineTo(Math.cos(a) * rad, Math.sin(a) * rad); } c.fill(); c.restore(); }

function car(c, x, y, s, col) { c.save(); c.translate(x, y); c.scale(s, s); c.fillStyle = '#111'; c.fillRect(-8, 6, 14, 8); c.fillRect(34, 6, 14, 8); rr(c, -6, -2, 60, 14, 5, col); c.beginPath(); c.moveTo(14, -2); c.lineTo(26, -12); c.lineTo(40, -2); c.fillStyle = col; c.fill(); c.fillStyle = '#fff'; c.fillRect(24, -8, 6, 5); c.fillStyle = '#222'; c.fillRect(54, 4, 8, 3); c.fillRect(-14, -4, 10, 14); c.restore(); }

const S = {
  bets(c, t) {
    grad(c, '#0b1020', '#1b0f2e');
    for (let i = 0; i < 40; i++) { const x = (rnd(i) * W + t * (40 + rnd(i + 9) * 80)) % W; c.fillStyle = 'rgba(120,160,255,' + (0.15 + rnd(i + 3) * 0.25) + ')'; c.fillRect(x, rnd(i + 5) * H, 30 + rnd(i) * 40, 2); }
    c.fillStyle = '#16192b'; c.fillRect(0, 230, W, 130);
    for (let i = 0; i < 20; i++) { c.fillStyle = i % 2 ? '#fff' : '#d33'; c.fillRect(((i * 40 - t * 260) % (W + 40) + W + 40) % (W + 40) - 40, 232, 40, 6); }
    const lanes = [['#e8392f', 0], ['#2f7de8', 1], ['#f2c230', 2]];
    for (const [col, i] of lanes) { const sp = 90 + i * 18; const x = -80 + ((t * sp + i * 120) % (W + 200)); car(c, x, 262 + i * 30, 1.5, col); }
    const k = out3(seg(t, 0.3, 1.2));
    text(c, 'BETS', W / 2, 70 - (1 - k) * 40, 70, '#ffd54a', { a: k, shadow: '#ffb300', blur: 30 });
    text(c, 'live odds on every race channel', W / 2, 120, 20, '#cfd8ff', { a: ease(seg(t, 1.2, 2)), w: '600' });
    // odds ticker
    const rows = ['VER  1.85', 'NOR  3.20', 'LEC  4.75', 'HAM  6.10', 'RUS  9.50'];
    const k2 = ease(seg(t, 2.4, 3.2));
    rows.forEach((r, i) => { const a = clamp(k2 * 5 - i); const x = 70 + (1 - a) * -200; rr(c, x, 150 + i * 0, 0, 0, 0, '#0000'); });
    const base = 3.2;
    rows.forEach((r, i) => { const a = ease(seg(t, base + i * 0.25, base + 0.5 + i * 0.25)); const cx = 100 + i * 112; rr(c, cx - 48, 150 + (1 - a) * 40, 100, 44, 8, 'rgba(255,213,74,' + 0.14 * a + ')'); text(c, r.split('  ')[0], cx + 2, 163 + (1 - a) * 40, 14, '#fff', { a, w: '700' }); const v = (parseFloat(r.split('  ')[1]) * (1 + Math.sin(t * 3 + i) * 0.04)).toFixed(2); text(c, v, cx + 2, 184 + (1 - a) * 40, 20, '#6bff9e', { a, shadow: '#1f8a4c', blur: 8 }); });
    // coins
    if (t > 5) for (let i = 0; i < 26; i++) { const st = 5 + i * 0.12; const y = -20 + (t - st) * 150; if (y < -20 || y > H) continue; const x = 40 + rnd(i * 3) * (W - 80); c.save(); c.translate(x, y); c.scale(Math.abs(Math.cos(t * 4 + i)) * 0.8 + 0.2, 1); c.beginPath(); c.arc(0, 0, 9, 0, 7); c.fillStyle = '#ffcc33'; c.fill(); c.strokeStyle = '#b88400'; c.lineWidth = 2; c.stroke(); c.restore(); }
    text(c, 'Build a parlay. Win big.', W / 2, 322, 26, '#fff', { a: ease(seg(t, 6.2, 7.2)), shadow: '#000' });
    vignette(c, t); badge(c, t); endCard(c, t, 'BETS APP', 'Open it on your phone', '#ffd54a');
  },
  bnb(c, t) {
    const dusk = ease(seg(t, 0, 6));
    const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, dusk < 0.5 ? '#76b8ff' : '#27305f'); g.addColorStop(1, dusk < 0.5 ? '#ffd9a0' : '#e0735a'); c.fillStyle = g; c.fillRect(0, 0, W, H);
    const mix = (a, b, k) => a + (b - a) * k;
    c.fillStyle = 'rgba(255,200,120,' + (0.6 * (1 - dusk)) + ')'; c.beginPath(); c.arc(mix(500, 540, dusk), mix(90, 250, dusk), 36, 0, 7); c.fill();
    c.fillStyle = 'rgba(255,255,230,' + dusk + ')'; c.beginPath(); c.arc(120, 70, 20, 0, 7); c.fill();
    for (let i = 0; i < 40; i++) { c.fillStyle = 'rgba(255,255,255,' + dusk * rnd(i) * (0.4 + 0.4 * Math.sin(t * 3 + i)) + ')'; c.fillRect(rnd(i + 1) * W, rnd(i + 2) * 140, 2, 2); }
    c.fillStyle = '#1d3b2a'; c.fillRect(0, 290, W, 70);
    const cols = ['#e7d6b0', '#c98d5a', '#b8c1d6', '#e9a3a3', '#a6d0b2'];
    for (let i = 0; i < 5; i++) { const a = out3(seg(t, 0.6 + i * 0.3, 1.4 + i * 0.3)); const x = 40 + i * 118, w = 96, h = 90 * a; c.fillStyle = cols[i]; c.fillRect(x, 290 - h, w, h); c.fillStyle = '#6b3a2a'; c.beginPath(); c.moveTo(x - 8, 290 - h); c.lineTo(x + w / 2, 290 - h - 40 * a); c.lineTo(x + w + 8, 290 - h); c.fill(); const lit = dusk > 0.35 + i * 0.1; c.fillStyle = lit ? '#ffe08a' : '#7aa0c8'; c.fillRect(x + 14, 290 - h + 18 * a, 24, 22 * a); c.fillRect(x + 58, 290 - h + 18 * a, 24, 22 * a); if (lit) { c.fillStyle = 'rgba(255,224,138,0.25)'; c.fillRect(x + 6, 290 - h + 10 * a, 90, 40 * a); } }
    const k = out3(seg(t, 0.2, 1));
    text(c, 'Earth B&B', W / 2, 50 - (1 - k) * 30, 54, '#fff', { a: k, shadow: '#e0245e', blur: 22 });
    text(c, 'Rent out a home. Sleep anywhere.', W / 2, 96, 22, '#fff', { a: ease(seg(t, 1.2, 2)), w: '600', shadow: '#0008', blur: 6 });
    // price tags popping
    const tags = [['$90 / night', 118, 170], ['$140 / night', 350, 190], ['$60 / night', 520, 175]];
    tags.forEach(([s, x, y], i) => { const a = out3(seg(t, 3 + i * 0.7, 3.5 + i * 0.7)); if (a <= 0) return; c.save(); c.translate(x, y - Math.sin(t * 2 + i) * 4); c.scale(a, a); rr(c, -52, -16, 104, 32, 16, '#fff'); text(c, s, 0, 0, 15, '#e0245e', {}); c.restore(); });
    // bed icon + zzz
    const z = ease(seg(t, 6, 7));
    if (z > 0) { rr(c, 250, 308, 140, 30, 6, '#8a5a34'); rr(c, 256, 292, 128, 22, 8, '#fff'); rr(c, 256, 292, 40, 22, 8, '#cfe0ff'); ['Z', 'z', 'z'].forEach((s, i) => text(c, s, 380 + i * 22, 280 - i * 24 - ((t * 20 + i * 10) % 20), 28 - i * 6, '#fff', { a: z * 0.9 })); }
    text(c, 'Every home has its own address.', W / 2, 340, 18, '#fff', { a: ease(seg(t, 7.2, 8.2)), w: '600', shadow: '#000' });
    vignette(c, t); badge(c, t); endCard(c, t, 'EARTH B&B', 'List your home. Book a stay.', '#ff5c8a');
  },
  ticket(c, t) {
    grad(c, '#0d1630', '#050914');
    c.fillStyle = 'rgba(80,120,255,0.07)'; for (let i = 0; i < 12; i++) c.fillRect(0, i * 30 + (t * 20) % 30, W, 1);
    const k = out3(seg(t, 0.2, 1.1));
    // TV
    c.save(); c.translate(W / 2, 205); c.scale(0.7 + 0.3 * k, 0.7 + 0.3 * k); rr(c, -190, -120, 380, 230, 16, '#1a1a1f'); rr(c, -176, -106, 352, 200, 8, '#05160d');
    // field
    const sport = Math.floor(t / 2.2) % 4; const col = ['#2e8b3c', '#1f7a35', '#2f7d2f', '#b5793a'][sport]; c.fillStyle = col; c.fillRect(-176, -106, 352, 200); c.strokeStyle = 'rgba(255,255,255,0.7)'; c.lineWidth = 2;
    if (sport === 0) { c.beginPath(); c.moveTo(0, 70); c.lineTo(80, 0); c.lineTo(0, -70); c.lineTo(-80, 0); c.closePath(); c.stroke(); }
    if (sport === 1) { c.strokeRect(-150, -80, 300, 160); c.beginPath(); c.moveTo(0, -80); c.lineTo(0, 80); c.stroke(); c.beginPath(); c.arc(0, 0, 36, 0, 7); c.stroke(); }
    if (sport === 2) { for (let i = -3; i <= 3; i++) { c.beginPath(); c.moveTo(i * 44, -86); c.lineTo(i * 44, 86); c.stroke(); } }
    if (sport === 3) { c.strokeRect(-150, -80, 300, 160); c.beginPath(); c.arc(-150, 0, 36, -1.57, 1.57); c.stroke(); c.beginPath(); c.arc(150, 0, 36, 1.57, 4.71); c.stroke(); }
    for (let i = 0; i < 10; i++) { const px = Math.sin(t * 1.3 + i * 1.7) * 130, py = Math.cos(t * 1.1 + i * 2.3) * 60; c.fillStyle = i < 5 ? '#ff4d4d' : '#4da6ff'; c.beginPath(); c.arc(px, py, 6, 0, 7); c.fill(); }
    const bx = Math.sin(t * 2.1) * 120, by = Math.cos(t * 1.7) * 55; c.fillStyle = '#fff'; c.beginPath(); c.arc(bx, by, 4, 0, 7); c.fill();
    rr(c, -80, -104, 160, 22, 6, 'rgba(0,0,0,0.75)'); text(c, ['BAS 3 - 2 SOX', 'UTD 1 - 1 CITY', 'BEARS 17 - 14 WOLVES', 'KINGS 88 - 85 STORM'][sport], 0, -93, 13, '#fff', { w: '700' });
    c.restore();
    text(c, 'LIVE TV TICKET', W / 2, 46, 40, '#4da6ff', { a: k, shadow: '#1f6fe0', blur: 26 });
    text(c, ['Baseball', 'Soccer', 'Football', 'Basketball'][Math.floor(t / 2.2) % 4], W / 2, 338, 24, '#fff', { w: '700' });
    const ln = ['Four leagues.', 'One real season.', 'Every TV you own.', 'Bet. Parlay. Win.'];
    ln.forEach((s, i) => text(c, s, W / 2, 84, 20, '#cfe0ff', { a: ease(seg(t, 1.6 + i * 1.9, 2.2 + i * 1.9)) * (1 - ease(seg(t, 3.1 + i * 1.9, 3.5 + i * 1.9))), w: '700' }));
    vignette(c, t); badge(c, t); endCard(c, t, 'LIVE TV TICKET', 'Sports Center on every TV you own', '#4da6ff');
  },
  burger(c, t) {
    grad(c, '#ffd9a3', '#ff8a4c');
    for (let i = 0; i < 16; i++) { const a = i / 16 * 6.283 + t * 0.15; c.fillStyle = 'rgba(255,255,255,0.12)'; c.beginPath(); c.moveTo(W / 2, 220); c.lineTo(W / 2 + Math.cos(a) * 700, 220 + Math.sin(a) * 700); c.lineTo(W / 2 + Math.cos(a + 0.1) * 700, 220 + Math.sin(a + 0.1) * 700); c.fill(); }
    const layers = [['#e8a851', 50, 'bun-bottom'], ['#6a3a1e', 28, 'patty'], ['#ffd23d', 12, 'cheese'], ['#5fb83a', 14, 'lettuce'], ['#e04040', 14, 'tomato'], ['#6a3a1e', 28, 'patty'], ['#e8a851', 56, 'bun-top']];
    let y = 290;
    layers.forEach(([col, h, name], i) => { const a = out3(seg(t, 0.8 + i * 0.55, 1.4 + i * 0.55)); const drop = (1 - a) * 220; const w = name === 'lettuce' ? 250 : name === 'cheese' ? 232 : 220; y -= h * 0.86; c.save(); c.globalAlpha = a; c.translate(W / 2, y - drop); if (name.startsWith('bun')) { c.fillStyle = col; c.beginPath(); c.ellipse(0, 0, w / 2, h * (name === 'bun-top' ? 0.9 : 0.5), 0, name === 'bun-top' ? Math.PI : 0, name === 'bun-top' ? 0 : Math.PI, name === 'bun-top'); c.closePath(); c.fill(); if (name === 'bun-top') for (let s = 0; s < 14; s++) { c.fillStyle = '#fff3c4'; c.fillRect(-90 + rnd(s) * 180, -h * 0.7 + rnd(s + 3) * 24, 7, 3); } } else { rr(c, -w / 2, -h / 2, w, h, name === 'patty' ? 14 : 6, col); if (name === 'lettuce') { c.strokeStyle = '#3f8a24'; c.lineWidth = 3; c.beginPath(); for (let x = -w / 2; x < w / 2; x += 14) c.lineTo(x, Math.sin(x) * 4); c.stroke(); } } c.restore(); });
    if (t > 5) for (let i = 0; i < 12; i++) { const a = (t * 0.7 + i / 12) % 1; c.fillStyle = 'rgba(255,255,255,' + (0.35 * (1 - a)) + ')'; c.beginPath(); c.arc(W / 2 - 60 + rnd(i) * 120, 200 - a * 120, 8 + a * 14, 0, 7); c.fill(); }
    const k = out3(seg(t, 0.2, 1));
    text(c, 'BURGER SHACK', W / 2, 44 - (1 - k) * 30, 52, '#fff', { a: k, shadow: '#b33a00', blur: 16 });
    text(c, 'Now hiring on Main Street', 160, 150, 20, '#4a1d00', { a: ease(seg(t, 5.2, 6)), w: '700' });
    text(c, 'Work a shift. Get paid.', 160, 182, 20, '#4a1d00', { a: ease(seg(t, 6.2, 7)), w: '700' });
    text(c, 'Eat. Win races.', 160, 214, 20, '#4a1d00', { a: ease(seg(t, 7.2, 8)), w: '700' });
    const p = ease(seg(t, 8, 8.8)); if (p > 0) { c.save(); c.translate(520, 230); c.rotate(-0.2); c.scale(p, p); star(c, 0, 0, 52, '#e63b2e'); text(c, '$', 0, 2, 38, '#fff', {}); c.restore(); }
    vignette(c, t); badge(c, t); endCard(c, t, 'BURGER SHACK', 'Order takeout on your phone', '#ff8a4c');
  },
  arena(c, t) {
    grad(c, '#1a0b2b', '#08040f');
    for (let i = 0; i < 60; i++) { const x = rnd(i) * W, y = ((rnd(i + 2) * H - t * (20 + rnd(i) * 30)) % H + H) % H; c.fillStyle = 'rgba(190,140,255,' + (0.2 + rnd(i + 7) * 0.4) + ')'; c.fillRect(x, y, 2, 2); }
    c.fillStyle = '#2a1844'; c.beginPath(); c.ellipse(W / 2, 300, 300, 46, 0, 0, 7); c.fill(); c.strokeStyle = '#7a4fd0'; c.lineWidth = 3; c.stroke();
    // two fighters + clashing swords
    const clash = Math.max(0, Math.sin(t * 3.2)); const ang = (a) => a + clash * 0.5;
    function fighter(x, dir, col) { c.save(); c.translate(x + dir * clash * 24, 220); c.fillStyle = col; rr(c, -14, -52, 28, 62, 8, col); c.beginPath(); c.arc(0, -64, 14, 0, 7); c.fillStyle = '#e8c9a8'; c.fill(); c.fillStyle = col; c.fillRect(-12, 10, 10, 40); c.fillRect(2, 10, 10, 40); c.save(); c.translate(dir * 12, -30); c.rotate(dir * (-0.9 + clash * 0.9)); c.fillStyle = '#d9e2f2'; c.fillRect(0, -4, dir * 72, 6); c.fillStyle = '#c9a24a'; c.fillRect(0, -9, 6, 16); c.restore(); c.restore(); }
    fighter(W / 2 - 80, 1, '#3a6fe0'); fighter(W / 2 + 80, -1, '#e0463a');
    if (clash > 0.9) for (let i = 0; i < 14; i++) { const a = rnd(i + Math.floor(t * 3)) * 6.283, r = 10 + rnd(i + 4) * 50; c.fillStyle = '#ffe7a0'; c.fillRect(W / 2 + Math.cos(a) * r, 172 + Math.sin(a) * r, 3, 3); }
    c.fillStyle = 'rgba(255,255,255,' + (clash > 0.95 ? 0.25 : 0) + ')'; c.fillRect(0, 0, W, H);
    const k = out3(seg(t, 0.2, 1));
    text(c, 'AETHERFALL', W / 2, 52 - (1 - k) * 30, 56, '#d6b8ff', { a: k, shadow: '#7a4fd0', blur: 28 });
    text(c, 'ARENA', W / 2, 98, 30, '#fff', { a: k, w: '700' });
    ['Pick a ring.', 'Fight with friends or bots.', 'Win prize money.'].forEach((s, i) => text(c, s, W / 2, 330 + 0, 22, '#fff', { a: ease(seg(t, 3 + i * 2, 3.7 + i * 2)) * (1 - ease(seg(t, 4.6 + i * 2, 5 + i * 2))), shadow: '#000' }));
    vignette(c, t); badge(c, t); endCard(c, t, 'AETHERFALL ARENA', 'The purple building in west town', '#b88cff');
  },
  realty(c, t) {
    grad(c, '#cfe6ff', '#eaf3ff');
    c.fillStyle = '#7fbf6a'; c.fillRect(0, 250, W, 110); c.fillStyle = '#9a9a9a'; c.fillRect(0, 300, W, 30);
    for (let i = 0; i < 4; i++) { c.fillStyle = 'rgba(255,255,255,0.8)'; c.beginPath(); const x = ((i * 200 + t * 14) % (W + 200)) - 100; c.ellipse(x, 60 + i * 20, 50, 16, 0, 0, 7); c.fill(); }
    // house builds
    const a1 = out3(seg(t, 0.8, 2.2)), a2 = out3(seg(t, 2.2, 3.4));
    c.fillStyle = '#e3d3b8'; c.fillRect(220, 250 - 110 * a1, 200, 110 * a1);
    c.fillStyle = '#b54a2a'; c.beginPath(); c.moveTo(205, 140 + (1 - a2) * 110); c.lineTo(320, 70 + (1 - a2) * 110 + (1 - a2) * 0); c.lineTo(435, 140 + (1 - a2) * 110); c.fill();
    if (a2 > 0.5) { c.fillStyle = '#6b4a2a'; c.fillRect(300, 190, 40, 60); c.fillStyle = '#9fd0ff'; c.fillRect(235, 170, 40, 36); c.fillRect(365, 170, 40, 36); }
    const sign = out3(seg(t, 4, 5)); if (sign > 0) { c.save(); c.translate(160, 252); c.scale(sign, sign); c.fillStyle = '#6b4a2a'; c.fillRect(-3, -50, 6, 50); rr(c, -52, -66, 104, 34, 5, '#fff'); c.strokeStyle = '#2a5fb0'; c.lineWidth = 2; c.strokeRect(-50, -64, 100, 30); text(c, '1 APEX ST', 0, -49, 14, '#2a5fb0', {}); c.restore(); }
    // key
    const kk = out3(seg(t, 5.4, 6.4)); if (kk > 0) { c.save(); c.translate(520, 200 - (1 - kk) * 120); c.rotate(-0.4 + Math.sin(t * 3) * 0.1); c.fillStyle = '#e8b13a'; c.beginPath(); c.arc(0, 0, 26, 0, 7); c.fill(); c.fillStyle = '#cfe6ff'; c.beginPath(); c.arc(0, 0, 10, 0, 7); c.fill(); c.fillStyle = '#e8b13a'; c.fillRect(20, -5, 74, 10); c.fillRect(70, 5, 8, 16); c.fillRect(84, 5, 8, 12); c.restore(); }
    const k = out3(seg(t, 0.2, 1));
    text(c, 'REALTY OFFICE', W / 2, 36 - (1 - k) * 30, 44, '#1d4a99', { a: k, shadow: '#fff', blur: 8 });
    text(c, 'Your first home. Your own address.', W / 2, 330, 24, '#10305f', { a: ease(seg(t, 6.6, 7.6)), shadow: '#fff', blur: 4 });
    vignette(c, t); badge(c, t); endCard(c, t, 'REALTY OFFICE', 'The blue building on Main Street', '#4a8cff');
  },
};
window.render = (id, t) => { const c = document.getElementById('c').getContext('2d'); c.clearRect(0, 0, W, H); S[id](c, t); return document.getElementById('c').toDataURL('image/jpeg', 0.86); };
`;

// A little jingle per ad: arpeggio notes with a soft envelope and a bass pulse.
function jingle(id) {
  const sr = 22050, n = sr * SECS;
  const buf = new Int16Array(n);
  const scale = { bets: [0, 4, 7, 12, 7, 4], bnb: [0, 2, 4, 7, 9, 7, 4, 2], ticket: [0, 7, 12, 7, 0, 5, 9, 5], burger: [0, 4, 7, 4, 2, 5, 9, 5], arena: [0, 3, 7, 3, 0, 3, 7, 10], realty: [0, 4, 7, 11, 7, 4] }[id];
  const root = { bets: 220, bnb: 261.6, ticket: 196, burger: 293.7, arena: 164.8, realty: 246.9 }[id];
  const step = id === 'arena' ? 0.2 : 0.3;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const k = Math.floor(t / step), ph = (t % step) / step;
    const f = root * Math.pow(2, scale[k % scale.length] / 12) * (k % 16 >= 8 ? 2 : 1);
    const env = Math.min(1, ph * 12) * Math.pow(1 - ph, 1.6);
    let v = Math.sin(2 * Math.PI * f * t) * 0.5 + Math.sin(2 * Math.PI * f * 2 * t) * 0.15;
    const bf = root / 2, bp = (t % (step * 2)) / (step * 2);
    v += Math.sin(2 * Math.PI * bf * t) * 0.45 * Math.pow(1 - bp, 2);
    const fade = Math.min(1, t / 0.3, (SECS - t) / 1);
    buf[i] = Math.max(-1, Math.min(1, v * env * 0.6 * fade)) * 26000;
  }
  const wav = Buffer.alloc(44 + n * 2);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + n * 2, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(sr, 24); wav.writeUInt32LE(sr * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(n * 2, 40);
  Buffer.from(buf.buffer).copy(wav, 44);
  return wav;
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: W, height: H } });
await page.setContent(`<canvas id="c" width="${W}" height="${H}"></canvas>`);
await page.evaluate(SCENES);
for (const id of ids) {
  const wavPath = join(out, `${id}.wav`);
  await writeFile(wavPath, jingle(id));
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-', '-i', wavPath, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '27', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '64k', '-shortest', '-movflags', '+faststart', join(out, `${id}.mp4`)], { stdio: ['pipe', 'inherit', 'inherit'] });
  for (let f = 0; f < FPS * SECS; f++) {
    const url = await page.evaluate(([i, t]) => window.render(i, t), [id, f / FPS]);
    const ok = ff.stdin.write(Buffer.from(url.split(',')[1], 'base64'));
    if (!ok) await new Promise((r) => ff.stdin.once('drain', r));
  }
  ff.stdin.end();
  await new Promise((r) => ff.on('close', r));
  await rm(wavPath);
  console.log('made', id);
}
await browser.close();
