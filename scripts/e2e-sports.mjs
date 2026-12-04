// Live TV Ticket + Sports Center in two real browsers: the same shared season for everyone, betting, parlays, ads.  npm run e2e:sports
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(process.env.E2E_OUT ?? join(root, 'e2e-out'));
await mkdir(outDir, { recursive: true });
const port = process.env.E2E_PORT ?? '8106';
const server = spawn(process.execPath, [join(root, 'scripts/dev.mjs')], { env: { ...process.env, PORT: port, WORLD_DATA: join(outDir, `sports-${Date.now()}.json`) }, stdio: 'ignore' });
const url = `http://localhost:${port}/`;
for (let i = 0; i < 80; i++) { try { if ((await fetch(url)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 150)); }
const results = [];
const check = (n, ok, d = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`); };
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const problems = [];
const mk = async (name) => {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 700 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => problems.push(`${name} pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`${name} console.error: ${m.text()}`); });
  await page.goto(url);
  await page.waitForFunction(() => window.__f1 && window.__f1.watch.active && window.__f1.world.phone);
  await page.waitForTimeout(600);
  return page;
};
const W = (p) => p.evaluate(() => window.__f1.watch.debug());
const phone = (p, v) => p.evaluate((x) => window.__f1.watch.ui.phone.open(x), v).then(() => p.waitForTimeout(300));
try {
  const a = await mk('A');
  const b = await mk('B');
  await a.evaluate(() => { window.__f1.watch.wallet.data.money = 2000; window.__f1.watch.wallet.save(); });
  await b.evaluate(() => { window.__f1.watch.wallet.data.money = 2000; window.__f1.watch.wallet.save(); });

  // commercials: a player without the Ad-Free Pass sees an unskippable video first
  await a.evaluate(() => { window.__f1.watch.wallet.data.ticket = true; window.__f1.watch.wallet.save(); });
  await phone(a, 'sports');
  await a.waitForSelector('#w-ad video', { timeout: 3000 }).catch(() => {});
  check('opening Sports Center plays a video commercial first', !!(await a.$('#w-ad video')));
  await a.keyboard.press('Escape'); await a.keyboard.press('Enter'); await a.waitForTimeout(300);
  check('the commercial cannot be skipped with keys', !!(await a.$('#w-ad')));
  const src = await a.evaluate(() => document.querySelector('#w-ad video').currentSrc);
  const resp = await a.evaluate(async (u) => { const r = await fetch(u); return [r.status, r.headers.get('content-type'), (await r.arrayBuffer()).byteLength]; }, src);
  check('the video file is served', resp[0] === 200 && resp[1] === 'video/mp4' && resp[2] > 50000, JSON.stringify(resp));
  await a.evaluate(() => { const w = window.__f1.watch.wallet; w.data.money = 2000; w.save(); });
  await a.click('#w-ad-pass'); await a.waitForTimeout(500);
  check('the Ad-Free Pass buys its way out for good', !(await a.$('#w-ad')) && await a.evaluate(() => window.__f1.watch.wallet.data.adFree && window.__f1.watch.wallet.money === 1600));
  await a.evaluate(() => { const w = window.__f1.watch.wallet; w.data.ticket = false; w.data.money = 2000; w.save(); });
  await phone(a, 'sports');
  check('without the ticket, the Sports app is locked', !!(await a.$('#p-sports-store')));
  await phone(a, 'home');
  check('the home screen shows an ad for in-game things', ((await a.textContent('.p-ad')) || '').length > 20);
  await phone(a, 'store');
  await a.click('[data-store=ticket]'); await a.waitForTimeout(400);
  check('the Live TV Ticket is bought in the phone Store', (await W(a)).money === 1750 && await a.evaluate(() => window.__f1.watch.wallet.data.ticket));
  await phone(a, 'sports');
  check('after buying, Sports Center works on the phone', !!(await a.$('.sc')) && !(await a.$('#p-sports-store')));
  await a.waitForTimeout(500);
  check('live/final games draw an animated field', (await a.$$('.sc canvas[data-viz]')).length === 4);
  for (const sp of ['basketball', 'soccer', 'football', 'baseball']) {
    await a.click(`.sc [data-sport=${sp}]`); await a.waitForTimeout(500);
    const painted = await a.evaluate(() => { const c = document.querySelector('.sc canvas[data-viz]'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++; return n / (d.length / 4); });
    check(`${sp} field is painted`, painted > 0.9, painted.toFixed(2));
    { const du = await a.evaluate(() => document.querySelector('.sc canvas[data-viz]').toDataURL('image/png')); (await import('node:fs')).writeFileSync(join(outDir, `viz-${sp}.png`), Buffer.from(du.split(',')[1], 'base64')); }
  }
  await a.click('.sc [data-sport=basketball]');
  const st = async (p) => { await p.click('[data-sport=football]'); await p.click('[data-view=table]'); await p.waitForTimeout(200); return p.textContent('.sc-body'); };
  const tr = async (p) => { await p.click('[data-view=news]'); await p.waitForTimeout(200); return p.textContent('.sc-body'); };

  await b.evaluate(() => { const w = window.__f1.watch.wallet; w.buyTicket(); });
  await phone(b, 'sports');
  const ta = await st(a), tb = await st(b);
  check('both players see the same standings', ta === tb && ta.includes('standings'), ta.slice(0, 60));
  await a.click('[data-sport=basketball]'); await b.click('[data-sport=basketball]');
  await a.click('[data-view=news]'); await b.click('[data-view=news]'); await a.waitForTimeout(200);
  check('both see the same trades and champions', (await a.textContent('.sc-body')) === (await b.textContent('.sc-body')));

  // parlay
  await a.click('[data-sport=soccer]'); await a.click('[data-view=games]'); await a.waitForTimeout(300);
  const picks = await a.$$('[data-pick$=":home"]');
  check('upcoming games offer odds buttons', picks.length === 4, String(picks.length));
  await a.locator('[data-pick="0:home"]').click(); await a.locator('[data-pick="1:home"]').click(); await a.waitForTimeout(200);
  await a.click('[data-sport=basketball]'); await a.click('[data-view=games]');
  await a.locator('[data-pick="2:over"]').click(); await a.waitForTimeout(200);
  const place = await a.textContent('#sc-place');
  check('three picks across two sports make a 3-leg parlay', /3-leg parlay/.test(place), place);
  const before = (await W(a)).money;
  await a.fill('#sc-stake', '50'); await a.click('#sc-place'); await a.waitForTimeout(400);
  check('placing it takes the stake', (await W(a)).money === before - 50);
  check('it is listed under My bets as pending', /3-leg parlay[\s\S]*pending/.test(await a.textContent('.sc-body')));
  await a.screenshot({ path: join(outDir, 'sports-phone.png') });
  // jump the shared clock forward past the games: the slip settles itself
  await a.evaluate(() => { window.__f1.world.clockOffset += 20 * 60_000; });
  await a.waitForTimeout(2500);
  const slip = await a.evaluate(() => window.__f1.watch.wallet.data.slips[0]);
  check('the bet settles when the games are over', slip.result === 'won' || slip.result === 'lost', slip.result);

  // TV channel
  await a.evaluate(() => window.__f1.watch.ui.phone.close());
  const hasCh = await a.evaluate(() => window.__f1.watch.tvChannelList().includes('sports'));
  check('Sports Center is a channel on your TVs with the ticket', hasCh);
  const hasB = await b.evaluate(() => window.__f1.watch.tvChannelList().includes('sports'));
  check('...for the other player too (their own ticket)', hasB);
  const c = await mk('C');
  check('without the ticket, no sports channel', !(await c.evaluate(() => window.__f1.watch.tvChannelList().includes('sports'))));
  await a.evaluate(() => { const w = window.__f1.watch; w.state = 'home'; w.tvOn = true; w.tvChannelId = 'sports'; w.syncSportsTv(); });
  await a.waitForTimeout(500);
  check('the TV shows the live arena camera view', await a.evaluate(() => window.__f1.watch.venue.active && window.__f1.watch.venue.tv));
  check('...with the scoreboard and TV controls', /LIVE|REPLAY/.test(await a.textContent('#w-venue')) && /stand up/.test(await a.textContent('#w-venue')));
  await a.keyboard.press('KeyS'); await a.waitForTimeout(400);
  check('S switches sport on the TV', /Soccer|Baseball|Football|Basketball/.test(await a.textContent('#w-venue')));
  await a.keyboard.press('KeyB'); await a.waitForTimeout(500);
  check('B opens betting and standings over the TV', !!(await a.$('#w-sports .sc')));
  await a.keyboard.press('KeyB'); await a.waitForTimeout(300);
  check('B closes it again', !(await a.$('#w-sports')));
  await a.screenshot({ path: join(outDir, 'sports-tv.png') });
  await a.keyboard.press('Escape'); await a.waitForTimeout(300);
  check('Escape turns the TV off', !(await a.$('#w-sports')) && !(await a.evaluate(() => window.__f1.watch.venue.active)));

  // ads in Earth B&B
  await phone(a, 'bnb');
  check('Earth B&B shows an ad', !!(await a.$('.p-bnb .p-ad')));
} catch (e) { check('script ran', false, e.stack); }
await browser.close(); server.kill();
for (const p of problems.slice(0, 8)) console.log('  ' + p);
const bad = results.filter((x) => !x).length;
console.log(`\n${results.length - bad}/${results.length} passed`);
process.exit(bad ? 1 : 0);
