import type { City, Pings, Puzzle } from "../src/rules/types.ts";
import { difficultyOf, successRate } from "../src/rules/solver.ts";
import type { Anchor } from "./anchors.ts";
import { ANSWER_MAX_MS, rejectReasons } from "./checks.ts";

export interface BakeDeps {
  measure(target: string, cities: City[]): Promise<Pings>;
  cities: City[];
  /** "YYYY-MM-DD" */
  today: string;
}

export interface Attempt {
  answer: string;
  anchor: string;
  outcome: "accepted" | "rejected" | "error";
  reasons: string[];
  successRate: number | null;
}

const ANCHORS_PER_CITY = 3;
const ERRORS_IN_A_ROW = 3;
/** Faults of one anchor. Anything else is about the place, so another anchor there would not help. */
const ANCHOR_FAULTS = new Set(["answer-slow", "answer-not-fastest", "answer-hidden", "faster-than-light"]);

type Baked = { puzzle: Puzzle } | { rejected: string[]; successRate?: number };

export async function bakeOne(anchor: Anchor, answer: City, d: BakeDeps): Promise<Baked> {
  // One cheap test first: most unusable anchors fail here instead of costing a whole map.
  const first = await d.measure(anchor.fqdn, [answer]);
  if ((first[answer.id] ?? Infinity) >= ANSWER_MAX_MS) return { rejected: ["answer-slow"] };

  const pings = { ...(await d.measure(anchor.fqdn, d.cities.filter((c) => c.id !== answer.id))), ...first };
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
