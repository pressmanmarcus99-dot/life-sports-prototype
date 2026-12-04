// Group chats across two real browsers.  npm run e2e:chat
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(process.env.E2E_OUT ?? join(root, 'e2e-out'));
await mkdir(outDir, { recursive: true });
const port = process.env.E2E_PORT ?? '8105';
const server = spawn(process.execPath, [join(root, 'scripts/dev.mjs')], { env: { ...process.env, PORT: port, WORLD_DATA: join(outDir, `chat-${Date.now()}.json`) }, stdio: 'ignore' });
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
const app = async (p, tab) => { await p.evaluate(() => window.__f1.watch.ui.phone.open('bnb')); await p.waitForTimeout(500); if (tab) { await p.click(`[data-chat-tab=${tab}]`); await p.waitForTimeout(200); } };
try {
  const a = await mk('a'); const b = await mk('b');
  const pa = await a.evaluate(() => window.__f1.world.phone); const pb = await b.evaluate(() => window.__f1.world.phone);
  const hash = (x) => { let h = 2166136261; for (let i = 0; i < x.length; i++) h = Math.imul(h ^ x.charCodeAt(i), 16777619); return h >>> 0; };
  let botNum = ''; for (let i = 200; !botNum; i++) { const n = '555-' + String(i).padStart(4, '0'); if (hash('bot:' + n) % 100 < 10) botNum = n; }
  await a.evaluate(() => window.__f1.watch.ui.phone.open('messages'));
  await a.waitForTimeout(400);
  await a.evaluate(([n, bn]) => window.__f1.watch.ui.phone.onGroupCreate('Test crew', [n, bn]), [pb, botNum]);
  await a.waitForTimeout(1200);
  check('creator has the group', await a.evaluate(() => window.__f1.world.groupsList.length === 1));
  check('invitee has the group', await b.evaluate(() => window.__f1.world.groupsList.length === 1));
  const gid = await a.evaluate(() => window.__f1.world.groupsList[0].gid);
  await a.evaluate((g) => window.__f1.world.groupText(g, 'hello crew'), gid);
  await b.waitForTimeout(800);
  await b.evaluate(() => window.__f1.watch.ui.phone.open('messages'));
  await b.waitForTimeout(400);
  check('group row shown on invitee phone', (await b.$$('#w-phone .p-conv')).length >= 1 || (await b.textContent('#w-phone')).includes('Test crew'));
  await b.evaluate((g) => window.__f1.watch.ui.phone.openThread(g), gid);
  await b.waitForTimeout(300);
  check('message arrives in group thread', (await b.textContent('#w-phone')).includes('hello crew'));
  await b.evaluate((g) => window.__f1.world.groupLeave(g), gid);
  await b.waitForTimeout(800);
  check('leaving removes the group', await b.evaluate(() => window.__f1.world.groupsList.length === 0));
  check('no page errors', problems.length === 0, problems.join(' | '));
} catch (e) { check('script ran', false, String(e)); }
await browser.close(); server.kill();
process.exit(results.every(Boolean) ? 0 : 1);
