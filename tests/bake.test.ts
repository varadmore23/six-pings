import { describe, expect, test } from "vitest";
import { bakeOne, runBake, type Attempt } from "../tools/baking.ts";
import type { Anchor } from "../tools/anchors.ts";
import type { City, Pings, Puzzle } from "../src/rules/types.ts";
import { fixture } from "./helpers.ts";

const f = fixture("santiago");
const home = f.cities.find((c) => c.id === f.answer)!;
const anchor = (fqdn = "good"): Anchor => ({ fqdn, city: "Santiago", country: "CL", company: "Example Net", ...f.server });

/** Replays the real Santiago measurement, with chosen anchors misbehaving. */
function replay(o: { answerMs?: Record<string, number | null>; fail?: (target: string, n: number) => boolean; override?: Pings } = {}) {
  const asked: { target: string; count: number }[] = [];
  const measure = async (target: string, cities: City[]): Promise<Pings> => {
    asked.push({ target, count: cities.length });
    if (o.fail?.(target, asked.length)) throw new Error("service down");
    const all: Pings = { ...f.pings, ...o.override };
    if (o.answerMs && target in o.answerMs) all[f.answer] = o.answerMs[target]!;
    return Object.fromEntries(cities.map((c) => [c.id, all[c.id] ?? null]));
  };
  return { asked, measure };
}
const deps = (r: ReturnType<typeof replay>) => ({ measure: r.measure, cities: f.cities, today: "2027-01-01" });

describe("one puzzle", () => {
  test("a fair measurement becomes a complete puzzle", async () => {
    const r = replay();
    const made = await bakeOne(anchor(), home, deps(r));
    expect(made).toEqual({
      puzzle: { v: 1, answer: f.answer, pings: f.pings, server: { ...f.server, city: "Santiago", company: "Example Net" }, successRate: expect.any(Number), difficulty: expect.any(Number), measuredAt: "2027-01-01" },
    });
    expect(r.asked.map((a) => a.count)).toEqual([1, 47]);
  });
  test.each([[10], [null]])("an answer city at %s ms costs a single test", async (ms) => {
    const r = replay({ answerMs: { good: ms } });
    expect(await bakeOne(anchor(), home, deps(r))).toEqual({ rejected: ["answer-slow"] });
    expect(r.asked.map((a) => a.count)).toEqual([1]);
  });
  test("keeps what was measured, even when the puzzle is unfair, and asks only for what is missing", async () => {
    const kept = new Map<string, Pings>();
    const raw = { get: (fqdn: string) => kept.get(fqdn), put: (a: Anchor, p: Pings) => void kept.set(a.fqdn, p) };
    await bakeOne(anchor(), home, { ...deps(replay({ override: { "buenos-aires-ar": null } })), raw });
    expect(Object.keys(kept.get("good")!)).toHaveLength(48);
    const again = replay();
    await bakeOne(anchor(), home, { ...deps(again), raw });
    expect(again.asked).toEqual([]);
    const { "sao-paulo-br": _, ...partial } = f.pings;
    kept.set("good", partial);
    expect(await bakeOne(anchor(), home, { ...deps(again), raw })).toHaveProperty("puzzle");
    expect(again.asked).toEqual([{ target: "good", count: 1 }]);
  });
  test("a measuring point that is not where it claims to be is left out", async () => {
    const made = await bakeOne(anchor(), home, deps(replay({ override: { "tokyo-jp": 3, "warsaw-pl": 4 } })));
    expect(made).toMatchObject({ puzzle: { pings: { "tokyo-jp": null, "warsaw-pl": null, "miami-us": f.pings["miami-us"]! } } });
  });
  test("when many cities are too fast, the server itself is misplaced", async () => {
    const override = Object.fromEntries(["tokyo-jp", "warsaw-pl", "sydney-au", "new-york-us"].map((id) => [id, 3]));
    expect(Object.keys(override).every((id) => id in f.pings)).toBe(true);
    expect(await bakeOne(anchor(), home, deps(replay({ override })))).toMatchObject({ rejected: expect.arrayContaining(["faster-than-light"]) });
  });
  test("an unfair measurement gives its reasons", async () => {
    const r = replay({ override: { "buenos-aires-ar": null } });
    expect(await bakeOne(anchor(), home, deps(r))).toEqual({ rejected: ["missing-near-answer"] });
  });
});

describe("a run", () => {
  const run = async (r: ReturnType<typeof replay>, o: { anchors?: Map<string, Anchor[]>; skip?: string[]; count?: number } = {}) => {
    const saved: Puzzle[] = [];
    const log: Attempt[] = [];
    await runBake({
      ...deps(r), count: o.count ?? 5, skip: new Set(o.skip), anchors: o.anchors ?? new Map([[f.answer, [anchor()]]]),
      save: (p) => void saved.push(p), report: (a) => void log.push(a),
    });
    return { saved, log };
  };
  const several = (n: number) => new Map(f.cities.slice(0, n).map((c) => [c.id, [anchor(c.id)]]));

  test("a crash midway saves nothing for that puzzle", async () => {
    const { saved, log } = await run(replay({ fail: (_, n) => n === 2 }));
    expect(saved).toEqual([]);
    expect(log).toEqual([{ answer: f.answer, anchor: "good", outcome: "error", reasons: ["service down"], successRate: null }]);
  });
  test("tries the city's next anchor when one is bad, three at most", async () => {
    const list = ["bad1", "bad2", "good"].map(anchor);
    const { saved, log } = await run(replay({ answerMs: { bad1: null, bad2: 40 } }), { anchors: new Map([[f.answer, list]]) });
    expect(saved).toHaveLength(1);
    expect(log.map((a) => a.outcome)).toEqual(["rejected", "rejected", "accepted"]);
    const four = await run(replay({ answerMs: { a: null, b: null, c: null } }), { anchors: new Map([[f.answer, ["a", "b", "c", "good"].map(anchor)]]) });
    expect(four.log).toHaveLength(3);
  });
  test("does not try another anchor when the place itself is the problem", async () => {
    const { log } = await run(replay({ override: { "buenos-aires-ar": null } }), { anchors: new Map([[f.answer, ["a", "b"].map(anchor)]]) });
    expect(log).toHaveLength(1);
  });
  test("skips cities already done, so a stopped run resumes", async () => {
    const r = replay();
    await run(r, { skip: [f.answer] });
    expect(r.asked).toEqual([]);
  });
  test("count limits cities tried", async () => {
    const { log } = await run(replay(), { anchors: several(10), count: 4 });
    expect(new Set(log.map((a) => a.answer)).size).toBe(4);
  });
  test("stops as soon as there are enough", async () => {
    const r = replay();
    const saved: Puzzle[] = [];
    await runBake({ ...deps(r), count: 10, skip: new Set(), anchors: several(10), enough: () => r.asked.length >= 2, save: (p) => void saved.push(p), report: () => {} });
    expect(r.asked.length).toBeLessThan(10);
    await runBake({ ...deps(r), count: 10, skip: new Set(), anchors: several(10), enough: () => true, save: (p) => void saved.push(p), report: () => {} });
    expect(r.asked.length).toBeLessThan(10);
  });
  test("three service errors in a row end the run", async () => {
    const { log } = await run(replay({ fail: () => true }), { anchors: several(10), count: 10 });
    expect(log).toHaveLength(3);
  });
});
