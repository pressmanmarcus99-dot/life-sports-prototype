import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GAME_MS, simulate, type SportId } from '../src/sports/league';
import { FIELD, HOOP, choreograph } from '../src/sports/scene';

const SPORTS: SportId[] = ['basketball', 'soccer', 'football', 'baseball'];

test('choreography is deterministic and finite', () => {
  for (const s of SPORTS) {
    const g = simulate(s, 0, 3, 1);
    for (let t = 0; t <= GAME_MS; t += 7919) {
      const a = choreograph(g, t);
      const b = choreograph(g, t);
      assert.deepEqual(a, b);
      for (const x of a.actors) assert.ok(Number.isFinite(x.x) && Number.isFinite(x.y), `${s} actor finite at ${t}`);
      assert.ok(Number.isFinite(a.ball.x + a.ball.y + a.ball.z), `${s} ball finite at ${t}`);
    }
  }
});

test('at each scoring moment the ball is at the goal for team sports', () => {
  let checked = 0;
  for (const s of ['basketball', 'soccer', 'football'] as const) {
    const F = FIELD[s];
    for (let idx = 0; idx < 4; idx++) {
      const g = simulate(s, 0, 2, idx);
      let prevAt = -1e9;
      for (const e of g.events) {
        const t = e.at * GAME_MS;
        if (t - prevAt < 1500) { prevAt = t; continue; } // too close to the last play to stage a build-up
        prevAt = t;
        const sc = choreograph(g, t - 1);
        const d = e.side === 'home' ? 1 : -1;
        // The ball is in the scoring half, near the end where the points are scored.
        assert.ok(sc.ball.x * d > F.hx * 0.6, `${s}: ball in the attacking end at a score (x=${sc.ball.x.toFixed(1)})`);
        if (s === 'basketball') {
          assert.ok(Math.abs(sc.ball.x - d * (F.hx - HOOP.inset)) < 0.6 && Math.abs(sc.ball.z - HOOP.z) < 0.6, 'basketball: at the rim');
        }
        checked++;
      }
    }
  }
  assert.ok(checked > 20, `checked ${checked}`);
});

test('the flash shows the real scoring text just after a score', () => {
  const g = simulate('basketball', 0, 2, 0);
  const e = g.events[5];
  const sc = choreograph(g, e.at * GAME_MS + 500);
  assert.equal(sc.flash, e.text);
});

test('the ball moves continuously (no teleports) apart from a few hand-offs', () => {
  for (const s of SPORTS) {
    const g = simulate(s, 0, 4, 2);
    let prev = choreograph(g, 0).ball;
    let jumps = 0;
    let frames = 0;
    for (let t = 33; t <= GAME_MS; t += 33) {
      const b = choreograph(g, t).ball;
      const d = Math.hypot(b.x - prev.x, b.y - prev.y, b.z - prev.z);
      if (d > (s === 'soccer' || s === 'football' ? 6 : s === 'baseball' ? 14 : 3)) jumps++;
      prev = b;
      frames++;
    }
    assert.ok(jumps / frames < 0.01, `${s}: ${jumps}/${frames} frames jumped`);
  }
});
