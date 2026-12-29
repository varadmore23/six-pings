export interface LatLon {
  lat: number;
  lon: number;
}

export interface City extends LatLon {
  /** Lower-case ASCII, e.g. "sao-paulo-br". */
  id: string;
  name: string;
  /** Two-letter country code. */
  country: string;
}

export type Difficulty = 1 | 2 | 3 | 4 | 5;

/** Fastest round trip in milliseconds from each city; null means no answer that day. */
export type Pings = Record<string, number | null>;

export interface Puzzle {
  v: 1;
  /** Id of the map city nearest to the hidden server. */
  answer: string;
  pings: Pings;
  server: LatLon & { city: string; company: string };
  /** How often the simulated careful player solves it within six pings, 0 to 1. */
  successRate: number;
  difficulty: Difficulty;
  measuredAt: string;
  /** True for an invented server, with times modelled on real pings. */
  simulated?: boolean;
}

export interface DailyPuzzle extends Puzzle {
  number: number;
  /** "YYYY-MM-DD" */
  date: string;
}

export interface Game {
  used: string[];
  status: "playing" | "won" | "lost";
}

export interface UsedPing {
  city: City;
  ms: number;
}
