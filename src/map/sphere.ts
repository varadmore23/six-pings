import { distanceKm } from "../rules/geo.ts";
import type { LatLon } from "../rules/types.ts";

/** Which place the globe turns to the player, and how close it is. */
export interface View extends LatLon {
  /** 1 shows the whole globe. */
  zoom: number;
}
/** Where the globe is on the page, in pixels. */
export interface Eye {
  /** Middle. */
  x: number;
  y: number;
  /** Radius. */
  r: number;
}
export interface Screen {
  w: number;
  h: number;
}

export const MAX_ZOOM = 7;
const CLOSEST = 3.6;
const TILT = 78;
const UPRIGHT = 35;
const RAD = Math.PI / 180;
/** Room around the globe for its brass ring. */
const RING = 17;

/** The globe's radius when all of it shows. */
export const radiusOf = (s: Screen): number => Math.max(50, Math.min(s.w, s.h) / 2 - RING);

/** Where a place is on the page. The third number is above 0 on the side facing the player, and 1 in the middle. */
export function place(p: LatLon, v: LatLon, eye: Eye): [number, number, number] {
  const [lat, lat0, turn] = [p.lat * RAD, v.lat * RAD, (p.lon - v.lon) * RAD];
  const x = Math.cos(lat) * Math.sin(turn);
  const y = Math.cos(lat0) * Math.sin(lat) - Math.sin(lat0) * Math.cos(lat) * Math.cos(turn);
  const depth = Math.sin(lat0) * Math.sin(lat) + Math.cos(lat0) * Math.cos(lat) * Math.cos(turn);
  return [eye.x + x * eye.r, eye.y - y * eye.r, depth];
}

/** The place under a point on the page, if the globe is there. */
export function unplace([px, py]: [number, number], v: LatLon, eye: Eye): LatLon | null {
  const [x, y] = [(px - eye.x) / eye.r, (eye.y - py) / eye.r];
  const far = x * x + y * y;
  if (far > 1) return null;
  const z = Math.sqrt(1 - far);
  const lat0 = v.lat * RAD;
  const lat = Math.asin(Math.max(-1, Math.min(1, z * Math.sin(lat0) + y * Math.cos(lat0))));
  const turn = Math.atan2(x, z * Math.cos(lat0) - y * Math.sin(lat0));
  return { lat: lat / RAD, lon: around(v.lon + turn / RAD) };
}

/** Brings a longitude back to between -180 and 180. */
const around = (lon: number): number => lon - 360 * Math.round(lon / 360);

export const tidy = (v: View): View => ({
  lat: Math.max(-TILT, Math.min(TILT, v.lat)),
  lon: around(v.lon),
  zoom: Math.max(1, Math.min(MAX_ZOOM, v.zoom)),
});

/** Part of the way from one view to another, the short way round. */
export const between = (a: View, b: View, part: number): View => ({
  lat: a.lat + (b.lat - a.lat) * part,
  lon: a.lon + around(b.lon - a.lon) * part,
  zoom: a.zoom * (b.zoom / a.zoom) ** part,
});

/** A view that shows all the places, as close as they allow. */
export function viewOf(places: LatLon[], s: Screen): View {
  let [x, y, z] = [0, 0, 0];
  for (const p of places) {
    x += Math.cos(p.lat * RAD) * Math.cos(p.lon * RAD);
    y += Math.cos(p.lat * RAD) * Math.sin(p.lon * RAD);
    z += Math.sin(p.lat * RAD);
  }
  const v = tidy({ lat: Math.atan2(z, Math.hypot(x, y)) / RAD, lon: Math.atan2(y, x) / RAD, zoom: 1 });
  // Seen whole, the globe stays upright. Looking down on a pole is hard to read.
  const whole = { ...v, lat: Math.max(-UPRIGHT, Math.min(UPRIGHT, v.lat)) };
  if (places.some((p) => distanceKm(p, v) > 7500)) return whole;
  let zoom = CLOSEST;
  const r = radiusOf(s);
  for (const p of places) {
    const [px, py] = place(p, v, { x: 0, y: 0, r });
    zoom = Math.min(zoom, (s.w * 0.4) / Math.abs(px), (s.h * 0.36) / Math.abs(py));
  }
  return zoom < 1.25 ? whole : tidy({ ...v, zoom });
}
