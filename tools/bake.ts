// Measures new puzzles into pool/.
//   npm run bake -- --count 20   try 20 more cities
//   npm run bake -- --ready      try cities until the next 30 days can be filled
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import cities from "../src/data/cities.json" with { type: "json" };
import { dayKey, daysBetween } from "../src/rules/day.ts";
import { anchorsFor, fetchAnchors, type Anchor } from "./anchors.ts";
import { runBake } from "./baking.ts";
import { POOL_DIR as pool, poolIds, readPool, readPublished, readRaw, writePool, writeRaw } from "./files.ts";
import { createGlobalping } from "./globalping.ts";
import { REPEAT_DAYS, planAhead } from "./schedule.ts";

const RETRY_AFTER_DAYS = 30;
const HEADER = "date,answer,anchor,outcome,reasons,success_rate\n";

const { values } = parseArgs({ options: { count: { type: "string" }, ready: { type: "boolean" } } });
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
const published = readPublished();
const raw = new Map(readRaw().map((r) => [r.anchor.fqdn, r]));
// Measurements begun on a smaller map come first, because they need only the new cities.
const begun = (a: Anchor) => (raw.has(a.fqdn) ? 0 : 1);
const anchors = new Map(
  [...anchorsFor(cities, await fetchAnchors())]
    .map(([id, list]) => [id, list.sort((a, b) => begun(a) - begun(b))] as const)
    .sort(([a, x], [b, y]) => begun(x[0]!) - begun(y[0]!) || scramble(a) - scramble(b)));

await runBake({
  cities, today, skip, anchors,
  count: Number(values.count ?? (values.ready ? cities.length : 20)),
  enough: () => values.ready === true && planAhead(readPool(), published, today, REPEAT_DAYS).short === null,
  measure: createGlobalping({ token: process.env.GLOBALPING_TOKEN }).measure,
  save: writePool,
  raw: {
    get: (fqdn) => raw.get(fqdn)?.pings,
    put: (anchor, pings) => writeRaw({ anchor, measuredAt: today, pings }),
  },
  report(a) {
    const reasons = a.reasons.join(" ").replace(/[,\r\n]/g, ";");
    appendFileSync(reportFile, [today, a.answer, a.anchor, a.outcome, reasons, a.successRate?.toFixed(3) ?? ""].join(",") + "\n");
    console.log(a.outcome.padEnd(9), a.answer, reasons, a.successRate?.toFixed(2) ?? "");
  },
});
