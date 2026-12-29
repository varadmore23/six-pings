// The whole game in one page, for trying it without a host. The real server code runs inside the page,
// and its scores stay in this browser. Three sample players fill the leaderboard, and say so in their names.
import "@fontsource-variable/national-park/wght.css";
import "../../src/style.css";
import { createApi } from "../../server/api.ts";
import { memoryStore, type Saved } from "../../server/memory.ts";
import { source, type Raw } from "../../server/puzzles.ts";
import { startApp } from "../../src/app.ts";
import cities from "../../src/data/cities.json";
import { decode } from "../../src/rules/codec.ts";
import { dayKey } from "../../src/rules/day.ts";

const published = import.meta.glob<string>("../../puzzles/*.json", { eager: true, query: "?raw", import: "default" });
const raw = import.meta.glob<Raw>("../../raw/*.json", { eager: true, import: "default" });
const KEY = "six-pings-test:server";

let storage: Storage | null = null;
let saved: Saved | undefined;
try {
  storage = window.localStorage;
  saved = JSON.parse(storage.getItem(KEY) ?? "null") ?? undefined;
} catch {
  // Blocked: scores last until the page closes.
}
const now = () => new Date();
const store = memoryStore(saved, (s) => {
  try {
    storage?.setItem(KEY, JSON.stringify(s));
  } catch {
    // As above.
  }
});
const puzzles = source(store, Object.values(published).map(decode), cities, Object.values(raw));
const api = createApi({ ...puzzles, now });

const doFetch = (async (path: string, init?: RequestInit) => api(new Request(`https://test.invalid/${path}`, init))) as typeof fetch;

async function samplePlayers(): Promise<void> {
  const today = dayKey(now());
  const puzzle = await puzzles.daily(today);
  if (!puzzle) return;
  const heard = Object.keys(puzzle.pings).filter((id) => puzzle.pings[id] != null && id !== puzzle.answer);
  for (const [i, misses] of [2, 3, 5].entries()) {
    const headers = { authorization: `Bearer sample-player-number-${i + 1}` };
    const send = (method: string, path: string, body: unknown) => doFetch(`api/${path}`, { method, headers, body: JSON.stringify(body) });
    await send("PUT", "me", { name: `Sample ${"ABC"[i]}` });
    const tries = Array.from({ length: misses }, (_, n) => heard[(i * 37 + n * 23) % heard.length]!);
    for (const city of [...tries, puzzle.answer]) await send("POST", `rounds/${today}/pings`, { city });
  }
}

await samplePlayers();
void startApp(document.getElementById("app")!, storage, doFetch);
