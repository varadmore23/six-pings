import { describe, expect, test } from "vitest";
import { readdirSync } from "node:fs";
import { recipe, takes } from "../src/sound.ts";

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

describe("recordings", () => {
  test("one bell is played higher the hotter it is, and twice when burning", () => {
    const rates = (["freezing", "lukewarm", "hot", "burning"] as const).map((h) => takes(h)[0]!.rate);
    expect(rates).toEqual([...rates].sort((a, b) => a - b));
    expect(new Set(rates).size).toBe(4);
    expect(takes("burning")).toHaveLength(2);
    expect(new Set((["freezing", "burning"] as const).map((h) => takes(h)[0]!.file))).toEqual(new Set(["bell"]));
  });
  test("the line is cut off when the reply lands", () => expect(takes("line", { seconds: 0.9 })[0]!.seconds).toBe(0.9));
  test("relays are silent when nothing goes out, and louder the more does", () => {
    expect(takes("relays", { out: 0 })).toEqual([]);
    expect(takes("relays", { out: 80 })[0]!.gain).toBeGreaterThan(takes("relays", { out: 3 })[0]!.gain);
  });
  test("every file here belongs to a sound", () => {
    const known = new Set((["key", "flip", "lift", "drop", "plug", "line", "relays", "freezing", "win", "lose"] as const).flatMap((x) => takes(x, { out: 9 }).map((t) => t.file)));
    for (const f of readdirSync("src/sounds").filter((x) => x.endsWith(".mp3"))) expect(known).toContain(f.replace(".mp3", ""));
  });
});
