// The one function that runs on Vercel. The puzzles are built into it, so they are never served as files.
import { neon } from "@neondatabase/serverless";
import cities from "../src/data/cities.json";
import { decode } from "../src/rules/codec.ts";
import type { Puzzle } from "../src/rules/types.ts";
import { createApi } from "./api.ts";
import { toNode } from "./node.ts";
import { postgresStore } from "./postgres.ts";
import { shelf } from "./puzzles.ts";

const published = import.meta.glob<string>("../puzzles/*.json", { eager: true, query: "?raw", import: "default" });
const pool = import.meta.glob<Puzzle>("../pool/*.json", { eager: true, import: "default" });

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
const sql = neon(url);
const now = () => new Date();
const api = createApi({
  store: postgresStore((text, params) => sql.query(text, params)),
  ...shelf(Object.values(published).map(decode), Object.values(pool), now),
  cities: cities.map((c) => c.id),
  now,
});

export default toNode((req) => {
  // The route in tools/vercel.ts hands over the original path as a parameter.
  const to = new URL(req.url);
  const path = to.searchParams.get("path");
  if (path !== null) to.pathname = `/api/${path}`;
  return api(new Request(to, req));
});
