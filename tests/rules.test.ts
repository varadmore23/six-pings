import { describe, expect, test } from "vitest";
import { distanceKm, hardKm, isRuledOut, likelyKm, shownLimitKm } from "../src/rules/geo.ts";
import { newGame, play } from "../src/rules/game.ts";
import { shareText } from "../src/rules/share.ts";
import { FIRST_DAY, addDays, dayKey, puzzleNumber } from "../src/rules/day.ts";
import { fixture, puzzleFrom } from "./helpers.ts";

const santiago = fixture("santiago");
const puzzle = puzzleFrom(santiago);
const playAll = (ids: string[], p = puzzle) => ids.reduce((g, id) => play(g, p, id), newGame());
const wrong = santiago.cities.map((c) => c.id).filter((id) => id !== puzzle.answer);

describe("distances", () => {
  test("crosses the date line the short way", () => {
    expect(distanceKm({ lat: 0, lon: 179 }, { lat: 0, lon: -179 })).toBeCloseTo(222.4, 0);
  });
  test("solid ring is 100 km per millisecond", () => expect(hardKm(20)).toBe(2000));
  test("the likely distance follows real pings, never under 300 km", () => {
    // Middle values of 1,164 real pings: about 57 km per ms at 50 ms, less for very quick and very slow ones.
    expect(likelyKm(50) / 50).toBeCloseTo(57.4, 0);
    expect(likelyKm(300) / 300).toBeLessThan(52);
    expect(likelyKm(12) / 12).toBeLessThan(52);
    expect(likelyKm(2)).toBe(300);
    // Nowhere on Earth is further away than half its circumference.
    expect(likelyKm(735)).toBeLessThanOrEqual(20_015);
  });
  test("shown limit rounds up so it is never understated", () => {
    expect([89.006, 48.764, 20.413, 20].map(shownLimitKm)).toEqual([9000, 4900, 2100, 2000]);
  });
  test("a city outside any one ring is ruled out", () => {
    const at = (lon: number) => ({ id: `c${lon}`, name: "", country: "", lat: 0, lon });
    const used = [{ city: at(0), ms: 50 }, { city: at(40), ms: 10 }];
    expect(isRuledOut(at(38), used)).toBe(false);
    expect(isRuledOut(at(5), used)).toBe(true);
  });
});

describe("game", () => {
  test("pinging the answer wins", () => {
    expect(playAll([wrong[0]!, puzzle.answer])).toEqual({ used: [wrong[0], puzzle.answer], status: "won" });
  });
  test("winning on the sixth ping is a win", () => {
    expect(playAll([...wrong.slice(0, 5), puzzle.answer]).status).toBe("won");
  });
  test("six misses lose, five do not", () => {
    expect(playAll(wrong.slice(0, 5)).status).toBe("playing");
    expect(playAll(wrong.slice(0, 6)).status).toBe("lost");
  });
  test("moves that make no sense spend nothing", () => {
    const g = playAll([wrong[0]!]);
    const silent = puzzleFrom({ ...santiago, pings: { ...santiago.pings, [wrong[1]!]: null } });
    expect(play(g, puzzle, wrong[0]!)).toBe(g);
    expect(play(g, silent, wrong[1]!)).toBe(g);
    expect(play(g, puzzle, "atlantis")).toBe(g);
    expect(play(g, puzzle, "toString")).toBe(g);
    const done = playAll([puzzle.answer]);
    expect(play(done, puzzle, wrong[0]!)).toBe(done);
  });
});

describe("share text", () => {
  const shots = (...ms: number[]) => ms.map((m) => ({ ms: m }));
  test("shows speed bands and the count, no names", () => {
    expect(shareText({ used: shots(89, 49, 22, 2), status: "won", number: 12 })).toBe("Six Pings #12  4/6\n🟨🟧🟧🟩");
  });
  test("a loss reads X/6, and unlimited puzzles have no number", () => {
    expect(shareText({ used: shots(200, 200, 200, 200, 200, 3), status: "lost", number: null })).toBe("Six Pings unlimited  X/6\n🟦🟦🟦🟦🟦🟥");
  });
  test("bands switch on the rounded milliseconds the player sees", () => {
    expect(shareText({ used: shots(119.5, 119.4, 49.5, 49.4, 14.5, 14.4), status: "lost", number: 1 }).split("\n")[1]).toBe("🟦🟨🟨🟧🟧🟥");
  });
});

describe("days", () => {
  test("uses the player's local date", () => {
    expect(dayKey(new Date(2027, 0, 5, 23, 59))).toBe("2027-01-05");
    expect(dayKey(new Date(2027, 0, 6, 0, 0))).toBe("2027-01-06");
  });
  test("first day is number 1", () => expect(puzzleNumber(FIRST_DAY)).toBe(1));
  test("numbers rise by one a day, including across clock changes", () => {
    let date = FIRST_DAY;
    for (let n = 1; n <= 400; n++, date = addDays(date, 1)) expect(puzzleNumber(date)).toBe(n);
  });
});
