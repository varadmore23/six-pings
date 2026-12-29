import { describe, expect, test } from "vitest";
import { loadPuzzle } from "../src/load.ts";
import { createStore } from "../src/store.ts";
import { encode } from "../src/rules/codec.ts";
import type { Game } from "../src/rules/types.ts";
import { fixture, puzzleFrom } from "./helpers.ts";

function memory(start: Record<string, string> = {}): Storage {
  const m = new Map(Object.entries(start));
  return {
    get length() { return m.size; }, clear: () => m.clear(), key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k),
  };
}
const won = (n: number): Game => ({ used: Array.from({ length: n }, (_, i) => `c${i}`), status: "won" });
const lost: Game = { used: ["a", "b", "c", "d", "e", "f"], status: "lost" };
const fresh = { used: [], status: "playing" };

describe("progress", () => {
  test("a reload brings back the same pings", () => {
    const s = memory();
    createStore(s).save("2027-01-04", { used: ["a", "b"], status: "playing" });
    expect(createStore(s).game("2027-01-04")).toEqual({ used: ["a", "b"], status: "playing" });
    expect(createStore(s).game("2027-01-05")).toEqual(fresh);
  });
  test.each(["not json", "null", "[]", '{"used":"x","status":"playing"}', '{"used":[1],"status":"playing"}', '{"used":[],"status":"maybe"}'])("damaged game %s starts fresh", (bad) => {
    const s = memory();
    createStore(s).save("2027-01-04", won(1));
    for (let i = 0; i < s.length; i++) s.setItem(s.key(i)!, bad);
    expect(createStore(s).game("2027-01-04")).toEqual(fresh);
  });
  test("damaged stats start fresh", () => {
    const s = memory();
    createStore(s).finish("2027-01-04", won(1));
    for (let i = 0; i < s.length; i++) s.setItem(s.key(i)!, '{"played":"many","wins":3}');
    expect(createStore(s).stats()).toEqual({ played: 0, wins: [0, 0, 0, 0, 0, 0], streak: 0, lastWon: null });
  });
  test("old games are cleared away", () => {
    const s = memory();
    for (let d = 10; d < 30; d++) createStore(s).save(`2027-01-${d}`, won(1));
    expect(s.length).toBeLessThanOrEqual(3);
  });
  test("still plays without storage, or when storage throws", () => {
    const broken = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("full"); }, get length() { throw new Error("blocked"); } } as unknown as Storage;
    for (const storage of [null, broken]) {
      const store = createStore(storage);
      store.save("2027-01-04", { used: ["a"], status: "playing" });
      expect(store.game("2027-01-04").used).toEqual(["a"]);
      store.finish("2027-01-04", won(1));
      expect(store.stats().played).toBe(1);
    }
  });
});

describe("statistics", () => {
  test("a day counts once, even if finished twice", () => {
    const store = createStore(memory());
    store.finish("2027-01-04", won(3));
    store.finish("2027-01-04", won(3));
    expect(store.stats()).toEqual({ played: 1, wins: [0, 0, 1, 0, 0, 0], streak: 1, lastWon: "2027-01-04" });
  });
  test("losing twice on one day counts once", () => {
    const store = createStore(memory());
    store.finish("2027-01-04", lost);
    store.finish("2027-01-04", lost);
    expect(store.stats().played).toBe(1);
  });
  test("wins in a row build a streak; a missed day or a loss ends it", () => {
    const store = createStore(memory());
    store.finish("2027-01-31", won(1));
    store.finish("2027-02-01", won(2));
    expect(store.stats().streak).toBe(2);
    store.finish("2027-02-03", won(2));
    expect(store.stats().streak).toBe(1);
    store.finish("2027-02-04", lost);
    expect(store.stats()).toMatchObject({ streak: 0, played: 4 });
  });
  test("sound is on until switched off, and stays off", () => {
    const s = memory();
    expect(createStore(s).sound()).toBe(true);
    createStore(s).setSound(false);
    expect(createStore(s).sound()).toBe(false);
  });
  test("the introduction is shown once", () => {
    const s = memory();
    expect(createStore(s).seenIntro()).toBe(false);
    createStore(s).markIntro();
    expect(createStore(s).seenIntro()).toBe(true);
  });
});

describe("loading a day", () => {
  const daily = { ...puzzleFrom(fixture("santiago")), number: 1, date: "2027-01-04" };
  const answering = (r: () => Response) => (async () => r()) as unknown as typeof fetch;
  test("reads the published file", async () => {
    expect(await loadPuzzle("2027-01-04", answering(() => new Response(encode(daily))))).toEqual(daily);
  });
  test.each([
    ["404", () => new Response("no", { status: 404 })],
    ["a web page instead of the file", () => new Response("<!doctype html><p>hi")],
    ["another day's file", () => new Response(encode({ ...daily, date: "2027-01-05" }))],
    ["no network", () => { throw new TypeError("offline"); }],
  ])("%s gives null", async (_, r) => {
    expect(await loadPuzzle("2027-01-04", answering(r as () => Response))).toBeNull();
  });
});
