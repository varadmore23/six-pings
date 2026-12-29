import { describe, expect, test } from "vitest";
import { recipe } from "../src/sound.ts";

describe("sounds", () => {
  test("the bell rings higher the hotter it is", () => {
    const p = (["freezing", "lukewarm", "hot", "burning"] as const).map((h) => Math.min(...recipe(h).map((n) => n.freq)));
    expect(p).toEqual([...p].sort((a, b) => a - b));
    expect(new Set(p).size).toBe(4);
  });
  test("more relays drop when more cities go out, up to a limit", () => {
    const relays = (out: number) => recipe("relays", { out }).length;
    expect(relays(0)).toBe(0);
    expect(relays(60)).toBeGreaterThan(relays(5));
    expect(relays(5000)).toBeLessThanOrEqual(60);
  });
  test("winning rings the telephone, longer for fewer pings", () => {
    const end = (pings: number) => Math.max(...recipe("win", { pings }).map((n) => n.at + n.dur));
    expect(end(1)).toBeGreaterThan(end(6));
  });
  test("losing gives the busy tone: the same beep, again and again", () => {
    const beeps = recipe("lose");
    expect(new Set(beeps.map((n) => n.freq))).toEqual(new Set([480, 620]));
    expect(new Set(beeps.map((n) => n.at)).size).toBeGreaterThanOrEqual(3);
  });
});
