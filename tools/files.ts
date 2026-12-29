import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { decode } from "../src/rules/codec.ts";
import type { DailyPuzzle, Puzzle } from "../src/rules/types.ts";

export const POOL_DIR = fileURLToPath(new URL("../pool", import.meta.url));
export const PUZZLE_DIR = fileURLToPath(new URL("../public/puzzles", import.meta.url));

const jsonFiles = (dir: string): string[] =>
  existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".json")).sort() : [];

export const poolIds = (): string[] => jsonFiles(POOL_DIR).map((f) => f.slice(0, -5));

export const readPool = (): Puzzle[] =>
  jsonFiles(POOL_DIR).map((f) => JSON.parse(readFileSync(join(POOL_DIR, f), "utf8")) as Puzzle);

export const readPublished = (): DailyPuzzle[] =>
  jsonFiles(PUZZLE_DIR).map((f) => {
    const p = decode(readFileSync(join(PUZZLE_DIR, f), "utf8"));
    if (`${p.date}.json` !== f) throw new Error(`${f} holds the puzzle for ${p.date}`);
    return p;
  });
