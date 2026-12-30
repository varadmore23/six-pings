import { describe, expect, test } from "vitest";
import { chance, glow } from "../src/rules/glow.ts";
import { MAX_ZOOM, between, place, radiusOf, tidy, unplace, viewOf } from "../src/map/sphere.ts";
import { flightMs, nearestCity, placeLabels } from "../src/map/pick.ts";
import { needle } from "../src/gauge.ts";
import { hardKm, isRuledOut, likelyKm } from "../src/rules/geo.ts";
import { rankFor, warmth } from "../src/rules/warmth.ts";
import { band } from "../src/rules/share.ts";
import cities from "../src/data/cities.json" with { type: "json" };

const city = (id: string) => cities.find((c) => c.id === id)!;
const at = (lat: number, lon: number) => ({ lat, lon });

describe("the light on the land", () => {
  test("goes out exactly where the server cannot be", () => {
    const used = [{ city: city("lima-pe"), ms: 38 }, { city: city("fortaleza-br"), ms: 102 }];
    for (const c of cities) expect(chance(c, used) === 0).toBe(isRuledOut(c, used));
  });
  test("is brightest where most real pings of that speed came from", () => {
    const used = [{ city: { ...city("lima-pe"), ...at(0, 0) }, ms: 100 }];
    const here = (km: number) => chance(at(0, km / 111.195), used);
    expect(here(likelyKm(100))).toBeGreaterThan(here(3000));
    expect(here(likelyKm(100))).toBeGreaterThan(here(8500));
    expect(here(9900)).toBeGreaterThan(0);
  });
  test("works across the date line", () => {
    const used = [{ city: { ...city("lima-pe"), ...at(-18, 178) }, ms: 10 }];
    expect(chance(at(-18, -177), used)).toBeGreaterThan(0);
    expect(chance(at(-18, 160), used)).toBe(0);
  });
  test("stays on next to a very fast city, however short the ping", () => {
    const used = [{ city: city("santiago-cl"), ms: 0.4 }];
    expect(glow([city("santiago-cl"), city("lima-pe")], used)).toEqual([1, 0]);
  });
  test("has one scale: the best city is full on, and all are even before the first ping", () => {
    expect(new Set(glow(cities, [])).size).toBe(1);
    const g = glow(cities, [{ city: city("lima-pe"), ms: 38 }]);
    expect(Math.max(...g)).toBe(1);
    expect(Math.min(...g)).toBe(0);
  });
});

describe("the globe", () => {
  const screen = { w: 390, h: 380 };
  const eye = (zoom: number) => ({ x: 195, y: 190, r: radiusOf(screen) * zoom });
  const view = { lat: 20, lon: 170, zoom: 1 };

  test("puts the place it faces in the middle, and the opposite one behind", () => {
    expect(place(at(20, 170), view, eye(1)).map(Math.round)).toEqual([195, 190, 1]);
    expect(place(at(-20, -10), view, eye(1))[2]).toBeCloseTo(-1);
  });
  test("has north up and east to the right, also across the date line", () => {
    const [x, y] = place(at(40, -170), view, eye(1));
    expect(x).toBeGreaterThan(195);
    expect(y).toBeLessThan(190);
  });
  test("finds a place again from its spot, and nothing beside the globe", () => {
    for (const c of cities) {
      const [x, y, depth] = place(c, view, eye(1));
      if (depth < 0.1) continue;
      const back = unplace([x, y], view, eye(1))!;
      expect(back.lat).toBeCloseTo(c.lat, 3);
      expect(back.lon).toBeCloseTo(c.lon, 3);
    }
    expect(unplace([1, 1], view, eye(1))).toBeNull();
  });
  test("comes closer when fewer cities are left, with all of them in view", () => {
    const pair = [city("lima-pe"), city("santiago-cl")];
    const near = viewOf(pair, screen);
    expect(near.zoom).toBeGreaterThan(viewOf([city("lima-pe"), city("tokyo-jp")], screen).zoom);
    expect(viewOf([city("lima-pe")], screen).zoom).toBeLessThan(MAX_ZOOM);
    for (const c of pair) {
      const [x, y, depth] = place(c, near, eye(near.zoom));
      expect(x > 0 && x < screen.w && y > 0 && y < screen.h && depth > 0).toBe(true);
    }
  });
  test("shows all of itself when the cities left are all around it", () => {
    expect(viewOf(cities, screen).zoom).toBe(1);
    expect(viewOf([at(0, 0), at(0, 180)], screen).zoom).toBe(1);
  });
  test("stays upright when it shows places all over the north", () => {
    const north = viewOf([at(60, -100), at(60, 80), at(55, 0), at(40, 140)], screen);
    expect(north.zoom).toBe(1);
    expect(north.lat).toBeLessThanOrEqual(35);
  });
  test("turns the short way round", () => {
    const half = between({ lat: 0, lon: 170, zoom: 1 }, { lat: 10, lon: -170, zoom: 4 }, 0.5);
    expect(half.lon).toBeCloseTo(180);
    expect(half.lat).toBeCloseTo(5);
    expect(half.zoom).toBeCloseTo(2);
  });
  test("never tips over a pole or shrinks", () => {
    const v = tidy({ lat: 200, lon: 540, zoom: 0.2 });
    expect(v.lat).toBeLessThan(90);
    expect(Math.abs(v.lon)).toBe(180);
    expect(v.zoom).toBe(1);
  });
});

describe("a tap", () => {
  const dots = [{ id: "a", x: 13, y: 10 }, { id: "b", x: 16, y: 10 }];
  test("chooses the nearest socket", () => {
    expect(nearestCity([10, 10], dots, 24)).toBe("a");
    expect(nearestCity([15, 10], dots, 24)).toBe("b");
  });
  test("far from every socket chooses nothing", () => expect(nearestCity([90, 90], dots, 24)).toBeNull());
});

test("names never overlap, and the important one wins", () => {
  const box = (id: string, x: number, rank: number) => ({ id, x, y: 0, w: 60, h: 16, rank });
  expect(placeLabels([box("neighbour", 10, 1), box("answer", 0, 3), box("far", 200, 0)])).toEqual(["answer", "far"]);
});

test("slower pings take longer to land, within limits", () => {
  expect(flightMs(20)).toBeLessThan(flightMs(200));
  expect(flightMs(5000)).toBeLessThanOrEqual(1600);
});

describe("the needle", () => {
  test("starts at burning and only falls", () => {
    const steps = [0, 5, 15, 40, 50, 100, 120, 250, 300, 900].map(needle);
    expect(steps[0]).toBe(1);
    expect(steps).toEqual([...steps].sort((a, b) => b - a));
    expect(steps.at(-1)).toBe(0);
  });
  test("points into the zone whose word is shown", () => {
    const zone = { burning: [0.75, 1], hot: [0.5, 0.75], lukewarm: [0.25, 0.5], freezing: [0, 0.25] } as Record<string, number[]>;
    for (let ms = 0; ms < 400; ms++) {
      const [low, high] = zone[warmth(ms, false).heat]! as [number, number];
      expect(needle(ms)).toBeGreaterThanOrEqual(low);
      expect(needle(ms)).toBeLessThanOrEqual(high);
    }
  });
});

describe("hot and cold", () => {
  test("words match the share colours", () => {
    expect([200, 80, 30, 6].map((ms) => warmth(ms, false).word)).toEqual(["Freezing", "Lukewarm", "Hot", "Burning"]);
    expect(warmth(3, true).word).toBe("Found it");
    for (const ms of [200, 119.5, 80, 49.6, 30, 6]) expect(warmth(ms, false).square).toBe(band(ms, false));
  });
  test("every number of pings has its own rank", () => expect(new Set([1, 2, 3, 4, 5, 6].map(rankFor)).size).toBe(6));
  test("a hard limit is never less than the likely distance", () => expect(hardKm(100)).toBeGreaterThan(4800));
});
