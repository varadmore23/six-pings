import { FIRST_DAY, addDays, daysBetween, puzzleNumber } from "../src/rules/day.ts";
import type { DailyPuzzle, Puzzle } from "../src/rules/types.ts";
import type { Store } from "./store.ts";

/** An answer stays away for this many days before and after. */
const REPEAT_DAYS = 60;
/** Monday to Sunday. */
const LEVELS = [1, 2, 2, 3, 4, 4, 5];
const TRIES = 60;

/**
 * Finds the puzzle for any date from the first day on, without end. A measured one goes first. Otherwise one is
 * invented on the first visit and kept, so that everybody plays the same puzzle whatever the generator learns later.
 */
export function createDaily(o: {
  store: Pick<Store, "day" | "keepDay" | "dayAnswers">;
  published: DailyPuzzle[];
  make(seed: string): Puzzle;
}): (date: string) => Promise<DailyPuzzle | null> {
  const published = new Map(o.published.map((p) => [p.date, p]));
  /** Days never change once found, so each is looked up only once. */
  const known = new Map<string, DailyPuzzle>();

  async function invent(date: string): Promise<DailyPuzzle> {
    const [from, to] = [addDays(date, -REPEAT_DAYS), addDays(date, REPEAT_DAYS)];
    const near = o.published.filter((p) => p.date >= from && p.date <= to).map((p) => p.answer);
    const taken = new Set([...near, ...(await o.store.dayAnswers(from, to))]);
    const level = LEVELS[((daysBetween(FIRST_DAY, date) % 7) + 7) % 7]!;
    /** How far a puzzle is from what this day should be. A repeated answer is worse than any difficulty. */
    const miss = (p: Puzzle) => Math.abs(p.difficulty - level) + (taken.has(p.answer) ? 10 : 0);
    let best = o.make(`${date}/0`);
    for (let n = 1; n < TRIES && miss(best) > 0; n++) {
      const next = o.make(`${date}/${n}`);
      if (miss(next) < miss(best)) best = next;
    }
    return { ...best, date, number: puzzleNumber(date) };
  }

  return async (date) => {
    if (date < FIRST_DAY) return null;
    const found = known.get(date);
    if (found) return found;
    let puzzle = (await o.store.day(date)) ?? published.get(date);
    if (!puzzle) {
      const made = await invent(date);
      await o.store.keepDay(made);
      // Somebody else may have been a moment earlier. Theirs counts.
      puzzle = (await o.store.day(date)) ?? made;
    }
    known.set(date, puzzle);
    return puzzle;
  };
}
