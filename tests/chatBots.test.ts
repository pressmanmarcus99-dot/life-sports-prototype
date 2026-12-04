import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Social } from '../src/server/social';
import { BOT_ODDS, botNumbers, isBotNumber, personaFor, reply } from '../src/server/bots';

type Out = Array<{ id: number; m: Record<string, any> }>;
function mk() {
  const out: Out = [];
  let t = 1_000_000;
  const s = new Social((id, m) => out.push({ id, m: m as Record<string, any> }), undefined, () => t, mulberry());
  return { s, out, adv: (ms: number) => { t += ms; s.tick(ms / 1000); } };
}
function mulberry() {
  let a = 12345;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let x = a; x = Math.imul(x ^ (x >>> 15), x | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
}
const join = (s: Social, id: number, name: string, cid: string) => { s.connect(id, name); return s.hello(id, name, cid); };

test('about one number in ten is a chat bot, and a bot is always the same bot', () => {
  let n = 0;
  for (let i = 0; i < 5000; i++) if (isBotNumber(`555-${String(1000 + i)}`)) n++;
  assert.ok(n > 5000 * (BOT_ODDS / 100) * 0.7 && n < 5000 * (BOT_ODDS / 100) * 1.3, `${n}`);
  const p = botNumbers(1, mulberry())[0];
  assert.equal(personaFor(p).name, personaFor(p).name);
});

test('texting a bot number gets a typed-out reply that remembers your name and admits it is a bot', () => {
  const { s, out, adv } = mk();
  join(s, 1, 'Me', 'cid-me-0001');
  const bot = botNumbers(1, mulberry())[0];
  s.text(1, { to: bot, body: "hi, my name is Sam" });
  adv(1000); adv(3000); adv(3000);
  const replies = out.filter((o) => o.m.type === 'sms' && o.m.msg.from === bot);
  assert.equal(replies.length, 1);
  assert.ok(out.some((o) => o.m.type === 'typing' && o.m.phone === bot));
  assert.match(replies[0].m.msg.body, /sam/i);
  assert.match(reply(personaFor(bot), 'x|y', 'are you a bot?', Date.now()), /bot/i);
  const unknown = '555-0001';
  if (!isBotNumber(unknown)) { s.text(1, { to: unknown, body: 'hello?' }); assert.ok(out.some((o) => o.m.type === 'smsErr')); }
});

test('group chats: create with a friend and a bot, messages reach everyone, bots join in, you can leave', () => {
  const { s, out, adv } = mk();
  const a = join(s, 1, 'Ann', 'cid-ann-0001');
  const b = join(s, 2, 'Ben', 'cid-ben-0001');
  const bots = botNumbers(2, mulberry());
  s.groupCreate(1, 'Crew', [b.phone, ...bots]);
  const g = [...s.groups.values()][0];
  assert.equal(g.members.length, 4);
  assert.ok(out.some((o) => o.id === 2 && o.m.type === 'gupdate'), 'the friend is told');
  s.groupText(1, g.gid, 'hello all');
  assert.ok(out.some((o) => o.id === 2 && o.m.type === 'gmsg' && o.m.msg.body === 'hello all'));
  for (let i = 0; i < 12; i++) adv(1500);
  assert.ok(g.msgs.some((m) => bots.includes(m.from)), 'a bot answered');
  const before = g.msgs.length;
  for (let i = 0; i < 80; i++) adv(1500);
  assert.ok(g.msgs.length > before, 'bots keep chatting live while someone is online');
  s.groupLeave(1, g.gid);
  assert.ok(out.some((o) => o.id === 1 && o.m.type === 'gleft'));
  assert.ok(!g.members.includes(a.phone));
  s.groupCreate(1, 'x', ['123']);
  assert.ok(out.some((o) => o.m.type === 'gErr'));
});

test('accidental bot groups find a player after a few minutes, at most one at a time', () => {
  const { s, out, adv } = mk();
  join(s, 1, 'Ann', 'cid-ann-0001');
  for (let i = 0; i < 12 * 60; i++) adv(1000);
  const made = out.filter((o) => o.m.type === 'gnew');
  assert.ok(made.length >= 1 && made.length <= 2, String(made.length));
  const g = s.groups.get(made[0].m.gid)!;
  assert.ok(g.accident && g.members.length >= 3);
  assert.ok(g.msgs.length >= 1, 'the bots start talking at once');
});
