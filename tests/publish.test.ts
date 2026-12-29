import { describe, expect, test } from "vitest";
import { decode, encode } from "../src/rules/codec.ts";
import { addDays } from "../src/rules/day.ts";
import { nextMonday, planAhead, planWeek, problems } from "../tools/schedule.ts";
import type { DailyPuzzle, Puzzle } from "../src/rules/types.ts";
import { fixture, puzzleFrom } from "./helpers.ts";

const santiago = fixture("santiago");
const MONDAY = "2027-01-04";
const made = (answer: string, successRate = 0.9): Puzzle => puzzleFrom(santiago, { answer, successRate });
const pool = (n: number) => Array.from({ length: n }, (_, i) => made(`city-${i}`, 0.4 + (i % 7) * 0.1));

describe("puzzle files", () => {
  const daily: DailyPuzzle = { ...made("santiago-cl"), number: 1, date: MONDAY, server: { lat: 1, lon: 2, city: "São Paulo", company: "Ünï 網" } };
  test("survive the round trip, accents included", () => expect(decode(encode(daily))).toEqual(daily));
  test("do not show the answer in plain text", () => {
    expect(encode(daily)).not.toContain("santiago");
    expect(encode(daily)).not.toContain("São Paulo");
  });
  test("of another version are refused", () => {
    expect(() => decode(encode({ ...daily, v: 2 as 1 }))).toThrow();
    expect(() => decode("<!doctype html>")).toThrow();
    expect(() => decode("{}")).toThrow();
  });
});

describe("a week", () => {
  test("runs Monday to Sunday from easiest to hardest", () => {
    const week = planWeek(pool(7), MONDAY, [], 60);
    expect(week.map((p) => p.date)).toEqual([0, 1, 2, 3, 4, 5, 6].map((d) => addDays(MONDAY, d)));
    expect(week.map((p) => p.number)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    const rates = week.map((p) => p.successRate);
    expect(rates).toEqual([...rates].sort((a, b) => b - a));
  });
  test("never uses an answer from the last 60 days", () => {
    const recent = [{ answer: "city-0", date: addDays(MONDAY, -10) }];
    expect(() => planWeek(pool(7), MONDAY, recent, 60)).toThrow(/6 .*7/);
    expect(planWeek(pool(8), MONDAY, recent, 60).map((p) => p.answer)).not.toContain("city-0");
    expect(planWeek(pool(7), MONDAY, [{ answer: "city-0", date: addDays(MONDAY, -60) }], 60)).toHaveLength(7);
  });
  test("prefers answers not used before, then those used longest ago", () => {
    const recent = [{ answer: "city-1", date: addDays(MONDAY, -70) }, { answer: "city-0", date: addDays(MONDAY, -90) }];
    expect(planWeek(pool(8), MONDAY, recent, 60).map((p) => p.answer)).not.toContain("city-1");
  });
});

describe("planning ahead", () => {
  test("fills whole weeks until 30 days are covered", () => {
    const plan = planAhead(pool(40), [], "2027-01-04", 60).days;
    expect(plan).toHaveLength(35);
    expect(plan.at(-1)!.date).toBe("2027-02-07");
  });
  test("starts at the first day, not before it", () => {
    expect(planAhead(pool(60), [], "2026-12-20", 60).days[0]!.date).toBe(MONDAY);
  });
  test("continues after the last published week", () => {
    const first = planWeek(pool(7), MONDAY, [], 60);
    const plan = planAhead(pool(40), first, "2027-01-05", 60).days;
    expect(plan[0]!.date).toBe("2027-01-11");
    expect(plan).toHaveLength(28);
  });
  test("knows which week comes next", () => {
    expect(nextMonday([], "2026-12-20")).toBe(MONDAY);
    expect(nextMonday(planWeek(pool(7), MONDAY, [], 60), "2027-01-05")).toBe("2027-01-11");
  });
  test("does nothing when enough is ready", () => {
    const ready = planAhead(pool(40), [], "2027-01-04", 60).days;
    expect(planAhead(pool(40), ready, "2027-01-05", 60).days).toEqual([]);
  });
  test("publishes the weeks it can fill and names the first it cannot", () => {
    const plan = planAhead(pool(16), [], "2027-01-04", 60);
    expect(plan.days).toHaveLength(14);
    expect(plan.short).toMatch(/2 puzzles .*2027-01-18, need 7/);
    expect(planAhead(pool(40), [], "2027-01-04", 60).short).toBeNull();
  });
  test("a missed weekly run is caught up by the next one", () => {
    let published = planAhead(pool(35), [], "2027-01-04", 60).days;
    // The run of 13 January never happened. On the 20th, measuring goes on until nothing is short.
    let size = 35;
    while (planAhead(pool(size), published, "2027-01-20", 60).short) size++;
    published = [...published, ...planAhead(pool(size), published, "2027-01-20", 60).days];
    expect(published.at(-1)!.date >= "2027-02-19").toBe(true);
    expect(size).toBe(49);
  });
  test("skips days nobody can play any more after a long outage", () => {
    const first = planWeek(pool(7), MONDAY, [], 60);
    expect(planAhead(pool(60), first, "2027-02-03", 60).days[0]!.date).toBe("2027-02-01");
  });
});

describe("validating what is published", () => {
  const good = () => [MONDAY, "2027-01-05"].map((date, i) => ({ ...made(["santiago-cl", "buenos-aires-ar"][i]!), number: i + 1, date }));
  const only = (list: DailyPuzzle[], rejects: string[] = []) => problems(list, santiago.cities, 60, MONDAY, () => rejects);
  test("nothing wrong", () => expect(only(good())).toEqual([]));
  test("a missing day", () => {
    const [a, b] = good();
    expect(only([a!, { ...b!, date: "2027-01-06", number: 3 }]).join()).toMatch(/2027-01-05.*missing/);
  });
  test("days lost in the past are not held against today's files", () => {
    const [a, b] = good();
    const list = [a!, { ...b!, date: "2027-01-06", number: 3 }];
    expect(problems(list, santiago.cities, 60, "2027-01-06", () => [])).toEqual([]);
  });
  test("an answer repeated too soon", () => {
    const [a, b] = good();
    expect(only([a!, { ...b!, answer: a!.answer }]).join()).toMatch(/repeats santiago-cl/);
  });
  test("a wrong number", () => {
    const [a, b] = good();
    expect(only([a!, { ...b!, number: 9 }]).join()).toMatch(/number/);
  });
  test("an unfair puzzle", () => expect(only(good(), ["too-hard"]).join()).toMatch(/too-hard/));
  test("a ping for a city that is not on the map", () => {
    const [a] = good();
    expect(only([{ ...a!, pings: { ...a!.pings, "atlantis-xx": 5 } }]).join()).toMatch(/atlantis-xx/);
  });
});
