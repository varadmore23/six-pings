import { describe, expect, test } from "vitest";
import { createGenerator } from "../server/generate.ts";
import { rejectReasons } from "../src/rules/checks.ts";
import { distanceKm } from "../src/rules/geo.ts";
import { difficultyOf, successRate } from "../src/rules/solver.ts";
import { fixture } from "./helpers.ts";

const real = (["santiago", "johannesburg", "falkenstein"] as const).map(fixture);
const { cities } = real[0]!;
const measured = real.map((f) => ({ at: f.server, pings: f.pings }));
const make = createGenerator(cities, measured);
const many = Array.from({ length: 40 }, (_, i) => make(`seed-${i}`));

describe("puzzles made from what real pings taught", () => {
  test("the same seed always gives the same puzzle", () => {
    expect(createGenerator(cities, measured)("seed-3")).toEqual(many[3]);
  });
  test("every puzzle passes the checks that real ones must pass", () => {
    for (const p of many) expect(rejectReasons({ cities, ...p })).toEqual([]);
  });
  test("the answer is the city closest to the invented server, and the difficulty is measured", () => {
    for (const p of many) {
      const near = [...cities].sort((a, b) => distanceKm(a, p.server) - distanceKm(b, p.server))[0]!;
      expect(p.answer).toBe(near.id);
      expect(p.successRate).toBe(successRate(cities, p.pings, p.answer));
      expect(p.difficulty).toBe(difficultyOf(p.successRate));
      expect(p.simulated).toBe(true);
    }
  });
  test("they do not run out or look alike", () => {
    expect(new Set(many.map((p) => JSON.stringify(p.pings))).size).toBe(40);
    expect(new Set(many.map((p) => p.answer)).size).toBeGreaterThan(12);
    expect(new Set(many.map((p) => p.difficulty)).size).toBeGreaterThan(2);
  });
  test("a city with slow lines in real life has slow lines here", () => {
    const slowed = createGenerator(cities, measured.map((m) => ({ ...m, pings: { ...m.pings, "fortaleza-br": m.pings["fortaleza-br"]! * 2 } })));
    const typical = (ps: typeof many) => ps.filter((p) => p.answer !== "fortaleza-br").map((p) => p.pings["fortaleza-br"]!).sort((a, b) => a - b)[15]!;
    expect(typical(Array.from({ length: 40 }, (_, i) => slowed(`seed-${i}`)))).toBeGreaterThan(typical(many) * 1.4);
  });
  test("nothing measured yet is not a reason to fail", () => {
    expect(rejectReasons({ cities, ...createGenerator(cities, [])("x") })).toEqual([]);
  });
});
