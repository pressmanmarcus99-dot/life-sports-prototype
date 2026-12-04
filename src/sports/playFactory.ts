import { Baseball } from './playBaseball';
import { Basketball } from './playBasketball';
import { Football } from './playFootball';
import { Soccer } from './playSoccer';
import type { PlayOpts, Playable } from './play';
import type { SportId } from './league';

export function createMatch(sport: SportId, o: PlayOpts): Playable {
  switch (sport) {
    case 'basketball':
      return new Basketball(o);
    case 'soccer':
      return new Soccer(o);
    case 'football':
      return new Football(o);
    default:
      return new Baseball(o);
  }
}

/** Money for a result. */
export function prizeFor(sport: SportId, home: number, away: number): number {
  const base = { basketball: 300, soccer: 350, football: 400, baseball: 300 }[sport];
  if (home > away) return base;
  if (home === away) return Math.round(base / 5);
  return Math.round(base / 10);
}
