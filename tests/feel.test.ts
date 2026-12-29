import { describe, expect, test } from "vitest";
import { beltKm, flightMs, placeLabels, viewOf } from "../src/map/rings.ts";
import { rankFor, warmth } from "../src/rules/warmth.ts";
import { band } from "../src/rules/share.ts";
import { recipe } from "../src/sound.ts";

describe("hot and cold", () => {
  test("words match the share colours", () => {
    expect([200, 80, 30, 6].map((ms) => warmth(ms, false).word)).toEqual(["Freezing", "Lukewarm", "Hot", "Burning"]);
    expect(warmth(3, true).word).toBe("Found it!");
    for (const ms of [200, 119.5, 80, 49.6, 30, 6]) expect(warmth(ms, false).square).toBe(band(ms, false));
  });
  test("every number of pings has its own rank", () => {
    expect(new Set([1, 2, 3, 4, 5, 6].map(rankFor)).size).toBe(6);
  });
});

describe("the pink belt", () => {
  test("covers where the middle half of real pings land, 37 to 56 km per ms", () => {
    expect(beltKm(100)).toEqual([3700, 5600]);
  });
  test("is a full disc of at least 300 km for very fast pings", () => expect(beltKm(2)).toEqual([0, 300]));
});

test("slower pings take longer to land, within limits", () => {
  expect(flightMs(20)).toBeLessThan(flightMs(200));
  expect(flightMs(5000)).toBeLessThanOrEqual(1600);
});

describe("where the globe turns", () => {
  const at = (lat: number, lon: number) => ({ lat, lon });
  test("centres on what is left, across the date line", () => {
    const v = viewOf([at(0, 170), at(0, -170)]);
    expect(Math.abs(v.lon)).toBeCloseTo(180, 0);
    expect(v.lat).toBeCloseTo(0, 0);
  });
  test("a small area is shown closer than a large one", () => {
    expect(viewOf([at(50, 0), at(52, 5)]).zoom).toBeGreaterThan(viewOf([at(50, 0), at(10, 60)]).zoom);
    expect(viewOf([at(0, 0)]).zoom).toBeLessThanOrEqual(5);
    expect(viewOf([at(0, 0), at(0, 180), at(80, 90), at(-80, 90)]).zoom).toBe(1);
  });
});

test("names never overlap, and the important one wins", () => {
  const box = (id: string, x: number, rank: number) => ({ id, x, y: 0, w: 60, h: 16, rank });
  expect(placeLabels([box("neighbour", 10, 1), box("answer", 0, 3), box("far", 200, 0)])).toEqual(["answer", "far"]);
});

describe("sounds", () => {
  const pitch = (word: Parameters<typeof recipe>[0]) => Math.max(...recipe(word).map((n) => n.freq));
  test("hotter sounds higher", () => {
    const p = (["freezing", "lukewarm", "hot", "burning"] as const).map(pitch);
    expect(p).toEqual([...p].sort((a, b) => a - b));
    expect(new Set(p).size).toBe(4);
  });
  test("winning in fewer pings gets a longer fanfare", () => {
    expect(recipe("win", { pings: 1 }).length).toBeGreaterThan(recipe("win", { pings: 6 }).length);
  });
  test("losing falls, winning rises", () => {
    const f = (r: ReturnType<typeof recipe>) => r.map((n) => n.freq);
    expect(f(recipe("lose")).at(-1)!).toBeLessThan(f(recipe("lose"))[0]!);
    expect(Math.max(...f(recipe("win", { pings: 4 })))).toBeGreaterThan(f(recipe("win", { pings: 4 }))[0]!);
  });
});
