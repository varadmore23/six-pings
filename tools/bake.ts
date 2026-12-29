// Measures new puzzles into pool/. Usage: npx tsx tools/bake.ts --count 20
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import cities from "../src/data/cities.json" with { type: "json" };
import { dayKey, daysBetween } from "../src/rules/day.ts";
import { anchorsFor, fetchAnchors } from "./anchors.ts";
import { runBake } from "./baking.ts";
import { createGlobalping } from "./globalping.ts";

const RETRY_AFTER_DAYS = 30;
const HEADER = "date,answer,anchor,outcome,reasons,success_rate\n";

const { values } = parseArgs({ options: { count: { type: "string", default: "20" } } });
const pool = fileURLToPath(new URL("../pool", import.meta.url));
const reportFile = join(pool, "report.csv");
const today = dayKey(new Date());

mkdirSync(pool, { recursive: true });
if (!existsSync(reportFile)) writeFileSync(reportFile, HEADER);

const skip = new Set(readdirSync(pool).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)));
for (const line of readFileSync(reportFile, "utf8").trim().split("\n").slice(1)) {
  const [date, answer, , outcome] = line.split(",");
  if (outcome !== "error" && daysBetween(date!, today) < RETRY_AFTER_DAYS) skip.add(answer!);
}

// A fixed shuffle, so any first batch is a fair sample of the world and not just the busiest cities.
const scramble = (id: string) => [...id].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
const anchors = new Map([...anchorsFor(cities, await fetchAnchors())].sort(([a], [b]) => scramble(a) - scramble(b)));

await runBake({
  cities, today, skip, anchors,
  count: Number(values.count),
  measure: createGlobalping({ token: process.env.GLOBALPING_TOKEN }).measure,
  save: (p) => writeFileSync(join(pool, `${p.answer}.json`), JSON.stringify(p) + "\n"),
  report(a) {
    const reasons = a.reasons.join(" ").replace(/[,\r\n]/g, ";");
    appendFileSync(reportFile, [today, a.answer, a.anchor, a.outcome, reasons, a.successRate?.toFixed(3) ?? ""].join(",") + "\n");
    console.log(a.outcome.padEnd(9), a.answer, reasons, a.successRate?.toFixed(2) ?? "");
  },
});
