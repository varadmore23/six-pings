import { describe, expect, test } from "vitest";
import { createDaily } from "../server/daily.ts";
import { createGenerator } from "../server/generate.ts";
import { FIRST_DAY, addDays } from "../src/rules/day.ts";
import { rejectReasons } from "../src/rules/checks.ts";
import type { DailyPuzzle, Puzzle } from "../src/rules/types.ts";
import { fixture, puzzleFrom } from "./helpers.ts";
import { stores } from "./stores.ts";

const f = fixture("santiago");
const make = createGenerator(f.cities, [{ at: f.server, pings: f.pings }]);
const real: DailyPuzzle = { ...puzzleFrom(f), date: addDays(FIRST_DAY, 3), number: 4 };

describe.each(stores)("a puzzle for every day, kept in %s", (_, makeStore) => {
  test("a day without a measured puzzle gets an invented, fair one with its own number", async () => {
    const daily = createDaily({ store: await makeStore(), published: [], make });
    const p = (await daily("2028-05-17"))!;
    expect(p).toMatchObject({ date: "2028-05-17", number: 507, simulated: true });
    expect(rejectReasons({ cities: f.cities, ...p })).toEqual([]);
  });
  test("a measured puzzle goes first", async () => {
    const daily = createDaily({ store: await makeStore(), published: [real], make });
    expect(await daily(real.date)).toEqual(real);
  });
  test("everyone gets the same one, even after the generator has learned more", async () => {
    const store = await makeStore();
    const first = await createDaily({ store, published: [], make })(real.date);
    const wiser = createGenerator(f.cities, []);
    expect(await createDaily({ store, published: [], make: wiser })(real.date)).toEqual(first);
    // Nor does a measured puzzle that arrives too late replace it.
    expect(await createDaily({ store, published: [real], make: wiser })(real.date)).toEqual(first);
  });
  test("two first visitors at the same moment get the same one", async () => {
    const store = await makeStore();
    const other = createGenerator(f.cities, []);
    const [a, b] = await Promise.all([make, other].map((m) => createDaily({ store, published: [], make: m })(FIRST_DAY)));
    expect(a).toEqual(b);
  });
  test("there is none before the first day", async () => {
    expect(await createDaily({ store: await makeStore(), published: [], make })(addDays(FIRST_DAY, -1))).toBeNull();
  });
  test("no answer comes back soon, not even one that is planned for later", async () => {
    const store = await makeStore();
    const planned = { ...real, date: addDays(FIRST_DAY, 25), number: 26 };
    const daily = createDaily({ store, published: [planned], make });
    const answers: string[] = [];
    for (let d = 0; d < 20; d++) answers.push((await daily(addDays(FIRST_DAY, d)))!.answer);
    expect(new Set(answers).size).toBe(20);
    expect(answers).not.toContain(planned.answer);
  });
  test("weeks run from easy to hard", async () => {
    const daily = createDaily({ store: await makeStore(), published: [], make });
    const level = async (d: number) => (await daily(addDays(FIRST_DAY, d)))!.difficulty;
    const mondays = [await level(0), await level(7), await level(14)];
    const sundays = [await level(6), await level(13), await level(20)];
    expect(Math.max(...mondays)).toBeLessThan(Math.min(...sundays));
  });
  test("when every answer was used lately, there is still a puzzle", async () => {
    const only: Puzzle = { ...puzzleFrom(f), simulated: true };
    const daily = createDaily({ store: await makeStore(), published: [], make: () => only });
    expect(await daily(FIRST_DAY)).not.toBeNull();
    expect((await daily(addDays(FIRST_DAY, 1)))!.answer).toBe(only.answer);
  });
});
