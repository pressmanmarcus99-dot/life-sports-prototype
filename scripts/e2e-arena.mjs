// The fight arena and the emote wheel in two real browsers on the real server.  npm run e2e:arena
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(process.env.E2E_OUT ?? join(root, 'e2e-out'));
await mkdir(outDir, { recursive: true });
const port = process.env.E2E_PORT ?? '8107';
const server = spawn(process.execPath, [join(root, 'scripts/dev.mjs')], { env: { ...process.env, PORT: port, WORLD_DATA: join(outDir, `arena-${Date.now()}.json`) }, stdio: 'ignore' });
const url = `http://localhost:${port}/`;
for (let i = 0; i < 80; i++) { try { if ((await fetch(url)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 150)); }
const results = [];
const check = (n, ok, d = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`); };
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const problems = [];
const mk = async (name) => {
  const ctx = await browser.newContext({ viewport: { width: 1024, height: 600 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => problems.push(`${name} pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`${name} console.error: ${m.text()}`); });
  await page.goto(url);
  await page.waitForFunction(() => window.__f1 && window.__f1.watch.active && window.__f1.world.phone);
  await page.waitForTimeout(700);
  return page;
};
const W = (p) => p.evaluate(() => window.__f1.watch.debug());
try {
  const a = await mk('A');
  const b = await mk('B');
  // emote wheel in town
  await a.keyboard.press('KeyG'); await a.waitForTimeout(200);
  check('G opens the emote wheel', (await W(a)).wheel === true);
  await a.screenshot({ path: join(outDir, 'arena-wheel.png') });
  await a.keyboard.press('Digit1');
  const seen = await b.waitForFunction(() => window.__f1.world.crowd.some((p) => (p.em ?? 0) > 0), null, { timeout: 3000 }).then(() => true).catch(() => false);
  await a.waitForTimeout(200);
  check('the other player sees your emote', seen);
  check('picking an emote closes the wheel', (await W(a)).wheel === false);


  // the arena lobby
  for (const p of [a, b]) {
    await p.evaluate(() => { window.__f1.watch.wallet.data.money = 500; window.__f1.watch.wallet.save(); window.__f1.watch.devGoto('arena'); });
    await p.keyboard.press('KeyE'); await p.waitForTimeout(400);
  }
  check('the arena door opens a fight panel', (await W(a)).panel === 'arena', String((await W(a)).panel));
  await a.screenshot({ path: join(outDir, 'arena-lobby.png') });
  await a.click('[data-panel="loadout"]'); await a.waitForTimeout(200);
  check('the loadout screen lists the weapons', (await a.$$('#w-panel [data-panel^="pick:"]')).length > 10);
  await a.screenshot({ path: join(outDir, 'arena-loadout.png') });
  await a.click('[data-panel="pick:greatsword"]'); await a.click('[data-panel="back"]'); await a.waitForTimeout(200);
  check('picking a weapon sticks', await a.evaluate(() => window.__f1.watch.wallet.data.weapon === 'greatsword'));
  await a.click('[data-panel="fight:rookie"]'); await a.waitForTimeout(500);
  await b.click('[data-panel="fight:rookie"]');
  await a.waitForFunction(() => window.__f1.watch.debug().state === 'arena', null, { timeout: 8000 }).catch(() => {});
  let d = await W(a);
  check('joining a ring puts you in the arena', d.state === 'arena', d.state);
  // wait for the lobby to start the fight
  await a.waitForFunction(() => window.__f1.watch.debug().arena?.phase === 'fight', null, { timeout: 30000 }).catch(() => {});
  d = await W(a);
  const db = await W(b);
  check('the fight starts', d.arena?.phase === 'fight', JSON.stringify(d.arena));
  check('both humans and bots are in the same fight', d.arena?.fighters >= 2 && db.arena?.fighters === d.arena?.fighters, `${d.arena?.fighters}/${db.arena?.fighters}`);
  await a.screenshot({ path: join(outDir, 'arena-fight.png') });
  // fight a little: move and swing
  await a.keyboard.down('KeyW'); await a.keyboard.down('ShiftLeft'); await a.keyboard.press('Space'); await a.mouse.click(500, 300); await a.keyboard.press('KeyE'); await a.keyboard.press('Tab'); await a.mouse.click(500, 300, { button: 'right' }); await a.waitForTimeout(1500); await a.keyboard.up('KeyW');
  await b.keyboard.down('KeyW'); await b.mouse.click(500, 300); await b.waitForTimeout(1500); await b.keyboard.up('KeyW');
  check('fighting does not crash and hp is reported', (await W(a)).arena?.hp !== undefined);
  // leave
  await a.keyboard.press('Escape'); await a.waitForTimeout(600);
  check('Escape leaves the arena back to town', (await W(a)).state === 'town', (await W(a)).state);
} catch (e) { check('script ran', false, e.stack); }
await browser.close(); server.kill();
for (const p of problems.slice(0, 8)) console.log('  ' + p);
const bad = results.filter((x) => !x).length;
console.log(`\n${results.length - bad}/${results.length} passed`);
process.exit(bad ? 1 : 0);
