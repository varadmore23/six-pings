import { distanceKm } from "../src/rules/geo.ts";
import type { City, LatLon, Pings } from "../src/rules/types.ts";

const API = "https://api.globalping.io/v1";
const TRIES = 3;
const POLL_MS = 1000;
const POLL_LIMIT = 60;
/** A result counts for a city only if the measuring point is really there. */
const SAME_PLACE_KM = 100;

export interface Probe extends LatLon {
  city: string;
  country: string;
}

interface Result {
  probe: { latitude: number; longitude: number };
  result: { stats?: { min: number | null } };
}

export interface Globalping {
  probes(): Promise<Probe[]>;
  /** Fastest of three packets from each city. Null when a city stayed silent twice. */
  measure(target: string, cities: City[]): Promise<Pings>;
}

export function createGlobalping(o: {
  token?: string;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
} = {}): Globalping {
  const doFetch = o.fetch ?? fetch;
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));
  const batch = o.token ? 500 : 50;
  const headers: Record<string, string> = { "content-type": "application/json", "user-agent": "six-pings-puzzle-maker" };
  if (o.token) headers.authorization = `Bearer ${o.token}`;

  /** Retries network and server errors. Other statuses are returned for the caller to judge. */
  async function request(path: string, init: RequestInit = {}): Promise<Response> {
    let problem = "";
    for (let i = 0; i < TRIES; i++) {
      if (i > 0) await sleep(2000 * i);
      try {
        const res = await doFetch(API + path, { ...init, headers, signal: AbortSignal.timeout(30_000) });
        if (res.status < 500) return res;
        problem = `status ${res.status}`;
      } catch (e) {
        problem = e instanceof Error ? e.name : "network error";
      }
    }
    throw new Error(`Globalping ${path} failed ${TRIES} times: ${problem}`);
  }

  async function get<T>(path: string): Promise<T> {
    const res = await request(path);
    if (!res.ok) throw new Error(`Globalping ${path}: status ${res.status}`);
    return res.json() as Promise<T>;
  }

  /** Waits until the hourly allowance covers the whole batch, so a batch is never sent in part. */
  async function waitForAllowance(tests: number, refused: boolean): Promise<void> {
    for (let first = true; ; first = false) {
      const { rateLimit } = await get<{ rateLimit: { measurements: { create: { remaining: number; reset: number } } } }>("/limits");
      const { remaining, reset } = rateLimit.measurements.create;
      if (remaining >= tests && !(refused && first)) return;
      await sleep((Math.max(reset, 1) + 1) * 1000);
    }
  }

  async function run(target: string, cities: City[]): Promise<Result[]> {
    const body = JSON.stringify({
      type: "ping",
      target,
      locations: cities.map((c) => ({ city: c.name, country: c.country, limit: 1 })),
      measurementOptions: { packets: 3 },
    });
    let refused = false;
    for (let i = 0; i < TRIES; i++) {
      await waitForAllowance(cities.length, refused);
      const res = await request("/measurements", { method: "POST", body });
      if (res.status === 422) return []; // no measuring point online in any of these cities
      if (res.status === 429) {
        refused = true;
        continue;
      }
      if (!res.ok) throw new Error(`Globalping refused the measurement: status ${res.status}`);
      const { id } = (await res.json()) as { id: string };
      for (let p = 0; p < POLL_LIMIT; p++) {
        await sleep(POLL_MS);
        const m = await get<{ status: string; results: Result[] }>(`/measurements/${id}`);
        if (m.status !== "in-progress") return m.results;
      }
      throw new Error("Globalping measurement did not finish within 60 s");
    }
    throw new Error("Globalping kept refusing: hourly limit");
  }

  /** Matched by place, not by order: an offline city returns no result, which would shift the rest. */
  async function pingAll(target: string, cities: City[], into: Pings): Promise<void> {
    for (let i = 0; i < cities.length; i += batch) {
      const part = cities.slice(i, i + batch);
      for (const r of await run(target, part)) {
        const at = { lat: r.probe.latitude, lon: r.probe.longitude };
        const city = part.find((c) => distanceKm(c, at) <= SAME_PLACE_KM);
        const ms = r.result.stats?.min;
        if (city && typeof ms === "number") into[city.id] = ms;
      }
    }
  }

  return {
    async probes() {
      const list = await get<{ location: { city: string; country: string; latitude: number; longitude: number } }[]>("/probes");
      return list.map(({ location: l }) => ({ city: l.city, country: l.country, lat: l.latitude, lon: l.longitude }));
    },
    async measure(target, cities) {
      const pings: Pings = Object.fromEntries(cities.map((c) => [c.id, null]));
      await pingAll(target, cities, pings);
      const silent = cities.filter((c) => pings[c.id] === null);
      if (silent.length > 0) await pingAll(target, silent, pings);
      return pings;
    },
  };
}
