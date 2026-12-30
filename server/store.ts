import type { DailyPuzzle, Game } from "../src/rules/types.ts";

export interface Shot {
  city: string;
  ms: number;
}

export interface StoredRound {
  /** The date of a daily puzzle, or a random id. */
  id: string;
  /** Null for an unlimited puzzle. */
  day: string | null;
  answer: string;
  used: Shot[];
  status: Game["status"];
  /** Unlimited: wins in a row, counting this round once it is won. */
  run: number;
}

export interface Row {
  player: string;
  name: string;
  rank: number;
  score: number;
  ms: number | null;
}

export type Ask =
  | { board: "day"; day: string }
  /** Both days count. */
  | { board: "week"; from: string; to: string }
  | { board: "run" };

/** Where players and their games are kept. `player` is always a hash, never the player's own key. */
export interface Store {
  name(player: string): Promise<string | null>;
  /** False when another player has a name that folds to the same letters. */
  setName(player: string, name: string, folded: string): Promise<boolean>;
  forget(player: string): Promise<void>;
  round(player: string, id: string): Promise<StoredRound | null>;
  /** The unlimited round still being played. */
  openRound(player: string): Promise<StoredRound | null>;
  /** False when it exists already, or when another unlimited round is open. */
  create(player: string, round: StoredRound): Promise<boolean>;
  /** False when the stored round no longer has `before` pings. */
  save(player: string, round: StoredRound, before: number): Promise<boolean>;
  drop(player: string, id: string): Promise<void>;
  days(player: string): Promise<{ day: string; status: Game["status"]; pings: number }[]>;
  /** Finished unlimited rounds, oldest first. */
  runs(player: string): Promise<{ answer: string; run: number }[]>;
  /** The invented puzzle kept for a day. */
  day(date: string): Promise<DailyPuzzle | null>;
  /** Keeps it, unless that day has one already. */
  keepDay(puzzle: DailyPuzzle): Promise<void>;
  /** Answers of the kept days between two dates, both included. */
  dayAnswers(from: string, to: string): Promise<string[]>;
  /** Adds one to a count that ends at `until`, and gives the new total. Clears the counts that have ended by `now`. */
  tally(key: string, until: Date, now: Date): Promise<number>;
  /** Named players only: the best `limit` rows, and the asking player's own row. */
  board(ask: Ask, limit: number, player: string | null): Promise<Row[]>;
}

export const totalMs = (used: Shot[]): number => Math.round(used.reduce((sum, u) => sum + u.ms, 0));
/** Six points for a win in one ping, down to one point for a win in six. */
export const POINTS_FROM = 7;
