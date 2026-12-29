import { MAX_PINGS, newGame } from "./rules/game.ts";
import { addDays } from "./rules/day.ts";
import type { Game } from "./rules/types.ts";

export interface Stats {
  played: number;
  /** Wins by number of pings used, one to six. */
  wins: number[];
  streak: number;
  lastWon: string | null;
}

export interface Store {
  game(date: string): Game;
  save(date: string, g: Game): void;
  stats(): Stats;
  finish(date: string, g: Game): void;
  seenIntro(): boolean;
  markIntro(): void;
  sound(): boolean;
  setSound(on: boolean): void;
}

const PREFIX = "six-pings:";
const emptyStats = (): Stats => ({ played: 0, wins: Array(MAX_PINGS).fill(0), streak: 0, lastWon: null });

function isGame(x: unknown): x is Game {
  const g = x as Game | null;
  return (
    typeof g === "object" && g !== null &&
    Array.isArray(g.used) && g.used.every((id) => typeof id === "string") &&
    ["playing", "won", "lost"].includes(g.status)
  );
}

type SavedStats = Stats & { lastPlayed: string | null };

function isStats(x: unknown): x is SavedStats {
  const s = x as SavedStats | null;
  return (
    typeof s === "object" && s !== null &&
    Number.isInteger(s.played) && Number.isInteger(s.streak) &&
    Array.isArray(s.wins) && s.wins.length === MAX_PINGS && s.wins.every(Number.isInteger)
  );
}

/** Progress kept on this device only. Falls back to memory when the browser blocks storage. */
export function createStore(storage: Storage | null): Store {
  const memory = new Map<string, unknown>();

  function read(key: string): unknown {
    if (memory.has(key)) return memory.get(key);
    try {
      return JSON.parse(storage?.getItem(PREFIX + key) ?? "null");
    } catch {
      return null;
    }
  }
  function write(key: string, value: unknown): void {
    memory.set(key, value);
    try {
      storage?.setItem(PREFIX + key, JSON.stringify(value));
    } catch {
      // Blocked or full: memory still holds it for this visit.
    }
  }
  function dropOldGames(keep: string): void {
    try {
      if (!storage) return;
      const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i) ?? "");
      for (const k of keys) if (k.startsWith(`${PREFIX}game:`) && k < `${PREFIX}game:${addDays(keep, -1)}`) storage.removeItem(k);
    } catch {
      // Tidying up can wait.
    }
  }
  const savedStats = (): SavedStats => {
    const s = read("stats");
    return isStats(s) ? s : { ...emptyStats(), lastPlayed: null };
  };

  return {
    game(date) {
      const g = read(`game:${date}`);
      return isGame(g) ? g : newGame();
    },
    save(date, g) {
      write(`game:${date}`, g);
      dropOldGames(date);
    },
    stats() {
      const { played, wins, streak, lastWon } = savedStats();
      return { played, wins, streak, lastWon };
    },
    finish(date, g) {
      const s = savedStats();
      if (g.status === "playing" || s.lastPlayed === date) return;
      const won = g.status === "won";
      write("stats", {
        played: s.played + 1,
        wins: s.wins.map((n, i) => (won && i === g.used.length - 1 ? n + 1 : n)),
        streak: !won ? 0 : s.lastWon === addDays(date, -1) ? s.streak + 1 : 1,
        lastWon: won ? date : s.lastWon,
        lastPlayed: date,
      } satisfies SavedStats);
    },
    seenIntro: () => read("intro") === true,
    markIntro: () => write("intro", true),
    sound: () => read("sound") !== false,
    setSound: (on) => write("sound", on),
  };
}
