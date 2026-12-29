import { geoCircle } from "d3-geo";
import { distanceKm } from "../rules/geo.ts";
import type { LatLon } from "../rules/types.ts";
import type { Polygon } from "geojson";

const KM_PER_DEGREE = 111.195;
const HALF_GLOBE_KM = 180 * KM_PER_DEGREE;

/** Everything within `km` of a place, as a shape on the globe. Null when that is the whole globe. */
export function ringShape(centre: LatLon, km: number): Polygon | null {
  if (km >= HALF_GLOBE_KM) return null;
  return geoCircle().center([centre.lon, centre.lat]).radius(km / KM_PER_DEGREE).precision(1)();
}

/** Where the middle half of 140 real pings landed: 37 to 56 km per millisecond. Never tighter than 300 km. */
export function beltKm(ms: number): [from: number, to: number] {
  const to = ms * 56;
  return to < 300 ? [0, 300] : [ms * 37, to];
}

/** How long a ping's shockwave takes on screen. Slower replies feel slower. */
export const flightMs = (ms: number): number => Math.min(1600, 600 + ms * 2.5);

export interface View extends LatLon {
  zoom: number;
}

const MAX_AUTO_ZOOM = 5;

/** A view of the globe that shows all the places, as close as they allow. */
export function viewOf(places: LatLon[]): View {
  const rad = Math.PI / 180;
  let [x, y, z] = [0, 0, 0];
  for (const p of places) {
    x += Math.cos(p.lat * rad) * Math.cos(p.lon * rad);
    y += Math.cos(p.lat * rad) * Math.sin(p.lon * rad);
    z += Math.sin(p.lat * rad);
  }
  const centre = { lat: Math.atan2(z, Math.hypot(x, y)) / rad, lon: Math.atan2(y, x) / rad };
  const reach = Math.max(...places.map((p) => distanceKm(centre, p))) / KM_PER_DEGREE;
  const zoom = reach > 65 ? 1 : 0.78 / Math.sin((reach + 5) * rad);
  return { ...centre, zoom: Math.min(MAX_AUTO_ZOOM, Math.max(1, zoom)) };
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

export interface LabelBox extends Dot {
  w: number;
  h: number;
  rank: number;
}

/** Which names to draw so that none overlap. Higher rank goes first. */
export function placeLabels(boxes: LabelBox[]): string[] {
  const placed: LabelBox[] = [];
  for (const b of [...boxes].sort((a, c) => c.rank - a.rank)) {
    const free = placed.every((p) => Math.abs(p.x - b.x) > (p.w + b.w) / 2 || Math.abs(p.y - b.y) > (p.h + b.h) / 2);
    if (free) placed.push(b);
  }
  return placed.map((p) => p.id);
}
