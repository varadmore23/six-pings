// Makes the pool again from every kept measurement. Run it after changing a rule or growing the map.
// Measurements that miss some of the map's cities are left for the next `npm run bake` to complete.
import { rmSync } from "node:fs";
import { join } from "node:path";
import cities from "../src/data/cities.json" with { type: "json" };
import type { Puzzle } from "../src/rules/types.ts";
import { anchorsFor } from "./anchors.ts";
import { judge } from "./baking.ts";
import { POOL_DIR, poolIds, readRaw, writePool } from "./files.ts";

const best = new Map<string, Puzzle>();
let partial = 0;
for (const { anchor, measuredAt, pings } of readRaw()) {
  const id = [...anchorsFor(cities, [anchor]).keys()][0];
  const answer = cities.find((c) => c.id === id);
  if (!answer) continue;
  if (cities.some((c) => !(c.id in pings))) {
    partial++;
    continue;
  }
  const made = judge(anchor, answer, pings, { cities, today: measuredAt });
  if ("puzzle" in made) {
    if (made.puzzle.successRate > (best.get(answer.id)?.successRate ?? 0)) best.set(answer.id, made.puzzle);
  } else console.log("rejected", answer.id, made.rejected.join(" "), made.successRate?.toFixed(2) ?? "");
}
for (const id of poolIds()) rmSync(join(POOL_DIR, `${id}.json`));
for (const p of best.values()) writePool(p);
console.log(`${best.size} puzzles in the pool, ${partial} measurements to complete`);
