import { MAX_PINGS } from "./game.ts";
import { distanceKm } from "./geo.ts";
import { fit } from "./glow.ts";
import type { City, Difficulty, Pings } from "./types.ts";

/**
 * Share of games won by a careful player who always pings the city where the lamps glow brightest,
 * starting once from every city.
 */
export function successRate(cities: City[], pings: Pings, answer: string): number {
  const heard = cities.filter((c) => pings[c.id] != null);
  const home = heard.findIndex((c) => c.id === answer);
  if (home < 0) return 0;
  const fits = heard.map((from) => heard.map((c) => fit(distanceKm(c, from), pings[from.id]!)));
  const wins = heard.filter((_, start) => {
    const used = new Set([start]);
    let glow = fits[start]!;
    let at = start;
    while (at !== home && used.size < MAX_PINGS) {
      let best = -1;
      for (let i = 0; i < glow.length; i++) if (glow[i]! > 0 && !used.has(i) && (best < 0 || glow[i]! > glow[best]!)) best = i;
      if (best < 0) return false;
      at = best;
      used.add(at);
      const next = fits[at]!;
      glow = glow.map((g, i) => g * next[i]!);
    }
    return at === home;
  });
  return wins.length / heard.length;
}

export const MIN_SUCCESS = 0.4;

export function difficultyOf(rate: number): Difficulty {
  if (rate >= 0.95) return 1;
  if (rate >= 0.85) return 2;
  if (rate >= 0.7) return 3;
  if (rate >= 0.55) return 4;
  return 5;
}
