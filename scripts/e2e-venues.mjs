// Sport arenas: walk to a door, go in, watch live games with matching visuals.  npm run e2e:venues
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(process.env.E2E_OUT ?? join(root, 'e2e-out'));
await mkdir(outDir, { recursive: true });
const port = process.env.E2E_PORT ?? '8106';
const server = spawn(process.execPath, [join(root, 'scripts/dev.mjs')], { env: { ...process.env, PORT: port, WORLD_DATA: join(outDir, `venues-${Date.now()}.json`) }, stdio: 'ignore' });
const url = `http://localhost:${port}/`;
for (let i = 0; i < 80; i++) { try { if ((await fetch(url)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 150)); }
const results = [];
const check = (n, ok, d = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`); };
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const problems = [];
const mk = async (name) => {
  const ctx = await browser.newContext({ viewport: { width: 1024, height: 576 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => problems.push(`${name} pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`${name} console.error: ${m.text()}`); });
  await page.goto(url);
  await page.waitForFunction(() => window.__f1 && window.__f1.watch.active && window.__f1.world.phone);
  await page.evaluate(() => { window.__f1.watch.wallet.data.adFree = true; });
  await page.waitForTimeout(600);
  return page;
};
const W = (p) => p.evaluate(() => window.__f1.watch.debug());
const app = async (p, tab) => { await p.evaluate(() => window.__f1.watch.ui.phone.open('bnb')); await p.waitForTimeout(500); if (tab) { await p.click(`[data-venues-tab=${tab}]`); await p.waitForTimeout(200); } };
try {
  const a = await mk('a');
  await a.setViewportSize({ width: 960, height: 540 });
  // 1) The real door flow for one arena: stand at the Hoops Arena door and press E.
  await a.evaluate(() => { const w = window.__f1.watch; w.walker.x = -49; w.walker.y = 48.8; w.walker.yaw = Math.PI / 2; });
  await a.waitForTimeout(500);
  check('a prompt offers entry at the door', /HOOPS ARENA/.test((await W(a)).prompt || ''), (await W(a)).prompt);
  await a.keyboard.press('KeyE');
  await a.waitForTimeout(1200);
  check('E at the door goes into the arena', (await W(a)).state === 'venue');
  for (const [sport, id] of [['basketball', 'hoops'], ['soccer', 'pitch'], ['football', 'gridiron'], ['baseball', 'ballpark']]) {
    await a.evaluate((sp) => { const w = window.__f1.watch; if (w.state === 'venue') w.leaveVenue(); w.enterVenue(sp); }, sport);
    await a.waitForTimeout(1500);
    const hud = await a.textContent('#w-venue');
    check(`${sport}: scoreboard and controls are shown`, /LIVE|REPLAY/.test(hud) && /Esc leave/.test(hud), hud.slice(0, 60));
    await a.screenshot({ path: join(outDir, `venue-${sport}.png`) });
    // Different moments of the same game look different (the action moves).
    const s1 = await a.evaluate(() => JSON.stringify(window.__f1.watch.venue.scene.ball));
    const fps = await a.evaluate(() => new Promise((r) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(f); else r(n / 2); }; requestAnimationFrame(f); }));
    console.log(`   ${sport}: ~${fps.toFixed(1)} fps in software GL`);
    const s2 = await a.evaluate(() => JSON.stringify(window.__f1.watch.venue.scene.ball));
    check(`${sport}: the ball is moving`, s1 !== s2);
    await a.keyboard.press('KeyC'); await a.waitForTimeout(300);
    await a.keyboard.press('Digit2'); await a.waitForTimeout(300);
    check(`${sport}: camera and game keys work`, /game|Sky cam/.test(await a.textContent('#w-venue')) && /2 ·/.test(await a.textContent('#w-venue')));
  }
  // 3) Play each sport: P starts a match you control; finishing it pays the prize.
  for (const [sport, prize] of [['basketball', 300], ['soccer', 350], ['football', 400], ['baseball', 300]]) {
    await a.evaluate((sp) => { const w = window.__f1.watch; if (w.state !== 'venue') w.enterVenue(sp); else { w.venue.stopPlay(); w.leaveVenue(); w.enterVenue(sp); } }, sport);
    await a.waitForTimeout(600);
    await a.keyboard.press('KeyP');
    await a.waitForTimeout(700);
    const hud = await a.textContent('#w-venue');
    check(`${sport}: P starts a match you control`, /Playing/.test(hud) && /\(you\)/.test(hud), hud.slice(0, 80));
    await a.keyboard.down('KeyD'); await a.waitForTimeout(500); await a.keyboard.up('KeyD');
    await a.keyboard.press('Space'); await a.waitForTimeout(400);
    await a.screenshot({ path: join(outDir, `play-${sport}.png`) });
    const before = (await W(a)).money;
    await a.evaluate(() => { const p = window.__f1.watch.venue.play; p.score.home = 9; p.score.away = 2; p.clock = 0.02; if (p.innings !== undefined) { p.inning = p.innings; p.top = false; p.outs = 2; p.balls = 0; p.strikes = 2; p.phase = 'pitch'; p.pitch = { dur: 0.1, tx: 0, ty: 0, fast: true, ball: false }; p.pt = 0; } if ('down' in p) { p.clock = 0; p.phase = 'dead'; p.phaseT = 0.01; } });
    await a.waitForTimeout(2500);
    const after = (await W(a)).money;
    check(`${sport}: winning pays $${prize}`, after - before === prize, `${before} -> ${after}`);
    await a.keyboard.press('Enter'); await a.waitForTimeout(300);
    check(`${sport}: Enter returns to watching`, !(await a.evaluate(() => !!window.__f1.watch.venue.play)));
  }
  await a.keyboard.press('Escape');
  await a.waitForTimeout(800);
  check('Esc returns to the street', (await W(a)).state === 'town');
  check('no page errors', problems.length === 0, problems.join(' | '));
} catch (e) { check('script ran', false, String(e)); }
await browser.close(); server.kill();
process.exit(results.every(Boolean) ? 0 : 1);
