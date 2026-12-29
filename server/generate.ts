import { rejectReasons } from "../src/rules/checks.ts";
import { distanceKm, hardKm } from "../src/rules/geo.ts";
import { difficultyOf, successRate } from "../src/rules/solver.ts";
import type { City, LatLon, Pings, Puzzle } from "../src/rules/types.ts";

/** One real measurement: a server, and how long every city took to reach it. */
export interface Measured {
  at: LatLon;
  pings: Pings;
}

/** What distance alone predicts, fitted to 2,273 real pings on 29 December 2026. */
const plainMs = (km: number): number => 4 + km / 54;
/** Below this, distance says little about time. */
const LOCAL_KM = 150;
/** Neighbours this close share most of their lines. */
const CITY_KM = 150;
/** Servers this close are reached over much the same lines. */
const SERVER_KM = 1500;
/** Weight of "nothing special here" beside what was measured. */
const DOUBT = 0.1;
/** Two servers closer than this are the same place, so one says nothing new about how wrong a prediction can be. */
const SAME_KM = 300;
/** Light in a cable covers 100 km and back per ms. Real lines never came closer to that than this. */
const BEST_KM_PER_MS = 88;
/** The invented server stands this close to its city. */
const NEAR_KM = 60;
/** Cities with this many neighbours are picked less often, so that Europe does not win every time. */
const CROWD_KM = 1000;
const TRIES = 400;

/** The same numbers every time for the same text. */
function randomFrom(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shift(from: LatLon, km: number, turn: number): LatLon {
  const lat = from.lat + (Math.cos(turn) * km) / 111.2;
  const lon = from.lon + (Math.sin(turn) * km) / (111.2 * Math.cos((from.lat * Math.PI) / 180));
  return { lat, lon: ((lon + 540) % 360) - 180 };
}

/**
 * Learns from real measurements how much slower or faster than plain distance each pair of places is, then invents
 * servers. Every new measurement makes it better. The same seed always gives the same puzzle.
 */
export function createGenerator(cities: City[], measured: Measured[]): (seed: string) => Puzzle {
  const between = cities.map((a) => cities.map((b) => distanceKm(a, b)));

  /** For each real server and city: the log of real time over plain time, or null when there is none to trust. */
  const detours = measured.map(({ at, pings }) =>
    cities.map((c) => {
      const ms = pings[c.id];
      const km = distanceKm(c, at);
      return ms == null || km < LOCAL_KM || km > hardKm(ms) ? null : Math.log(ms / plainMs(km));
    }));
  /** The same, evened out over neighbouring cities, which also fills in the silent ones. */
  const even = detours.map((row) =>
    cities.map((_, i) => {
      let weight = 0.02;
      let sum = 0;
      row.forEach((d, j) => {
        if (d === null) return;
        const w = Math.exp(-between[i]![j]! / CITY_KM);
        weight += w;
        sum += w * d;
      });
      return sum / weight;
    }));
  /** The expected detour from every city to a place, learned from the real servers around it. */
  function expected(place: LatLon, fromKm = 0): number[] {
    const weights = measured.map(({ at }) => {
      const km = distanceKm(at, place);
      return km < fromKm ? 0 : Math.exp(-km / SERVER_KM);
    });
    const total = weights.reduce((a, b) => a + b, DOUBT);
    return cities.map((_, i) => even.reduce((sum, row, k) => sum + weights[k]! * row[i]!, 0) / total);
  }
  /** What the prediction missed for each real server, had it not been measured. Invented servers borrow these quirks. */
  const quirks = measured.map(({ at }, k) => {
    const guess = expected(at, SAME_KM);
    return cities.map((_, i) => (detours[k]![i] === null ? 0 : detours[k]![i]! - guess[i]!));
  });

  const chances = cities.map((_, i) => 1 / between[i]!.filter((km) => km < CROWD_KM).length);
  const allChances = chances.reduce((a, b) => a + b, 0);
  function pick(random: () => number): City {
    let at = random() * allChances;
    return cities.find((_, i) => (at -= chances[i]!) < 0) ?? cities[0]!;
  }

  return (seed) => {
    for (let n = 0; n < TRIES; n++) {
      const random = randomFrom(`${seed}/${n}`);
      const home = pick(random);
      const place = shift(home, random() * NEAR_KM, random() * 2 * Math.PI);
      const detour = expected(place);
      const quirk = quirks[Math.floor(random() * quirks.length)];
      const pings: Pings = Object.fromEntries(cities.map((c, i) => {
        const km = distanceKm(c, place);
        const wobble = 0.98 + random() * 0.04;
        const ms = c === home ? 0.6 + km / 40 + random() * 3 : plainMs(km) * Math.exp(detour[i]! + (quirk?.[i] ?? 0)) * wobble;
        return [c.id, Math.round(Math.max(ms, km / BEST_KM_PER_MS) * 1000) / 1000];
      }));
      const server = { ...place, city: home.name, company: "" };
      if (rejectReasons({ cities, pings, answer: home.id, server }).length > 0) continue;
      const rate = successRate(cities, pings, home.id);
      return { v: 1, answer: home.id, pings, server, successRate: rate, difficulty: difficultyOf(rate), measuredAt: "", simulated: true };
    }
    throw new Error(`No fair puzzle for ${seed}`);
  };
}
