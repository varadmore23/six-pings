import { distanceKm } from "../src/rules/geo.ts";
import type { City, LatLon } from "../src/rules/types.ts";

const NEAR_KM = 150;

/** A RIPE Atlas anchor: a public server that exists to be measured. */
export interface Anchor extends LatLon {
  fqdn: string;
  city: string;
  country: string;
  company: string;
}

interface RawAnchor {
  fqdn: string;
  city: string;
  country: string;
  company: string;
  ip_v4: string | null;
  is_disabled: boolean;
  date_decommissioned: string | null;
  geometry: { coordinates: [lon: number, lat: number] } | null;
}

export async function fetchAnchors(o: { fetch?: typeof fetch } = {}): Promise<Anchor[]> {
  const doFetch = o.fetch ?? fetch;
  const anchors: Anchor[] = [];
  let url: string | null = "https://atlas.ripe.net/api/v2/anchors/?page_size=100";
  while (url) {
    const res: Response = await doFetch(url, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`RIPE Atlas anchors: status ${res.status}`);
    const page = (await res.json()) as { next: string | null; results: RawAnchor[] };
    for (const a of page.results) {
      if (a.is_disabled || a.date_decommissioned || !a.ip_v4 || !a.geometry) continue;
      const [lon, lat] = a.geometry.coordinates;
      anchors.push({ fqdn: a.fqdn, city: a.city, country: a.country, company: a.company, lat, lon });
    }
    url = page.next;
  }
  return anchors;
}

/** Anchors by nearest map city, closest first. Anchors over 150 km from any city are left out. */
export function anchorsFor(cities: City[], anchors: Anchor[]): Map<string, Anchor[]> {
  const byCity = new Map<string, { anchor: Anchor; km: number }[]>();
  for (const anchor of anchors) {
    let nearest: City | undefined;
    let km = Infinity;
    for (const c of cities) {
      const d = distanceKm(c, anchor);
      if (d < km) [nearest, km] = [c, d];
    }
    if (!nearest || km > NEAR_KM) continue;
    byCity.set(nearest.id, [...(byCity.get(nearest.id) ?? []), { anchor, km }]);
  }
  return new Map(
    cities.flatMap((c) => {
      const list = byCity.get(c.id);
      return list ? [[c.id, list.sort((a, b) => a.km - b.km).map((x) => x.anchor)] as const] : [];
    }),
  );
}
