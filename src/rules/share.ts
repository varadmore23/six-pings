import { MAX_PINGS } from "./game.ts";
import type { Game } from "./types.ts";

/** Coloured square for one ping, judged on the rounded milliseconds the player sees. */
export function band(ms: number, found: boolean): string {
  if (found) return "🟩";
  const shown = Math.round(ms);
  if (shown >= 120) return "🟦";
  if (shown >= 50) return "🟨";
  if (shown >= 15) return "🟧";
  return "🟥";
}

/** `number` is null for an unlimited puzzle. */
export function shareText(r: { used: { ms: number }[]; status: Game["status"]; number: number | null }): string {
  const won = r.status === "won";
  const squares = r.used.map((u, i) => band(u.ms, won && i === r.used.length - 1)).join("");
  return `Six Pings ${r.number === null ? "unlimited" : `#${r.number}`}  ${won ? r.used.length : "X"}/${MAX_PINGS}\n${squares}`;
}
