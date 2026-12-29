// Checks every published puzzle against every rule. Exits 1 if anything is wrong.
import cities from "../src/data/cities.json" with { type: "json" };
import { dayKey } from "../src/rules/day.ts";
import { readPublished } from "./files.ts";
import { REPEAT_DAYS, problems } from "./schedule.ts";

const published = readPublished();
const found = problems(published, cities, REPEAT_DAYS, dayKey(new Date()));
for (const p of found) console.error(p);
console.log(`${published.length} puzzles checked, ${found.length} problems`);
process.exit(found.length ? 1 : 0);
