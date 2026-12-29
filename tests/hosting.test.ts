import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "vitest";
import { toNode } from "../server/node.ts";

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
