import { QUICK_MS, distanceKm, hardKm, likelyKm } from "./geo.ts";
import type { LatLon, UsedPing } from "./types.ts";

/** Servers turn up closer than usual more often than further: cables take detours, but light has a limit. */
export const CLOSER = 0.6;
export const FURTHER = 0.3;
/** Even an odd distance keeps some light until it is impossible. */
export const LEFTOVER = 0.05;

/** How well a place fits one ping, from 0 (impossible) to 1. */
export function fit(km: number, ms: number): number {
  if (km > hardKm(ms)) return 0;
  if (ms < QUICK_MS) return 1;
  const off = Math.log(Math.max(km, 1) / likelyKm(ms));
  return LEFTOVER + (1 - LEFTOVER) * Math.exp(-((off / (off < 0 ? CLOSER : FURTHER)) ** 2) / 2);
}

/** How well a place fits every ping so far. Zero means the server cannot be there. */
export const chance = (p: LatLon, used: UsedPing[]): number =>
  used.reduce((all, u) => (all === 0 ? 0 : all * fit(distanceKm(p, u.city), u.ms)), 1);

/** Brightness from 0 to 1, with the best of these places full on. */
export function glow(places: LatLon[], used: UsedPing[]): number[] {
  if (used.length === 0) return places.map(() => 0.5);
  const fits = places.map((p) => chance(p, used));
  const best = Math.max(...fits);
  return best === 0 ? fits : fits.map((f) => f / best);
}
