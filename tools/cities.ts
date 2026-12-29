import { distanceKm } from "../src/rules/geo.ts";
import type { City, LatLon } from "../src/rules/types.ts";
import type { Probe } from "./globalping.ts";

const cityId = (name: string, country: string): string =>
  `${name} ${country}`
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** Points sharing a city name are one city only when this close; Portland, Maine is not Portland, Oregon. */
const ONE_CITY_KM = 75;

/** The position most of a city's measuring points report. */
function commonest(points: LatLon[]): LatLon {
  const count = (p: LatLon) => points.filter((q) => q.lat === p.lat && q.lon === p.lon).length;
  const { lat, lon } = points.reduce((best, p) => (count(p) > count(best) ? p : best));
  return { lat, lon };
}

/** The busiest cities that keep at least `gapKm` between them. Each needs two measuring points, so one can fail.
 * Cities in `keep` stay where they are, and the map grows around them. */
export function pickCities(probes: Probe[], count: number, gapKm: number, keep: City[] = []): City[] {
  const places: { name: string; country: string; probes: Probe[] }[] = [];
  for (const p of probes) {
    const place = places.find((x) => x.name === p.city && x.country === p.country && distanceKm(x.probes[0]!, p) <= ONE_CITY_KM);
    if (place) place.probes.push(p);
    else places.push({ name: p.city, country: p.country, probes: [p] });
  }
  const busiest = places
    .filter((x) => x.probes.length >= 2)
    .map((x) => ({ city: { id: cityId(x.name, x.country), name: x.name, country: x.country, ...commonest(x.probes) }, probes: x.probes.length }))
    .sort((a, b) => b.probes - a.probes || a.city.id.localeCompare(b.city.id));
  const chosen = [...keep];
  for (const { city } of busiest) {
    if (chosen.length === count) break;
    if (chosen.every((c) => c.id !== city.id && distanceKm(c, city) >= gapKm)) chosen.push(city);
  }
  return chosen;
}
