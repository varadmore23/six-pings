import { MAX_PINGS } from "./game.ts";
import { distanceKm, isRuledOut } from "./geo.ts";
import type { City, Difficulty, Pings, UsedPing } from "./types.ts";

/** How badly a city fits one ping if the server were there. Lower is better. */
function misfit(city: City, u: UsedPing): number {
  const guess = Math.max(distanceKm(city, u.city), 50) / 62;
  return (Math.log(Math.max(u.ms - 2, 0.5)) - Math.log(guess)) ** 2;
}

function solvesFrom(start: UsedPing, all: UsedPing[], answer: string): boolean {
  const used = [start];
  while (used.length <= MAX_PINGS) {
    if (used.at(-1)!.city.id === answer) return true;
    if (used.length === MAX_PINGS) return false;
    let best: UsedPing | undefined;
    let bestScore = Infinity;
    for (const c of all) {
      if (used.includes(c) || isRuledOut(c.city, used)) continue;
      const score = used.reduce((sum, u) => sum + misfit(c.city, u), 0);
      if (score < bestScore || (score === bestScore && best && c.city.id < best.city.id)) {
        best = c;
        bestScore = score;
      }
    }
    if (!best) return false;
    used.push(best);
  }
  return false;
}

/**
 * Share of games won by a careful player who uses only what a real player sees,
 * starting once from every city.
 */
export function successRate(cities: City[], pings: Pings, answer: string): number {
  const all = cities.flatMap((city) => {
    const ms = pings[city.id];
    return ms == null ? [] : [{ city, ms }];
  });
  if (all.length === 0) return 0;
  return all.filter((start) => solvesFrom(start, all, answer)).length / all.length;
}

export const MIN_SUCCESS = 0.4;

export function difficultyOf(rate: number): Difficulty {
  if (rate >= 0.95) return 1;
  if (rate >= 0.85) return 2;
  if (rate >= 0.7) return 3;
  if (rate >= 0.55) return 4;
  return 5;
}
