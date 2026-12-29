import { readFileSync } from "node:fs";
import type { City, Puzzle } from "../src/rules/types.ts";

export interface Fixture {
  server: { lat: number; lon: number };
  answer: string;
  cities: City[];
  pings: Record<string, number | null>;
}

export function fixture(name: "santiago" | "johannesburg" | "falkenstein"): Fixture {
  return JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8"));
}

export function puzzleFrom(f: Fixture, extra: Partial<Puzzle> = {}): Puzzle {
  return {
    v: 1, answer: f.answer, pings: f.pings,
    server: { ...f.server, city: "Santiago", company: "Example Net" },
    successRate: 1, difficulty: 1, measuredAt: "2026-12-29", ...extra,
  };
}
