import { describe, expect, test } from "vitest";
import { anchorsFor, fetchAnchors, type Anchor } from "../tools/anchors.ts";
import { pickCities } from "../tools/cities.ts";
import { createGlobalping } from "../tools/globalping.ts";
import type { City } from "../src/rules/types.ts";

const cityAt = (i: number): City => ({ id: `c${i}-xx`, name: `C${i}`, country: "XX", lat: (i % 11) * 10 - 50, lon: Math.floor(i / 11) * 20 - 170 });
const cities = (n: number) => Array.from({ length: n }, (_, i) => cityAt(i));
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

/** A stand-in for the Globalping service: keeps its own budget and answers like the real one. */
function service(o: { remaining?: number; silent?: (name: string, attempt: number) => boolean; absent?: string[]; elsewhere?: string[]; stuck?: boolean; post?: (n: number) => Response | null } = {}) {
  const posts: { city: string }[][] = [];
  const slept: number[] = [];
  const headers: (string | null)[] = [];
  const attempts = new Map<string, number>();
  let remaining = o.remaining ?? 10_000;
  const fetch = (async (url: string | URL, init?: RequestInit) => {
    const path = String(url).replace("https://api.globalping.io/v1", "");
    headers.push(new Headers(init?.headers).get("authorization"));
    if (path === "/limits") return json({ rateLimit: { measurements: { create: { remaining, reset: 1200 } } } });
    if (path === "/measurements") {
      const forced = o.post?.(posts.length);
      const locations = JSON.parse(String(init!.body)).locations;
      posts.push(locations);
      if (forced) return forced;
      remaining -= locations.length;
      return json({ id: String(posts.length - 1) }, 202);
    }
    const locations = posts[Number(path.split("/").pop())]!;
    if (o.stuck) return json({ status: "in-progress", results: [] });
    const all = cities(200);
    const results = locations.filter((l) => !o.absent?.includes(l.city)).map((l) => {
      const c = all.find((x) => x.name === l.city)!;
      const attempt = (attempts.get(l.city) ?? 0) + 1;
      attempts.set(l.city, attempt);
      const ok = !o.silent?.(l.city, attempt);
      const lon = o.elsewhere?.includes(l.city) ? c.lon + 90 : c.lon;
      return { probe: { city: l.city, country: "XX", latitude: c.lat, longitude: lon }, result: ok ? { status: "finished", stats: { min: 5 + all.indexOf(c) } } : { status: "failed" } };
    });
    return json({ status: "finished", results });
  }) as typeof globalThis.fetch;
  const sleep = async (ms: number) => { slept.push(ms); if (ms >= 1_000_000) remaining = 10_000; };
  return { posts, slept, headers, fetch, sleep };
}

describe("measuring", () => {
  test("109 cities without a token go out as 50, 50 and 9", async () => {
    const s = service();
    const pings = await createGlobalping(s).measure("host", cities(109));
    expect(s.posts.map((p) => p.length)).toEqual([50, 50, 9]);
    expect(Object.keys(pings)).toHaveLength(109);
    expect(pings["c108-xx"]).toBe(113);
  });
  test("with a token they go out together, and the token is sent", async () => {
    const s = service();
    await createGlobalping({ ...s, token: "s3cret" }).measure("host", cities(109));
    expect(s.posts.map((p) => p.length)).toEqual([109]);
    expect(s.headers).toContain("Bearer s3cret");
  });
  test("a silent city is retried once and can recover", async () => {
    const s = service({ silent: (n, attempt) => n === "C1" && attempt === 1 });
    expect((await createGlobalping(s).measure("host", cities(3)))["c1-xx"]).toBe(6);
    expect(s.posts[1]!.map((l) => l.city)).toEqual(["C1"]);
  });
  test("still silent after the retry means null", async () => {
    const s = service({ silent: (n) => n === "C1" });
    expect((await createGlobalping(s).measure("host", cities(3)))["c1-xx"]).toBeNull();
    expect(s.posts).toHaveLength(2);
  });
  test("a city with no measuring point online does not shift the others", async () => {
    const s = service({ absent: ["C0"] });
    expect(await createGlobalping(s).measure("host", cities(3))).toEqual({ "c0-xx": null, "c1-xx": 6, "c2-xx": 7 });
  });
  test("the service refusing because no point is online means null", async () => {
    const s = service({ post: () => json({ error: { type: "no_probes_found" } }, 422) });
    expect(await createGlobalping(s).measure("host", cities(1))).toEqual({ "c0-xx": null });
  });
  test("a namesake city somewhere else is not trusted", async () => {
    const s = service({ elsewhere: ["C2"] });
    expect((await createGlobalping(s).measure("host", cities(3)))["c2-xx"]).toBeNull();
  });
  test("waits for the hourly limit instead of sending a part", async () => {
    const s = service({ remaining: 20 });
    const pings = await createGlobalping(s).measure("host", cities(30));
    expect(s.slept).toContain(1_201_000);
    expect(Object.values(pings).every((ms) => ms !== null)).toBe(true);
  });
  test("429 waits and tries again", async () => {
    const s = service({ post: (n) => (n === 0 ? json({}, 429) : null) });
    expect((await createGlobalping(s).measure("host", cities(1)))["c0-xx"]).toBe(5);
    expect(s.slept).toContain(1_201_000);
  });
  test("repeated server errors throw, without leaking the token", async () => {
    const s = service({ post: () => json({ error: "s3cret" }, 500) });
    const failure = await createGlobalping({ ...s, token: "s3cret" }).measure("host", cities(1)).catch((e: Error) => e);
    expect(failure).toBeInstanceOf(Error);
    expect(String(failure)).toContain("500");
    expect(String(failure)).not.toContain("s3cret");
    expect(s.posts).toHaveLength(3);
  });
  test("a measurement that never finishes throws after a minute", async () => {
    const s = service({ stuck: true });
    await expect(createGlobalping(s).measure("host", cities(1))).rejects.toThrow(/60 s/);
    expect(s.slept.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(61_000);
  });
});

describe("anchors", () => {
  const raw = (o: object) => ({ fqdn: "a.example", city: "X", country: "XX", company: "Co", ip_v4: "192.0.2.1", is_disabled: false, date_decommissioned: null, geometry: { coordinates: [20, 10] }, ...o });
  test("follows pages, reads lon/lat order, drops unusable ones", async () => {
    const pages: Record<string, unknown> = {
      "https://atlas.ripe.net/api/v2/anchors/?page_size=100": { next: "https://atlas.ripe.net/p2", results: [raw({}), raw({ is_disabled: true }), raw({ ip_v4: null })] },
      "https://atlas.ripe.net/p2": { next: null, results: [raw({ date_decommissioned: "2025-01-01" }), raw({ geometry: null }), raw({ fqdn: "b.example" })] },
    };
    const anchors = await fetchAnchors({ fetch: (async (u: string) => json(pages[u])) as typeof fetch });
    expect(anchors).toEqual([
      { fqdn: "a.example", city: "X", country: "XX", company: "Co", lat: 10, lon: 20 },
      { fqdn: "b.example", city: "X", country: "XX", company: "Co", lat: 10, lon: 20 },
    ]);
  });
  test("belongs to the nearest map city within 150 km, closest first", () => {
    const at = (fqdn: string, lon: number): Anchor => ({ fqdn, city: "", country: "", company: "", lat: 0, lon });
    const map = [{ id: "a", name: "A", country: "X", lat: 0, lon: 0 }, { id: "b", name: "B", country: "X", lat: 0, lon: 10 }];
    const found = anchorsFor(map, [at("far", 2), at("second", 1), at("first", 0.1), at("other", 10)]);
    expect([...found].map(([id, list]) => [id, list.map((x) => x.fqdn)])).toEqual([["a", ["first", "second"]], ["b", ["other"]]]);
  });
});

describe("choosing map cities", () => {
  const probe = (city: string, lon: number) => ({ city, country: "XX", lat: 0, lon });
  test("busiest first, spaced apart, two or more points, plain ids", () => {
    const probes = [probe("Bå Town", 0), probe("Bå Town", 0), probe("Bå Town", 0), probe("Near", 3), probe("Near", 3), probe("Far", 20), probe("Far", 20), probe("Lonely", 60)];
    expect(pickCities(probes, 10, 500)).toEqual([
      { id: "ba-town-xx", name: "Bå Town", country: "XX", lat: 0, lon: 0 },
      { id: "far-xx", name: "Far", country: "XX", lat: 0, lon: 20 },
    ]);
    expect(pickCities(probes, 1, 500)).toHaveLength(1);
  });
  test("a map can grow without moving the cities it has", () => {
    const at = (city: string, lon: number) => ({ city, country: "XX", lat: 0, lon });
    const keep = [{ id: "old-xx", name: "Old", country: "XX", lat: 0, lon: 0 }];
    const probes = [at("Old", 1), at("Old", 1), at("Close", 2), at("Close", 2), at("New", 10), at("New", 10)];
    expect(pickCities(probes, 10, 300, keep).map((c) => [c.id, c.lon])).toEqual([["old-xx", 0], ["new-xx", 10]]);
  });
  test("points scattered across one city count together, placed where most are", () => {
    const at = (lat: number, lon: number) => ({ city: "Berlin", country: "DE", lat, lon });
    const picked = pickCities([at(52.4, 13.07), at(52.52, 13.41), at(52.52, 13.41)], 5, 500);
    expect(picked).toEqual([{ id: "berlin-de", name: "Berlin", country: "DE", lat: 52.52, lon: 13.41 }]);
    expect(pickCities([at(52.4, 13.07), at(52.52, 13.41)], 5, 500)).toHaveLength(1);
  });
  test("namesakes in one country stay separate", () => {
    const at = (lon: number) => ({ city: "Portland", country: "US", lat: 45, lon });
    expect(pickCities([at(-122), at(-70), at(-122)], 5, 500)).toEqual([{ id: "portland-us", name: "Portland", country: "US", lat: 45, lon: -122 }]);
  });
});
