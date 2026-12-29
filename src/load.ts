import { decode } from "./rules/codec.ts";
import type { DailyPuzzle } from "./rules/types.ts";

/** The puzzle for a date, or null when it is missing, damaged or unreachable. */
export async function loadPuzzle(date: string, doFetch: typeof fetch = fetch): Promise<DailyPuzzle | null> {
  try {
    const res = await doFetch(`puzzles/${date}.json`, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return null;
    const puzzle = decode(await res.text());
    return puzzle.date === date ? puzzle : null;
  } catch {
    return null;
  }
}
