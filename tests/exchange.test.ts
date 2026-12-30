import { describe, expect, test } from "vitest";
import { createExchange } from "../src/exchange.ts";

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe("talking to the server", () => {
  test("sends the player's key and the city", async () => {
    const seen: [string, RequestInit][] = [];
    const x = createExchange("k".repeat(20), (async (url: string, init: RequestInit) => (seen.push([url, init]), reply({ id: "r" }))) as typeof fetch);
    await x.ping("2027-01-04", "lima-pe");
    expect(seen[0]![0]).toBe("api/rounds/2027-01-04/pings");
    expect(new Headers(seen[0]![1].headers).get("authorization")).toBe(`Bearer ${"k".repeat(20)}`);
    expect(seen[0]![1].body).toBe('{"city":"lima-pe"}');
  });
  test("tries once more when the connection drops, because a repeated ping costs nothing", async () => {
    let n = 0;
    const x = createExchange("k", (async () => { if (++n === 1) throw new TypeError("network"); return reply({ id: "r" }); }) as typeof fetch);
    expect(await x.ping("a", "b")).toEqual({ id: "r" });
    expect(n).toBe(2);
  });
  test("says what went wrong", async () => {
    const failing = (r: () => Response) => createExchange("k", (async () => r()) as typeof fetch).rename("Ada", "2027-01-04");
    await expect(failing(() => reply({ error: "name-taken" }, 409))).rejects.toThrow("name-taken");
    await expect(failing(() => new Response("<html>", { status: 502 }))).rejects.toThrow("offline");
    await expect(failing(() => new Response("<html>"))).rejects.toThrow("offline");
  });
  test("does not ask again when told to slow down, whether by the game or by the firewall in front of it", async () => {
    for (const body of ['{"error":"too-fast"}', "<html>"]) {
      let n = 0;
      const x = createExchange("k", (async () => (n++, new Response(body, { status: 429 }))) as typeof fetch);
      await expect(x.next()).rejects.toThrow("too-fast");
      expect(n).toBe(1);
    }
  });
});
