import { MAX_PINGS } from "./game.ts";
import type { DailyPuzzle, Game } from "./types.ts";

/** Coloured square for one ping, judged on the rounded milliseconds the player sees. */
export function band(ms: number, found: boolean): string {
  if (found) return "🟩";
  const shown = Math.round(ms);
  if (shown >= 120) return "🟦";
  if (shown >= 50) return "🟨";
  if (shown >= 15) return "🟧";
  return "🟥";
}

export function shareText(g: Game, p: DailyPuzzle): string {
  const score = g.status === "won" ? g.used.length : "X";
  const squares = g.used.map((id) => band(p.pings[id]!, id === p.answer)).join("");
  return `Six Pings #${p.number}  ${score}/${MAX_PINGS}\n${squares}`;
}
