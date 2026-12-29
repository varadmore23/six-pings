import { distanceKm, hardKm } from "../rules/geo.ts";
import type { LatLon, UsedPing } from "../rules/types.ts";

/** 140 real pings: the middle one travelled 48 km per millisecond, and half of them between 37 and 56. */
const TYPICAL = 48;
const SPREAD = 0.31;
/** Real cables wander, so even an odd distance keeps some light until it is impossible. */
const LEFTOVER = 0.12;
/** Below this many milliseconds, anywhere within reach is as likely as anywhere else. */
const QUICK_MS = 6.25;

/** How well a place fits every ping so far. Zero means the server cannot be there. */
export function chance(p: LatLon, used: UsedPing[]): number {
  let fit = 1;
  for (const u of used) {
    const km = distanceKm(p, u.city);
    if (km > hardKm(u.ms)) return 0;
    if (u.ms < QUICK_MS) continue;
    const off = Math.log(Math.max(km, 1) / (u.ms * TYPICAL)) / SPREAD;
    fit *= LEFTOVER + (1 - LEFTOVER) * Math.exp((-off * off) / 2);
  }
  return fit;
}

/** Lamp brightness from 0 to 1, with the best place on the board full on. */
export function glow(places: LatLon[], used: UsedPing[]): number[] {
  if (used.length === 0) return places.map(() => 0.5);
  const fits = places.map((p) => chance(p, used));
  const best = Math.max(...fits);
  return best === 0 ? fits : fits.map((f) => f / best);
}
