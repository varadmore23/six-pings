import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, test } from "vitest";
import { shelf } from "../server/puzzles.ts";
import { toNode } from "../server/node.ts";
import { fixture, puzzleFrom } from "./helpers.ts";

const f = fixture("santiago");
const ids = f.cities.map((c) => c.id);
const pool = ids.slice(0, 30).map((answer) => puzzleFrom(f, { answer }));
const on = (date: string, answer: string) => ({ ...puzzleFrom(f, { answer }), date, number: 1 });

describe("which puzzles are played where", () => {
  const published = [on("2027-01-01", ids[0]!), on("2027-01-09", ids[1]!), on("2027-01-17", ids[2]!), on("2027-01-18", ids[3]!)];
  const s = shelf(published, pool, () => new Date("2027-01-10T12:00:00Z"));
  test("a date finds its own puzzle", () => {
    expect(s.daily("2027-01-09")!.answer).toBe(ids[1]);
    expect(s.daily("2027-01-10")).toBeNull();
  });
  test("unlimited play leaves out the puzzles from yesterday to next week", () => {
    expect(s.free().map((p) => p.answer)).toEqual([ids[0], ...ids.slice(3, 30)]);
  });
  test("while there are few puzzles it leaves out only those being played today", () => {
    const small = shelf(published, pool.slice(1, 5), () => new Date("2027-01-10T12:00:00Z"));
    expect(small.free().map((p) => p.answer)).toEqual([ids[2], ids[3], ids[4]]);
  });
});

test("runs on a plain Node server, with the body, headers and status intact", async () => {
  const server = createServer(toNode(async (req) =>
    Response.json({ method: req.method, path: new URL(req.url).pathname, auth: req.headers.get("authorization"), body: await req.text() }, { status: 409 })));
  await new Promise<void>((done) => server.listen(0, done));
  const url = `http://localhost:${(server.address() as AddressInfo).port}/api/rounds/x/pings`;
  const res = await fetch(url, { method: "POST", headers: { authorization: "Bearer k" }, body: "héllo" });
  expect(res.status).toBe(409);
  expect(await res.json()).toEqual({ method: "POST", path: "/api/rounds/x/pings", auth: "Bearer k", body: "héllo" });
  server.close();
});
