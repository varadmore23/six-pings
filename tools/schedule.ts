import { FIRST_DAY, addDays, daysBetween, puzzleNumber } from "../src/rules/day.ts";
import type { City, DailyPuzzle, Puzzle } from "../src/rules/types.ts";
import { rejectReasons } from "./checks.ts";

/** An answer may not come back within this many days. */
export const REPEAT_DAYS = 60;
const DAYS_READY = 30;

type Used = Pick<DailyPuzzle, "answer" | "date">;

const lastUse = (answer: string, used: Used[]): string =>
  used.filter((u) => u.answer === answer).reduce((latest, u) => (u.date > latest ? u.date : latest), "");

export function eligible(pool: Puzzle[], monday: string, used: Used[], repeatDays: number): Puzzle[] {
  return pool.filter((p) => {
    const last = lastUse(p.answer, used);
    return last === "" || daysBetween(last, monday) >= repeatDays;
  });
}

/** Seven puzzles from Monday to Sunday, easiest first. Throws when the pool cannot fill the week. */
export function planWeek(pool: Puzzle[], monday: string, used: Used[], repeatDays: number): DailyPuzzle[] {
  const ready = eligible(pool, monday, used, repeatDays);
  if (ready.length < 7) throw new Error(`Only ${ready.length} puzzles can be used in the week of ${monday}, need 7`);
  return ready
    .sort((a, b) => lastUse(a.answer, used).localeCompare(lastUse(b.answer, used)))
    .slice(0, 7)
    .sort((a, b) => b.successRate - a.successRate)
    .map((p, i) => {
      const date = addDays(monday, i);
      return { ...p, date, number: puzzleNumber(date) };
    });
}

function mondayOf(date: string): string {
  const past = daysBetween(FIRST_DAY, date);
  return addDays(FIRST_DAY, Math.floor(past / 7) * 7);
}

/** Start of the first week that still needs puzzles. */
export function nextMonday(published: Used[], today: string): string {
  const last = published.reduce((latest, p) => (p.date > latest ? p.date : latest), "");
  const starts = [FIRST_DAY, mondayOf(today), last && addDays(last, 1)];
  return starts.reduce((a, b) => (a > b ? a : b));
}

export interface Plan {
  days: DailyPuzzle[];
  /** Why the plan ends before 30 days are ready, or null when it does not. */
  short: string | null;
}

/** Whole weeks to add so that 30 days are ready. Stops at the first week the pool cannot fill. */
export function planAhead(pool: Puzzle[], published: Used[], today: string, repeatDays: number): Plan {
  let monday = nextMonday(published, today);
  const days: DailyPuzzle[] = [];
  while (addDays(monday, -1) < addDays(today, DAYS_READY)) {
    try {
      days.push(...planWeek(pool, monday, [...published, ...days], repeatDays));
    } catch (e) {
      return { days, short: (e as Error).message };
    }
    monday = addDays(monday, 7);
  }
  return { days, short: null };
}

/** Everything wrong with the published files. An empty list means they are safe to release. Days missed before today are past mending. */
export function problems(list: DailyPuzzle[], cities: City[], repeatDays: number, today: string, unfair = rejectReasons): string[] {
  const found: string[] = [];
  const known = new Set(cities.map((c) => c.id));
  const days = [...list].sort((a, b) => a.date.localeCompare(b.date));
  days.forEach((p, i) => {
    const before = days[i - 1];
    if (before) {
      for (let d = addDays(before.date, 1); d < p.date; d = addDays(d, 1)) if (d >= today) found.push(`${d}: missing`);
      if (before.date === p.date) found.push(`${p.date}: published twice`);
    }
    if (p.number !== puzzleNumber(p.date)) found.push(`${p.date}: number is ${p.number}, should be ${puzzleNumber(p.date)}`);
    const last = lastUse(p.answer, days.slice(0, i));
    if (last && daysBetween(last, p.date) < repeatDays) found.push(`${p.date}: repeats ${p.answer} from ${last}`);
    for (const id of Object.keys(p.pings)) if (!known.has(id)) found.push(`${p.date}: ${id} is not on the map`);
    for (const reason of unfair({ cities, pings: p.pings, answer: p.answer, server: p.server })) found.push(`${p.date}: ${reason}`);
  });
  return found;
}
