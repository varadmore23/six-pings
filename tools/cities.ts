import { distanceKm } from "../src/rules/geo.ts";
import type { City } from "../src/rules/types.ts";
import type { Probe } from "./globalping.ts";

const cityId = (name: string, country: string): string =>
  `${name} ${country}`
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** The busiest cities that keep at least `gapKm` between them. Each needs two measuring points, so one can fail. */
export function pickCities(probes: Probe[], count: number, gapKm: number): City[] {
  const places = new Map<string, { city: City; probes: number }>();
  for (const p of probes) {
    const key = [p.city, p.country, p.lat, p.lon].join("|");
    const seen = places.get(key);
    if (seen) seen.probes++;
    else places.set(key, { city: { id: cityId(p.city, p.country), name: p.city, country: p.country, lat: p.lat, lon: p.lon }, probes: 1 });
  }
  const busiest = [...places.values()]
    .filter((x) => x.probes >= 2)
    .sort((a, b) => b.probes - a.probes || a.city.id.localeCompare(b.city.id));
  const chosen: City[] = [];
  for (const { city } of busiest) {
    if (chosen.length === count) break;
    if (chosen.every((c) => c.id !== city.id && distanceKm(c, city) >= gapKm)) chosen.push(city);
  }
  return chosen;
}
