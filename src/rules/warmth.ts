import { band } from "./share.ts";

export type Heat = "freezing" | "lukewarm" | "hot" | "burning" | "found";

export interface Warmth {
  heat: Heat;
  word: string;
  /** The square used in share text. */
  square: string;
}

const BY_SQUARE: Record<string, Omit<Warmth, "square">> = {
  "🟦": { heat: "freezing", word: "Freezing" },
  "🟨": { heat: "lukewarm", word: "Lukewarm" },
  "🟧": { heat: "hot", word: "Hot" },
  "🟥": { heat: "burning", word: "Burning" },
  "🟩": { heat: "found", word: "Found it!" },
};

export function warmth(ms: number, found: boolean): Warmth {
  const square = band(ms, found);
  return { ...BY_SQUARE[square]!, square };
}

const RANKS = ["Unbelievable", "Mastermind", "Brilliant", "Sharp", "Solid", "By a whisker"];

export const rankFor = (pings: number): string => RANKS[pings - 1] ?? RANKS.at(-1)!;
