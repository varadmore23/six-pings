import { describe, expect, test } from "vitest";
import { MIN_SUCCESS, difficultyOf, successRate } from "../src/rules/solver.ts";
import { distanceKm } from "../src/rules/geo.ts";
import { rejectReasons } from "../src/rules/checks.ts";
import { fixture, type Fixture } from "./helpers.ts";

const santiago = fixture("santiago");
const rate = (name: Parameters<typeof fixture>[0]) => {
  const f = fixture(name);
  return successRate(f.cities, f.pings, f.answer);
};
/** Every reply travels as if the server were in Delhi, which is possible, but points the wrong way. */
const detoured = () => {
  const decoy = { lat: 28.6, lon: 77.2 };
  return Object.fromEntries(santiago.cities.map((c) =>
    [c.id, c.id === santiago.answer ? santiago.pings[c.id]! : Math.max(20, distanceKm(c, decoy), distanceKm(c, santiago.server)) / 50 + 10]));
};
const altered = (pings: Fixture["pings"]) => rejectReasons({ ...santiago, pings: { ...santiago.pings, ...pings } });

describe("simulated careful player, on real measurements", () => {
  test("follows the light and usually wins", () => {
    for (const name of ["santiago", "johannesburg", "falkenstein"] as const) expect(rate(name)).toBeGreaterThan(0.65);
  });
  test("cannot win when the pings point somewhere else", () => {
    const slow = detoured();
    expect(successRate(santiago.cities, slow, santiago.answer)).toBeLessThan(MIN_SUCCESS);
  });
  test("no pings at all is unsolvable, not a crash", () => {
    expect(successRate(santiago.cities, {}, santiago.answer)).toBe(0);
  });
});

test("difficulty floors", () => {
  expect([1, 0.95, 0.94, 0.85, 0.7, 0.55, 0.4].map(difficultyOf)).toEqual([1, 1, 2, 2, 3, 4, 5]);
});

describe("fairness checks", () => {
  test("a fair puzzle has no reasons", () => expect(rejectReasons(santiago)).toEqual([]));
  test("too hard", () => {
    const slow = detoured();
    expect(altered(slow)).toEqual(["too-hard"]);
  });
  test("faster than light means a location is wrong", () => {
    expect(altered({ "fortaleza-br": 30 })).toContain("faster-than-light");
  });
  test("answer must reply in under 10 ms", () => {
    expect(altered({ "santiago-cl": 10 })).toContain("answer-slow");
    expect(altered({ "santiago-cl": 9.9 })).not.toContain("answer-slow");
  });
  test("a silent answer city is slow, not a crash", () => {
    expect(altered({ "santiago-cl": null })).toContain("answer-slow");
  });
  test("answer must be the fastest", () => {
    expect(altered({ "buenos-aires-ar": 2 })).toContain("answer-not-fastest");
    expect(altered({ "buenos-aires-ar": 2.05 })).toContain("answer-not-fastest");
  });
  test("no solid ring may hide the answer city", () => {
    // Server 150 km from Santiago towards Buenos Aires; a ring that reaches the server but not the city.
    const server = { lat: -33.4, lon: -69.06 };
    const reasons = rejectReasons({ ...santiago, server, pings: { ...santiago.pings, "buenos-aires-ar": 10.5 } });
    expect(reasons).toContain("answer-hidden");
    expect(reasons).not.toContain("faster-than-light");
  });
  test("eleven silent cities are too many, ten are not", () => {
    const far = santiago.cities.filter((c) => !["CL", "AR"].includes(c.country)).map((c) => c.id);
    const silence = (n: number) => Object.fromEntries(far.slice(0, n).map((id) => [id, null]));
    expect(altered(silence(11))).toContain("too-many-missing");
    expect(altered(silence(10))).not.toContain("too-many-missing");
  });
  test("a larger map may have more silent cities", () => {
    const twin = (n: number) => santiago.cities.filter((c) => c.country !== "CL" && c.country !== "AR").map((c) => ({ ...c, id: `${c.id}-${n}` }));
    const more = [1, 2, 3].flatMap(twin);
    const pings = { ...santiago.pings, ...Object.fromEntries(more.map((c, i) => [c.id, i < 12 ? null : santiago.pings[c.id.slice(0, -2)]!])) };
    expect(rejectReasons({ ...santiago, cities: [...santiago.cities, ...more], pings })).not.toContain("too-many-missing");
  });
  test("a silent city near the answer", () => {
    expect(altered({ "buenos-aires-ar": null })).toContain("missing-near-answer");
  });
});
