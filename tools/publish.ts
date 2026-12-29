// Turns pool puzzles into dated files until 30 days are ready. Never changes a file that exists.
// If the pool runs out first, it publishes the whole weeks it can fill. The server invents puzzles for the other days.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { encode } from "../src/rules/codec.ts";
import { dayKey } from "../src/rules/day.ts";
import { PUZZLE_DIR, readPool, readPublished } from "./files.ts";
import { REPEAT_DAYS, planAhead } from "./schedule.ts";

const { days, short } = planAhead(readPool(), readPublished(), dayKey(new Date()), REPEAT_DAYS);
mkdirSync(PUZZLE_DIR, { recursive: true });
for (const p of days) writeFileSync(join(PUZZLE_DIR, `${p.date}.json`), encode(p) + "\n", { flag: "wx" });
if (days.length) console.log(`Published ${days.length} days, up to ${days.at(-1)!.date}`);
if (short) console.log(`${short}. The server invents puzzles for the days after that`);
else if (!days.length) console.log("Enough days are ready");
