import { geoNaturalEarth1 } from "d3-geo";
import type { LatLon } from "../rules/types.ts";

// The board is flat: 1000 units wide, cut in the Bering Strait, without Antarctica.
export const WIDTH = 1000;
const NORTH = 79;
const SOUTH = -56;

export const projection = geoNaturalEarth1().rotate([-11, 0]).precision(0.3).fitWidth(WIDTH, { type: "Sphere" });
const edge = (lat: number) => projection([11, lat])![1];
export const HEIGHT = edge(SOUTH) - edge(NORTH);
{
  const [x, y] = projection.translate();
  projection.translate([x, y - edge(NORTH)]);
}

export const place = (p: LatLon): [number, number] => projection([p.lon, p.lat])!;

export function unplace(xy: [number, number]): LatLon | null {
  const p = projection.invert!(xy);
  return p && Math.abs(p[1]) <= 90 && Math.abs(p[0]) <= 180 ? { lon: p[0], lat: p[1] } : null;
}

export interface View {
  /** Middle of the view, in board units. */
  x: number;
  y: number;
  /** Pixels per board unit. */
  zoom: number;
}
export interface Screen {
  w: number;
  h: number;
}

const CLOSEST = 5;

/** The board always fills its window. */
export const widest = (s: Screen): number => Math.max(s.h / HEIGHT, s.w / WIDTH);

/** Keeps the view on the board. */
export function clampView(v: View, s: Screen): View {
  const half = [s.w / 2 / v.zoom, s.h / 2 / v.zoom] as const;
  return {
    zoom: v.zoom,
    x: Math.min(WIDTH - half[0], Math.max(half[0], v.x)),
    y: Math.min(HEIGHT - half[1], Math.max(half[1], v.y)),
  };
}

/** A view that shows all the places, as close as they allow. */
export function viewOf(places: LatLon[], s: Screen): View {
  const spots = places.map(place);
  const xs = spots.map((p) => p[0]);
  const ys = spots.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const zoom = Math.min(CLOSEST, (s.w * 0.8) / (x1 - x0 || 1), (s.h * 0.72) / (y1 - y0 || 1));
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, zoom: Math.max(widest(s), zoom) };
}
