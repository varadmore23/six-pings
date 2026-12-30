import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { memoryStore } from "../server/memory.ts";
import { postgresStore } from "../server/postgres.ts";
import type { Store } from "../server/store.ts";

const schema = readFileSync(new URL("../server/schema.sql", import.meta.url), "utf8");
let shared: Promise<PGlite> | undefined;

/** Both places the game can keep its data. Each call starts empty. */
export const stores: [string, () => Promise<Store>][] = [
  ["memory", async () => memoryStore()],
  ["postgres", async () => {
    // Starting Postgres is slow, so the tests of one file share it.
    const db = await (shared ??= PGlite.create().then(async (d) => (await d.exec(schema), d)));
    await db.exec("truncate players, rounds, days, counts");
    return postgresStore(async (text, params) => (await db.query(text, params)).rows as Record<string, unknown>[]);
  }],
];
