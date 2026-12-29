import type { City, Pings, Puzzle } from "../src/rules/types.ts";
import { distanceKm, hardKm } from "../src/rules/geo.ts";
import { difficultyOf, successRate } from "../src/rules/solver.ts";
import type { Anchor } from "./anchors.ts";
import { ANSWER_MAX_MS, rejectReasons } from "../src/rules/checks.ts";

export interface BakeDeps {
  measure(target: string, cities: City[]): Promise<Pings>;
  cities: City[];
  /** "YYYY-MM-DD" */
  today: string;
  /** Measurements kept from earlier runs, by anchor. */
  raw?: { get(fqdn: string): Pings | undefined; put(anchor: Anchor, pings: Pings): void };
}

export interface Attempt {
  answer: string;
  anchor: string;
  outcome: "accepted" | "rejected" | "error";
  reasons: string[];
  successRate: number | null;
}

const MAX_MISPLACED = 3;
const ANCHORS_PER_CITY = 3;
const ERRORS_IN_A_ROW = 3;
/** Faults of one anchor. Anything else is about the place, so another anchor there would not help. */
const ANCHOR_FAULTS = new Set(["answer-slow", "answer-not-fastest", "answer-hidden", "faster-than-light"]);

export type Baked = { puzzle: Puzzle } | { rejected: string[]; successRate?: number };

export async function bakeOne(anchor: Anchor, answer: City, d: BakeDeps): Promise<Baked> {
  // One cheap test first: most unusable anchors fail here instead of costing a whole map.
  const pings: Pings = { ...d.raw?.get(anchor.fqdn) };
  const ask = async (cities: City[]) => {
    const missing = cities.filter((c) => !(c.id in pings));
    if (missing.length > 0) Object.assign(pings, await d.measure(anchor.fqdn, missing));
  };
  await ask([answer]);
  if ((pings[answer.id] ?? Infinity) >= ANSWER_MAX_MS) return { rejected: ["answer-slow"] };
  await ask(d.cities);
  d.raw?.put(anchor, pings);
  return judge(anchor, answer, pings, d);
}

/** Makes a puzzle from a finished measurement, or says why it would be unfair. */
export function judge(anchor: Omit<Anchor, "fqdn" | "country">, answer: City, all: Pings, d: Pick<BakeDeps, "cities" | "today">): Baked {
  const pings: Pings = Object.fromEntries(d.cities.map((c) => [c.id, all[c.id] ?? null]));
  // The quick answer city confirms where the server is. So a few impossible replies come from measuring
  // points that are not where they claim to be. Many of them mean the server is somewhere else after all.
  const impossible = d.cities.filter((c) => c.id !== answer.id && pings[c.id] !== null && distanceKm(c, anchor) > hardKm(pings[c.id]!));
  if (impossible.length <= MAX_MISPLACED) for (const c of impossible) pings[c.id] = null;
  const rejected = rejectReasons({ cities: d.cities, pings, answer: answer.id, server: anchor });
  const rate = successRate(d.cities, pings, answer.id);
  if (rejected.length > 0) return rejected.includes("too-hard") ? { rejected, successRate: rate } : { rejected };
  return {
    puzzle: {
      v: 1,
      answer: answer.id,
      pings,
      server: { lat: anchor.lat, lon: anchor.lon, city: anchor.city, company: anchor.company },
      successRate: rate,
      difficulty: difficultyOf(rate),
      measuredAt: d.today,
    },
  };
}

/** Tries up to `count` cities in the order of `anchors`, saving each fair puzzle as soon as it is made. */
export async function runBake(o: BakeDeps & {
  count: number;
  skip: Set<string>;
  anchors: Map<string, Anchor[]>;
  /** Asked before each city; true ends the run early. */
  enough?(): boolean;
  save(p: Puzzle): void;
  report(a: Attempt): void;
}): Promise<void> {
  let errors = 0;
  const todo = [...o.anchors].filter(([id]) => !o.skip.has(id)).slice(0, o.count);
  for (const [id, anchors] of todo) {
    if (o.enough?.()) return;
    const answer = o.cities.find((c) => c.id === id)!;
    for (const anchor of anchors.slice(0, ANCHORS_PER_CITY)) {
      const attempt = { answer: id, anchor: anchor.fqdn };
      let made: Baked;
      try {
        made = await bakeOne(anchor, answer, o);
        errors = 0;
      } catch (e) {
        o.report({ ...attempt, outcome: "error", reasons: [e instanceof Error ? e.message : String(e)], successRate: null });
        if (++errors >= ERRORS_IN_A_ROW) return;
        continue;
      }
      if ("puzzle" in made) {
        o.save(made.puzzle);
        o.report({ ...attempt, outcome: "accepted", reasons: [], successRate: made.puzzle.successRate });
        break;
      }
      o.report({ ...attempt, outcome: "rejected", reasons: made.rejected, successRate: made.successRate ?? null });
      if (!made.rejected.every((r) => ANCHOR_FAULTS.has(r))) break;
    }
  }
}
