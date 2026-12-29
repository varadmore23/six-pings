import { distanceKm, hardKm } from "../src/rules/geo.ts";
import { MIN_SUCCESS, successRate } from "../src/rules/solver.ts";
import type { City, LatLon, Pings } from "../src/rules/types.ts";

/** Slack for city-level locations when checking against the speed of light. */
const SLACK_KM = 100;
export const ANSWER_MAX_MS = 10;
/** Ten silent cities, or more on a large map. */
const maxMissing = (cities: number): number => Math.max(10, Math.floor(cities * 0.1));
const NEAR_KM = 1500;
/** The answer's neighbourhood needs most of its cities. */
const MAX_NEAR_MISSING = 0.25;

/** Every reason this puzzle would be unfair. An empty list means it is fair. */
export function rejectReasons(x: { cities: City[]; pings: Pings; answer: string; server: LatLon }): string[] {
  const { cities, pings, answer, server } = x;
  const home = cities.find((c) => c.id === answer);
  if (!home) return ["unknown-answer"];
  const heard = cities.flatMap((city) => {
    const ms = pings[city.id];
    return ms == null ? [] : [{ city, ms }];
  });
  const silent = cities.filter((c) => pings[c.id] == null);
  const answerMs = pings[answer] ?? Infinity;

  const reasons: string[] = [];
  const check = (bad: boolean, reason: string) => bad && reasons.push(reason);
  check(heard.some((h) => distanceKm(h.city, server) > hardKm(h.ms) + SLACK_KM), "faster-than-light");
  check(answerMs >= ANSWER_MAX_MS, "answer-slow");
  check(heard.some((h) => h.city.id !== answer && h.ms <= answerMs), "answer-not-fastest");
  check(heard.some((h) => distanceKm(h.city, home) > hardKm(h.ms)), "answer-hidden");
  check(silent.length > maxMissing(cities.length), "too-many-missing");
  const near = cities.filter((c) => c !== home && distanceKm(c, home) <= NEAR_KM);
  check(near.filter((c) => silent.includes(c)).length > near.length * MAX_NEAR_MISSING, "missing-near-answer");
  check(successRate(cities, pings, answer) < MIN_SUCCESS, "too-hard");
  return reasons;
}
