import { expect, test } from "vitest";
import { limited } from "../server/limits.ts";

function start() {
  const clock = { now: new Date("2027-01-04T12:00:00Z") };
  let answered = 0;
  const api = limited(async () => (answered++, Response.json({})), () => clock.now);
  const send = (method: string, path: string, ip = "203.0.113.5") =>
    api(new Request(`https://x.test/api/${path}`, { method, headers: { "x-real-ip": ip } }));
  const many = async (n: number, method: string, path: string, ip?: string) => {
    let last = 0;
    for (let i = 0; i < n; i++) last = (await send(method, path, ip)).status;
    return last;
  };
  const wait = (minutes: number) => { clock.now = new Date(clock.now.getTime() + minutes * 60_000); };
  return { send, many, wait, answered: () => answered };
}

test("an hour of fast unlimited play is never stopped", async () => {
  const { many, wait } = start();
  for (let puzzle = 0; puzzle < 120; puzzle++) {
    expect(await many(1, "POST", "rounds")).toBe(200);
    expect(await many(6, "POST", "rounds/x/pings")).toBe(200);
    expect(await many(1, "GET", "me")).toBe(200);
    wait(0.5);
  }
});

test("a flood is refused before it reaches the game, and says when to come back", async () => {
  const { many, send, answered } = start();
  expect(await many(200, "GET", "boards/day")).toBe(200);
  const res = await send("GET", "boards/day");
  expect(res.status).toBe(429);
  expect(await res.json()).toEqual({ error: "too-fast" });
  expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
  expect(Number(res.headers.get("retry-after"))).toBeLessThanOrEqual(60);
  expect(answered()).toBe(200);
});

test("every answer says how many calls are left this minute", async () => {
  const { send } = start();
  expect((await send("GET", "me")).headers.get("ratelimit-remaining")).toBe("199");
  expect((await send("GET", "me")).headers.get("ratelimit-remaining")).toBe("198");
});

test("the wait ends, and nobody else has to wait", async () => {
  const { many, wait } = start();
  expect(await many(300, "GET", "me")).toBe(429);
  expect(await many(1, "GET", "me", "198.51.100.7")).toBe(200);
  wait(1.01);
  expect(await many(1, "GET", "me")).toBe(200);
});

test("a slow script cannot fill the database all day", async () => {
  const { many, wait } = start();
  let ok = 0;
  for (let i = 0; i < 59; i++, wait(1)) for (let n = 0; n < 100; n++) if ((await many(1, "POST", "rounds")) === 200) ok++;
  expect(ok).toBe(1500);
});

test("names cannot be collected in bulk", async () => {
  const { many, wait } = start();
  expect(await many(20, "PUT", "me")).toBe(200);
  expect(await many(1, "PUT", "me")).toBe(429);
  expect(await many(1, "POST", "rounds")).toBe(200);
  wait(61);
  expect(await many(1, "PUT", "me")).toBe(200);
});

test("old-style addresses in their new-style clothes are still told apart", async () => {
  const { many } = start();
  expect(await many(201, "GET", "me", "::ffff:203.0.113.5")).toBe(429);
  expect(await many(1, "GET", "me", "::ffff:198.51.100.7")).toBe(200);
});

test("one home counts as one, whichever of its many new-style addresses it uses", async () => {
  const { many } = start();
  expect(await many(200, "GET", "me", "2001:db8:1:2::1")).toBe(200);
  expect(await many(1, "GET", "me", "2001:db8:1:2:aaaa:bbbb:cccc:dddd")).toBe(429);
  expect(await many(1, "GET", "me", "2001:db8:1:3::1")).toBe(200);
});
