// How much one connection may ask for. The firewall in front stops floods. This also stops slow abuse, such as
// collecting names or filling the database. No address is ever stored, only a hash of it, and that for an hour at most.
import type { Store } from "./store.ts";
import { hash } from "./hash.ts";

interface Rule {
  counts(method: string, path: string): boolean;
  most: number;
  ms: number;
  /** Counted by all copies of the server together. The others are counted by each copy on its own. */
  shared: boolean;
}
const MINUTE = 60_000;
/** Generous enough for a school or an office behind one address. */
const RULES: Rule[] = [
  { counts: () => true, most: 200, ms: MINUTE, shared: false },
  { counts: (method) => method !== "GET", most: 1500, ms: 60 * MINUTE, shared: true },
  { counts: (method, path) => method === "PUT" && path.endsWith("/me"), most: 20, ms: 60 * MINUTE, shared: true },
];
const MANY = 20_000;

/** The caller's address, as the host saw it. A home has 2^64 IPv6 addresses, so those count by their first half. */
function callerOf(req: Request): string {
  const ip = req.headers.get("x-real-ip") ?? "";
  if (!ip.includes(":")) return ip;
  if (ip.includes(".")) return ip.slice(ip.lastIndexOf(":") + 1); // IPv4 written as IPv6
  const [head = "", tail] = ip.split("::");
  const parts = head ? head.split(":") : [];
  const after = tail ? tail.split(":") : [];
  const all = tail === undefined ? parts : [...parts, ...Array<string>(Math.max(0, 8 - parts.length - after.length)).fill("0"), ...after];
  return all.slice(0, 4).join(":");
}

interface LimitDeps {
  store: Pick<Store, "tally">;
  /** Mixed into the hash of an address, so that nobody can work the address out from it. */
  secret: string;
  now(): Date;
}

export function limited(api: (req: Request) => Promise<Response>, { store, secret, now }: LimitDeps): (req: Request) => Promise<Response> {
  const seen = new Map<string, { n: number; until: number }>();
  return async (req) => {
    const at = now();
    const caller = callerOf(req);
    const path = new URL(req.url).pathname;
    if (seen.size > MANY) for (const [k, c] of seen) if (c.until <= at.getTime()) seen.delete(k);
    const mine = RULES.flatMap((rule, i) => {
      if (!rule.counts(req.method, path)) return [];
      const until = (Math.floor(at.getTime() / rule.ms) + 1) * rule.ms;
      const key = `${i} ${until} ${caller}`;
      const count = seen.get(key) ?? { n: 0, until };
      seen.set(key, count);
      return [{ rule, key, count }];
    });
    const refuse = (until: number) =>
      Response.json({ error: "too-fast" }, { status: 429, headers: { "cache-control": "no-store", "retry-after": String(Math.ceil((until - at.getTime()) / 1000)) } });
    const full = () => mine.filter(({ rule, count }) => count.n > rule.most).map(({ count }) => count.until);

    for (const { count } of mine) count.n++;
    if (full().length) return refuse(Math.max(...full()));
    // This copy of the server has seen no flood. Others may have, so what matters for longer is counted in the store.
    await Promise.all(mine.filter(({ rule }) => rule.shared).map(async ({ key, count }) => {
      count.n = Math.max(count.n, await store.tally(await hash(secret + key), new Date(count.until), at));
    })).catch(console.error); // The game needs the same store, and says so itself when it is down.
    if (full().length) return refuse(Math.max(...full()));
    const left = Math.min(...mine.map(({ rule, count }) => rule.most - count.n));
    const res = await api(req);
    res.headers.set("ratelimit-remaining", String(left));
    return res;
  };
}
