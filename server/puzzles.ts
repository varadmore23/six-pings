import { addDays } from "../src/rules/day.ts";
import type { DailyPuzzle, Puzzle } from "../src/rules/types.ts";

/** Unlimited play leaves out daily puzzles this close, so nobody meets one early. */
const DAYS_BEFORE = 1;
const DAYS_AFTER = 7;
/** With fewer than this to choose from, only the puzzles being played now are left out. */
const ENOUGH = 20;

export function shelf(published: DailyPuzzle[], pool: Puzzle[], now: () => Date) {
  const byDate = new Map(published.map((p) => [p.date, p]));
  return {
    daily: (date: string): DailyPuzzle | null => byDate.get(date) ?? null,
    free(): Puzzle[] {
      const today = now().toISOString().slice(0, 10);
      const without = (days: number) => {
        const [from, to] = [addDays(today, -DAYS_BEFORE), addDays(today, days)];
        const near = new Set(published.filter((p) => p.date >= from && p.date <= to).map((p) => p.answer));
        return pool.filter((p) => !near.has(p.answer));
      };
      const far = without(DAYS_AFTER);
      // Tomorrow has already begun somewhere, so it always stays out.
      return far.length >= ENOUGH ? far : without(1);
    },
  };
}
