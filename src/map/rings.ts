import { geoCircle } from "d3-geo";
import type { Polygon } from "geojson";
import type { City } from "../rules/types.ts";

const KM_PER_DEGREE = 111.195;
const HALF_GLOBE_KM = 180 * KM_PER_DEGREE;

/** Everything within `km` of a city, as a shape on the globe. Null when that is the whole globe. */
export function ringShape(city: City, km: number): Polygon | null {
  if (km >= HALF_GLOBE_KM) return null;
  return geoCircle().center([city.lon, city.lat]).radius(km / KM_PER_DEGREE).precision(1)();
}

export interface Dot {
  id: string;
  x: number;
  y: number;
}

export function nearestCity([x, y]: [number, number], dots: Dot[], maxPx: number): string | null {
  let best: string | null = null;
  let bestPx = maxPx;
  for (const d of dots) {
    const px = Math.hypot(d.x - x, d.y - y);
    if (px <= bestPx) [best, bestPx] = [d.id, px];
  }
  return best;
}
