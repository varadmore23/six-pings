// Turns pool puzzles into dated files until 30 days are ready. Never changes a file that exists.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { encode } from "../src/rules/codec.ts";
import { dayKey } from "../src/rules/day.ts";
import { PUZZLE_DIR, readPool, readPublished } from "./files.ts";
import { REPEAT_DAYS, planAhead } from "./schedule.ts";

const plan = planAhead(readPool(), readPublished(), dayKey(new Date()), REPEAT_DAYS);
mkdirSync(PUZZLE_DIR, { recursive: true });
for (const p of plan) writeFileSync(join(PUZZLE_DIR, `${p.date}.json`), encode(p) + "\n", { flag: "wx" });
console.log(plan.length ? `Published ${plan.length} days, up to ${plan.at(-1)!.date}` : "Enough days are ready");
