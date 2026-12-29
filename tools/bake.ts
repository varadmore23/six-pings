// Measures new puzzles into pool/.
//   npm run bake -- --count 20   try 20 more cities
//   npm run bake -- --ready 7    try cities until 7 puzzles can be used in the next unpublished week
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import cities from "../src/data/cities.json" with { type: "json" };
import { dayKey, daysBetween } from "../src/rules/day.ts";
import { anchorsFor, fetchAnchors } from "./anchors.ts";
import { runBake } from "./baking.ts";
import { POOL_DIR as pool, poolIds, readPool, readPublished } from "./files.ts";
import { createGlobalping } from "./globalping.ts";
import { REPEAT_DAYS, eligible, nextMonday } from "./schedule.ts";

const RETRY_AFTER_DAYS = 30;
const HEADER = "date,answer,anchor,outcome,reasons,success_rate\n";

const { values } = parseArgs({ options: { count: { type: "string" }, ready: { type: "string" } } });
const reportFile = join(pool, "report.csv");
const today = dayKey(new Date());

mkdirSync(pool, { recursive: true });
if (!existsSync(reportFile)) writeFileSync(reportFile, HEADER);

const skip = new Set(poolIds());
for (const line of readFileSync(reportFile, "utf8").trim().split("\n").slice(1)) {
  const [date, answer, , outcome] = line.split(",");
  if (outcome !== "error" && daysBetween(date!, today) < RETRY_AFTER_DAYS) skip.add(answer!);
}

// A fixed shuffle, so any first batch is a fair sample of the world and not just the busiest cities.
const scramble = (id: string) => [...id].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
const anchors = new Map([...anchorsFor(cities, await fetchAnchors())].sort(([a], [b]) => scramble(a) - scramble(b)));

const published = readPublished();
const monday = nextMonday(published, today);

await runBake({
  cities, today, skip, anchors,
  count: Number(values.count ?? (values.ready ? cities.length : 20)),
  enough: () => values.ready !== undefined && eligible(readPool(), monday, published, REPEAT_DAYS).length >= Number(values.ready),
  measure: createGlobalping({ token: process.env.GLOBALPING_TOKEN }).measure,
  save: (p) => writeFileSync(join(pool, `${p.answer}.json`), JSON.stringify(p) + "\n"),
  report(a) {
    const reasons = a.reasons.join(" ").replace(/[,\r\n]/g, ";");
    appendFileSync(reportFile, [today, a.answer, a.anchor, a.outcome, reasons, a.successRate?.toFixed(3) ?? ""].join(",") + "\n");
    console.log(a.outcome.padEnd(9), a.answer, reasons, a.successRate?.toFixed(2) ?? "");
  },
});
