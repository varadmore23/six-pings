import type { City, LatLon, UsedPing } from "./types.ts";

const EARTH_KM = 6371;
/** Light in fibre covers about 200 km per millisecond, there and back is half that. */
const LIMIT_KM_PER_MS = 100;
/** Half the Earth's circumference: a limit beyond this rules nothing out. */
export const EVERYWHERE_KM = 20_015;
const LIKELY_FLOOR_KM = 300;
/** Below this, anywhere within the likely distance is as good as anywhere else. */
export const QUICK_MS = 6.25;

export function distanceKm(a: LatLon, b: LatLon): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** The server cannot be further away than this. */
export const hardKm = (ms: number): number => ms * LIMIT_KM_PER_MS;

/** The server is probably about this far away. A guide, never a proof. */
export function likelyKm(ms: number): number {
  if (ms < QUICK_MS) return LIKELY_FLOOR_KM;
  // The middle of 1,164 real pings, 29 December 2026: quick ones lose time at the ends, slow ones to detours.
  const l = Math.log(ms / 50);
  return Math.min(EVERYWHERE_KM, Math.max(LIKELY_FLOOR_KM, 50 * Math.exp(4.05 + 1.1 * l - 0.12 * l * l)));
}

/** The hard limit as shown to players, rounded up so it is never understated. */
export const shownLimitKm = (ms: number): number => Math.ceil(hardKm(ms) / 100) * 100;

export function isRuledOut(city: City, used: UsedPing[]): boolean {
  return used.some((u) => distanceKm(city, u.city) > hardKm(u.ms));
}
