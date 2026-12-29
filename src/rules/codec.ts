import type { DailyPuzzle } from "./types.ts";

// Base64 only hides the answer from a casual glance. Anyone can decode it, which the design accepts.

export function encode(p: DailyPuzzle): string {
  const bytes = new TextEncoder().encode(JSON.stringify(p));
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return JSON.stringify({ p: btoa(binary) });
}

/** Throws on anything that is not a puzzle file this version understands. */
export function decode(text: string): DailyPuzzle {
  const { p } = JSON.parse(text) as { p?: unknown };
  if (typeof p !== "string") throw new Error("not a puzzle file");
  const bytes = Uint8Array.from(atob(p), (c) => c.charCodeAt(0));
  const puzzle = JSON.parse(new TextDecoder().decode(bytes)) as DailyPuzzle;
  if (puzzle.v !== 1) throw new Error("unknown puzzle version");
  return puzzle;
}
