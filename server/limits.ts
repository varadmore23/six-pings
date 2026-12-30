// How much one connection may ask for. The firewall in front stops floods. This also stops slow abuse, such as
// collecting names or filling the database. The counts live in memory: no address is ever stored.

interface Rule {
  counts(method: string, path: string): boolean;
  most: number;
  ms: number;
}
const MINUTE = 60_000;
/** Generous enough for a school or an office behind one address. */
const RULES: Rule[] = [
  { counts: () => true, most: 200, ms: MINUTE },
  { counts: (method) => method !== "GET", most: 1500, ms: 60 * MINUTE },
  { counts: (method, path) => method === "PUT" && path.endsWith("/me"), most: 20, ms: 60 * MINUTE },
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

export function limited(api: (req: Request) => Promise<Response>, now: () => Date): (req: Request) => Promise<Response> {
  const seen = new Map<string, { n: number; until: number }>();
  return async (req) => {
    const at = now().getTime();
    const caller = callerOf(req);
    const path = new URL(req.url).pathname;
    if (seen.size > MANY) for (const [k, c] of seen) if (c.until <= at) seen.delete(k);
    const mine = RULES.flatMap((rule, i) => {
      if (!rule.counts(req.method, path)) return [];
      const key = `${i} ${caller}`;
      let count = seen.get(key);
      if (!count || count.until <= at) seen.set(key, (count = { n: 0, until: at + rule.ms }));
      return [{ count, most: rule.most }];
    });
    const full = mine.filter(({ count, most }) => count.n >= most).map(({ count }) => count.until);
    if (full.length) {
      const wait = Math.ceil((Math.max(...full) - at) / 1000);
      return Response.json({ error: "too-fast" }, { status: 429, headers: { "cache-control": "no-store", "retry-after": String(wait) } });
    }
    for (const { count } of mine) count.n++;
    const left = mine[0]!.most - mine[0]!.count.n;
    const res = await api(req);
    res.headers.set("ratelimit-remaining", String(left));
    return res;
  };
}
