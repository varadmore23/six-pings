import { FIRST_DAY, addDays, daysBetween } from "../src/rules/day.ts";
import { MAX_PINGS, play } from "../src/rules/game.ts";
import type { DailyPuzzle, Difficulty, Game, Puzzle } from "../src/rules/types.ts";
import { fold, tidyName } from "./names.ts";
import type { Ask, Shot, Store, StoredRound } from "./store.ts";

/** What a player may know about a puzzle. The answer comes only with the last ping. */
export interface Round {
  id: string;
  /** Null for an unlimited puzzle. */
  number: number | null;
  difficulty: Difficulty;
  /** An invented server, with times modelled on real pings. */
  simulated: boolean;
  /** Cities that never replied, and cannot be pinged. */
  silent: string[];
  used: Shot[];
  status: Game["status"];
  end: { answer: string; server: Puzzle["server"] } | null;
}

export interface Me {
  name: string | null;
  played: number;
  streak: number;
  /** Daily wins by number of pings, one to six. */
  wins: number[];
  run: number;
  bestRun: number;
}

export interface Board {
  rows: { rank: number; name: string; score: number; ms: number | null; you: boolean }[];
}

export interface Deps {
  store: Store;
  daily(date: string): DailyPuzzle | null | Promise<DailyPuzzle | null>;
  /** Makes a puzzle for unlimited play. The same id must always give the same puzzle. */
  make(id: string): Puzzle;
  /** Every city on the map. One that a puzzle did not measure counts as silent. */
  cities: string[];
  now(): Date;
}

const ROWS = 50;
const MAX_BODY = 1000;
/** An answer stays away for this many unlimited puzzles, where that is possible. */
const RECENT = 30;
const INVENT_TRIES = 12;
const HOUR_MS = 3_600_000;
const KEY = /^Bearer ([A-Za-z0-9_-]{20,64})$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

class Refusal extends Error {
  readonly status: number;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
  }
}

const isDay = (text: string): boolean => DAY.test(text) && !Number.isNaN(Date.parse(text)) && new Date(text).toISOString().startsWith(text);

async function hash(text: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function field(req: Request, name: string): Promise<string> {
  const text = await req.text();
  if (text.length <= MAX_BODY) {
    try {
      const value = (JSON.parse(text) as Record<string, unknown> | null)?.[name];
      if (typeof value === "string") return value;
    } catch {
      // Refused below.
    }
  }
  throw new Refusal(400, "bad-request");
}

const mondayOf = (day: string): string => addDays(FIRST_DAY, Math.floor(daysBetween(FIRST_DAY, day) / 7) * 7);

function streakOn(day: string, wonDays: Set<string>, lost: Set<string>): number {
  // Today still counts as open until it is lost.
  let at = wonDays.has(day) || lost.has(day) ? day : addDays(day, -1);
  let n = 0;
  for (; wonDays.has(at); at = addDays(at, -1)) n++;
  return n;
}

export function createApi({ store, daily, make, cities, now }: Deps): (req: Request) => Promise<Response> {
  const dayAt = (hours: number) => new Date(now().getTime() + hours * HOUR_MS).toISOString().slice(0, 10);
  /** A date is open while it is that date somewhere on Earth. */
  const isOpen = (day: string) => day >= dayAt(-12) && day <= dayAt(14);

  function show(puzzle: Puzzle, round: StoredRound): Round {
    const over = round.status !== "playing";
    return {
      id: round.id,
      number: round.day === null ? null : (puzzle as DailyPuzzle).number,
      difficulty: puzzle.difficulty,
      simulated: puzzle.simulated === true,
      silent: cities.filter((id) => puzzle.pings[id] == null),
      used: round.used,
      status: round.status,
      end: over ? { answer: puzzle.answer, server: puzzle.server } : null,
    };
  }

  /** Null when the generator has learned something new and would no longer make the puzzle this round began with. */
  async function puzzleOf(round: StoredRound): Promise<Puzzle | null> {
    if (round.day !== null) return daily(round.day);
    const puzzle = make(round.id);
    return puzzle.answer === round.answer ? puzzle : null;
  }

  /** The stored round, or a daily one that is about to begin. */
  async function find(player: string, id: string): Promise<{ puzzle: Puzzle; round: StoredRound; stored: boolean }> {
    const saved = await store.round(player, id);
    if (saved) {
      const puzzle = await puzzleOf(saved);
      if (!puzzle) throw new Refusal(404, "no-puzzle");
      return { puzzle, round: saved, stored: true };
    }
    if (!isDay(id)) throw new Refusal(404, "no-puzzle");
    if (!isOpen(id)) throw new Refusal(403, "not-open");
    const puzzle = await daily(id);
    if (!puzzle) throw new Refusal(404, "no-puzzle");
    return { puzzle, round: { id, day: id, answer: puzzle.answer, used: [], status: "playing", run: 0 }, stored: false };
  }

  async function ping(player: string, id: string, city: string): Promise<Round> {
    // Another ping of the same game may be saved in between. Then look again. Six pings cannot clash more often than this.
    for (let i = 0; i <= MAX_PINGS; i++) {
      const { puzzle, round, stored } = await find(player, id);
      if (round.used.some((u) => u.city === city)) return show(puzzle, round);
      if (round.status !== "playing") throw new Refusal(409, "game-over");
      const before: Game = { used: round.used.map((u) => u.city), status: "playing" };
      const after = play(before, puzzle, city);
      if (after === before) throw new Refusal(400, "unknown-city");
      const next: StoredRound = {
        ...round,
        used: [...round.used, { city, ms: puzzle.pings[city]! }],
        status: after.status,
        run: after.status === "playing" ? round.run : after.status === "won" ? round.run + 1 : 0,
      };
      if (stored ? await store.save(player, next, round.used.length) : await store.create(player, next)) return show(puzzle, next);
    }
    throw new Refusal(503, "busy");
  }

  /** A new puzzle whose answer the player has not had lately. After a few tries, the one they had longest ago. */
  function invent(past: string[]): { id: string; puzzle: Puzzle } {
    let best: { id: string; puzzle: Puzzle; last: number } | null = null;
    for (let i = 0; i < INVENT_TRIES; i++) {
      const id = crypto.randomUUID();
      const puzzle = make(id);
      const last = past.lastIndexOf(puzzle.answer);
      if (last < past.length - RECENT) return { id, puzzle };
      if (!best || last < best.last) best = { id, puzzle, last };
    }
    return best!;
  }

  async function nextRound(player: string): Promise<Round> {
    const open = await store.openRound(player);
    const current = open && (await puzzleOf(open));
    if (open && current) return show(current, open);
    // Its puzzle is gone. The run goes on with another one.
    if (open) await store.drop(player, open.id);
    const past = await store.runs(player);
    const { id, puzzle } = invent(past.map((r) => r.answer));
    const round: StoredRound = { id, day: null, answer: puzzle.answer, used: [], status: "playing", run: open?.run ?? past.at(-1)?.run ?? 0 };
    if (await store.create(player, round)) return show(puzzle, round);
    const other = await store.openRound(player); // opened in another tab just now
    const theirs = other && (await puzzleOf(other));
    if (!other || !theirs) throw new Refusal(503, "busy");
    return show(theirs, other);
  }

  async function me(player: string, day: string): Promise<Me> {
    const [name, days, runs] = await Promise.all([store.name(player), store.days(player), store.runs(player)]);
    const done = days.filter((d) => d.status !== "playing");
    const won = done.filter((d) => d.status === "won");
    return {
      name,
      played: done.length,
      streak: streakOn(day, new Set(won.map((d) => d.day)), new Set(done.filter((d) => d.status === "lost").map((d) => d.day))),
      wins: Array.from({ length: MAX_PINGS }, (_, i) => won.filter((d) => d.pings === i + 1).length),
      run: runs.at(-1)?.run ?? 0,
      bestRun: Math.max(0, ...runs.map((r) => r.run)),
    };
  }

  async function board(kind: string, day: string, player: string | null): Promise<Board> {
    const asks: Record<string, Ask> = {
      day: { board: "day", day },
      week: { board: "week", from: mondayOf(day), to: addDays(mondayOf(day), 6) },
      run: { board: "run" },
    };
    if (!Object.hasOwn(asks, kind)) throw new Refusal(404, "not-found");
    const rows = await store.board(asks[kind]!, ROWS, player);
    return { rows: rows.map(({ player: p, rank, name, score, ms }) => ({ rank, name, score, ms, you: p === player })) };
  }

  async function rename(player: string, text: string, day: string): Promise<Me> {
    const name = tidyName(text);
    if (!name) throw new Refusal(400, "name-refused");
    if (!(await store.setName(player, name, fold(name)))) throw new Refusal(409, "name-taken");
    return me(player, day);
  }

  async function answer(req: Request): Promise<unknown> {
    const url = new URL(req.url);
    const path = url.pathname.replace(/^.*?\/api\//, "").split("/");
    const asked = url.searchParams.get("date") ?? "";
    const day = isDay(asked) ? asked : dayAt(0);
    const key = KEY.exec(req.headers.get("authorization") ?? "")?.[1];
    const player = key ? await hash(key) : null;
    const route = `${req.method} ${path[0]}/${path.length}`;

    if (route === "GET boards/2") return board(path[1]!, day, player);
    if (!player) throw new Refusal(401, "no-key");
    switch (route) {
      case "GET me/1": return me(player, day);
      case "PUT me/1": return rename(player, await field(req, "name"), day);
      case "DELETE me/1": return store.forget(player).then(() => ({}));
      case "POST rounds/1": return nextRound(player);
      case "GET rounds/2": return find(player, path[1]!).then(({ puzzle, round }) => show(puzzle, round));
      case "POST rounds/3": if (path[2] === "pings") return ping(player, path[1]!, await field(req, "city"));
    }
    throw new Refusal(404, "not-found");
  }

  return async (req) => {
    const headers = { "cache-control": "no-store" };
    try {
      return Response.json(await answer(req), { headers });
    } catch (e) {
      if (e instanceof Refusal) return Response.json({ error: e.message }, { status: e.status, headers });
      console.error(e);
      return Response.json({ error: "broken" }, { status: 500, headers });
    }
  };
}
