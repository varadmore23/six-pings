import { addDays } from "../src/rules/day.ts";
import type { DailyPuzzle, Puzzle } from "../src/rules/types.ts";

/** Unlimited play leaves out daily puzzles this close, so nobody meets one early. */
const DAYS_BEFORE = 1;
const DAYS_AFTER = 7;

export function shelf(published: DailyPuzzle[], pool: Puzzle[], now: () => Date) {
  const byDate = new Map(published.map((p) => [p.date, p]));
  return {
    daily: (date: string): DailyPuzzle | null => byDate.get(date) ?? null,
    free(): Puzzle[] {
      const today = now().toISOString().slice(0, 10);
      const [from, to] = [addDays(today, -DAYS_BEFORE), addDays(today, DAYS_AFTER)];
      const near = new Set(published.filter((p) => p.date >= from && p.date <= to).map((p) => p.answer));
      return pool.filter((p) => !near.has(p.answer));
    },
  };
}
