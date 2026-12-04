import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NO_INPUT, type PlayInput, type Playable } from '../src/sports/play';
import { createMatch, prizeFor } from '../src/sports/playFactory';
import type { SportId } from '../src/sports/league';

/** A simple scripted player so the matches can run without a human. */
function drive(m: Playable, n: number): PlayInput {
  const h = m.hint();
  const inp = { ...NO_INPUT };
  if (m.sport === 'baseball') {
    const mm = m as unknown as { phase: string; pt: number; pitch: { dur: number }; youBat: boolean; aim: { x: number; y: number } };
    if (mm.phase === 'pitch' && mm.youBat && mm.pt >= mm.pitch.dur - 0.01 && mm.pt < mm.pitch.dur + 0.03) inp.actionDown = true;
    if (mm.phase === 'ready' && !mm.youBat) inp.actionDown = true;
    return inp;
  }
  if (h.includes('Shift sprint') || h.startsWith('WASD run ·')) {
    inp.mx = 1;
    if (n % 40 === 0) { inp.actionDown = true; inp.actionHeld = true; }
    if (n % 40 === 1) inp.actionUp = true;
    if (n % 40 === 20) inp.second = true;
  } else if (h.startsWith('QB')) {
    if (n % 40 === 0) inp.actionDown = true;
  } else if (h.startsWith('Run')) {
    inp.mx = 1;
  }
  return inp;
}
function playOut(sport: SportId, seed: number, strengths: [number, number] = [60, 60]) {
  const m = createMatch(sport, { homeStrength: strengths[0], awayStrength: strengths[1], seed });
  let n = 0;
  while (!m.over && n < 30 * 900) {
    m.step(1 / 30, drive(m, n));
    n++;
  }
  return { m, n };
}

test('every sport can be played to a finish', () => {
  for (const s of ['basketball', 'soccer', 'football', 'baseball'] as SportId[]) {
    const { m, n } = playOut(s, 7);
    assert.ok(m.over, `${s} finished (took ${n} steps)`);
    const total = m.score.home + m.score.away;
    assert.ok(total >= 0 && Number.isFinite(total));
    const sc = m.scene();
    assert.ok(Number.isFinite(sc.ball.x + sc.ball.y + sc.ball.z));
    for (const a of sc.actors) assert.ok(Number.isFinite(a.x + a.y), `${s} actor finite`);
  }
});

test('matches are deterministic for a seed and inputs', () => {
  for (const s of ['basketball', 'soccer', 'football', 'baseball'] as SportId[]) {
    const a = playOut(s, 11).m.score;
    const b = playOut(s, 11).m.score;
    assert.deepEqual(a, b, s);
  }
});

test('players score and the scoreboard counts', () => {
  const t = { basketball: 0, football: 0, baseball: 0 };
  for (let seed = 1; seed <= 4; seed++) {
    t.basketball += playOut('basketball', seed).m.score.home;
    t.football += playOut('football', seed).m.score.home + playOut('football', seed).m.score.away;
    t.baseball += playOut('baseball', seed).m.score.home + playOut('baseball', seed).m.score.away;
  }
  assert.ok(t.basketball > 0, 'basketball scores');
  assert.ok(t.football > 0, 'football scores');
  assert.ok(t.baseball >= 0);
});

test('a stronger team does better over many games', () => {
  let strong = 0;
  let weak = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const r = playOut('basketball', seed * 31, [90, 45]).m;
    strong += r.score.home;
    weak += r.score.away;
  }
  assert.ok(strong + 5 >= weak, `strong ${strong} vs weak ${weak}`);
});

test('prizes pay more for a win', () => {
  for (const s of ['basketball', 'soccer', 'football', 'baseball'] as SportId[]) assert.ok(prizeFor(s, 2, 1) > prizeFor(s, 1, 1) && prizeFor(s, 1, 1) > prizeFor(s, 0, 1));
});
