import { expect, test } from "vitest";
import { memoryStore } from "../server/memory.ts";
import { source } from "../server/puzzles.ts";
import { seedsFrom } from "../server/seeds.ts";
import cities from "../src/data/cities.json" with { type: "json" };

const ids = Array.from({ length: 12 }, (_, i) => `round-${i}`);
const answers = (secret: string) => ids.map((id) => source(memoryStore(), [], cities, [], seedsFrom(secret)).make(id).answer);
const days = async (secret: string) => {
  const { daily } = source(memoryStore(), [], cities, [], seedsFrom(secret));
  return Promise.all(["2027-02-01", "2027-02-02"].map(async (d) => (await daily(d))!.answer));
};

test("a round id gives the same puzzle every time on one host", () => {
  expect(answers("one")).toEqual(answers("one"));
});

test("whoever has the code and a round id, but not the host's secret, cannot work out the answer", () => {
  expect(answers("one")).not.toEqual(answers("two"));
  expect(seedsFrom("one")("round-1")).not.toContain("one");
});

test("the same goes for the days to come", async () => {
  expect(await days("one")).not.toEqual(await days("two"));
});
