import type { Game, Puzzle } from "./types.ts";

export const MAX_PINGS = 6;

export const newGame = (): Game => ({ used: [], status: "playing" });

/** Returns the same object when the move is not allowed, so nothing is spent. */
export function play(g: Game, p: Puzzle, cityId: string): Game {
  const ms = Object.hasOwn(p.pings, cityId) ? p.pings[cityId] : null;
  if (g.status !== "playing" || g.used.includes(cityId) || ms == null) return g;
  const used = [...g.used, cityId];
  const status = cityId === p.answer ? "won" : used.length >= MAX_PINGS ? "lost" : "playing";
  return { used, status };
}

/** Rebuilds a saved game by playing it again, so damaged saves cannot claim a win. */
export const restore = (p: Puzzle, saved: Game): Game =>
  saved.used.reduce((g, id) => play(g, p, id), newGame());
