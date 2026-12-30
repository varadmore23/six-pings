import { describe, expect, test } from "vitest";
import { limited } from "../server/limits.ts";
import type { Store } from "../server/store.ts";
import { stores } from "./stores.ts";

async function start(makeStore: () => Promise<Store>) {
  const clock = { now: new Date("2027-01-04T12:00:00Z") };
  let answered = 0;
  const store = await makeStore();
  // A host runs several copies of the server when it is busy. They share only the store.
  const copies = [1, 2].map(() => limited(async () => (answered++, Response.json({})), { store, secret: "s", now: () => clock.now }));
  const send = (method: string, path: string, ip = "203.0.113.5", copy = 0) =>
    copies[copy]!(new Request(`https://x.test/api/${path}`, { method, headers: { "x-real-ip": ip } }));
  const many = async (n: number, method: string, path: string, ip?: string, copy?: number) => {
    let last = 0;
    for (let i = 0; i < n; i++) last = (await send(method, path, ip, copy)).status;
    return last;
  };
  const wait = (minutes: number) => { clock.now = new Date(clock.now.getTime() + minutes * 60_000); };
  return { send, many, wait, store, answered: () => answered };
}

// Thousands of requests: these test the numbers, not the store.
const inMemory = stores[0]![1];
test("an hour of fast unlimited play is never stopped", async () => {
  const { many, wait } = await start(inMemory);
  for (let puzzle = 0; puzzle < 120; puzzle++) {
    expect(await many(1, "POST", "rounds")).toBe(200);
    expect(await many(6, "POST", "rounds/x/pings")).toBe(200);
    expect(await many(1, "GET", "me")).toBe(200);
    wait(0.5);
  }
});

test("a slow script cannot fill the database all day", async () => {
  const { many, wait } = await start(inMemory);
  let ok = 0;
  for (let i = 0; i < 59; i++, wait(1)) for (let n = 0; n < 100; n++) if ((await many(1, "POST", "rounds")) === 200) ok++;
  expect(ok).toBe(1500);
});

describe.each(stores)("limits, counted in %s", (_, makeStore) => {
test("a flood is refused before it reaches the game, and says when to come back", async () => {
  const { many, send, answered } = await start(makeStore);
  expect(await many(200, "GET", "boards/day")).toBe(200);
  const res = await send("GET", "boards/day");
  expect(res.status).toBe(429);
  expect(await res.json()).toEqual({ error: "too-fast" });
  expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
  expect(Number(res.headers.get("retry-after"))).toBeLessThanOrEqual(60);
  expect(answered()).toBe(200);
});

test("every answer says how many calls of its kind are left", async () => {
  const { send } = await start(makeStore);
  expect((await send("GET", "me")).headers.get("ratelimit-remaining")).toBe("199");
  expect((await send("GET", "me")).headers.get("ratelimit-remaining")).toBe("198");
  expect((await send("PUT", "me")).headers.get("ratelimit-remaining")).toBe("19");
});

test("the wait ends, and nobody else has to wait", async () => {
  const { many, wait } = await start(makeStore);
  expect(await many(300, "GET", "me")).toBe(429);
  expect(await many(1, "GET", "me", "198.51.100.7")).toBe(200);
  wait(1.01);
  expect(await many(1, "GET", "me")).toBe(200);
});

test("names cannot be collected in bulk", async () => {
  const { many, wait } = await start(makeStore);
  expect(await many(20, "PUT", "me")).toBe(200);
  expect(await many(1, "PUT", "me")).toBe(429);
  expect(await many(1, "POST", "rounds")).toBe(200);
  wait(61);
  expect(await many(1, "PUT", "me")).toBe(200);
});

test("old-style addresses in their new-style clothes are still told apart", async () => {
  const { many } = await start(makeStore);
  expect(await many(201, "GET", "me", "::ffff:203.0.113.5")).toBe(429);
  expect(await many(1, "GET", "me", "::ffff:198.51.100.7")).toBe(200);
});

test("one home counts as one, whichever of its many new-style addresses it uses", async () => {
  const { many } = await start(makeStore);
  expect(await many(200, "GET", "me", "2001:db8:1:2::1")).toBe(200);
  expect(await many(1, "GET", "me", "2001:db8:1:2:aaaa:bbbb:cccc:dddd")).toBe(429);
  expect(await many(1, "GET", "me", "2001:db8:1:3::1")).toBe(200);
});

test("names are counted together, however many copies of the server there are", async () => {
  const { many } = await start(makeStore);
  expect(await many(10, "PUT", "me", undefined, 0)).toBe(200);
  expect(await many(10, "PUT", "me", undefined, 1)).toBe(200);
  expect(await many(1, "PUT", "me", undefined, 0)).toBe(429);
  expect(await many(1, "PUT", "me", undefined, 1)).toBe(429);
});

test("no address is kept in a form that can be read, and old counts are cleared", async () => {
  const { many, wait, store } = await start(makeStore);
  const keys: string[] = [];
  const tally = store.tally.bind(store);
  store.tally = (key, until, now) => (keys.push(key), tally(key, until, now));
  await many(1, "POST", "rounds");
  expect(keys).toHaveLength(1);
  expect(keys[0]).not.toContain("203");
  expect(await tally(keys[0]!, new Date("2027-01-04T13:00:00Z"), new Date("2027-01-04T12:30:00Z"))).toBe(2);
  wait(90);
  await many(1, "POST", "rounds");
  expect(await tally(keys[0]!, new Date("2027-01-04T13:00:00Z"), new Date("2027-01-04T12:30:00Z"))).toBe(1);
});

test("when the counts cannot be reached, the game answers for itself", async () => {
  const { many, store } = await start(makeStore);
  store.tally = async () => { throw new Error("down"); };
  expect(await many(1, "POST", "rounds")).toBe(200);
});
});
