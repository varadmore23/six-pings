import type { DailyPuzzle } from "../src/rules/types.ts";
import { POINTS_FROM, totalMs, type Row, type Store, type StoredRound } from "./store.ts";

export interface Saved {
  names: [string, { name: string; folded: string }][];
  rounds: [string, StoredRound[]][];
  days?: [string, DailyPuzzle][];
}

/** Keeps everything in memory, for tests and local play. `onChange` may save a copy. */
export function memoryStore(saved?: Saved, onChange: (s: Saved) => void = () => {}): Store {
  const names = new Map(saved?.names);
  const rounds = new Map(saved?.rounds);
  const days = new Map(saved?.days);
  const counts = new Map<string, { n: number; until: number }>();
  const mine = (player: string) => rounds.get(player) ?? [];
  const copy = <T>(x: T): T => structuredClone(x);
  const changed = () => onChange({ names: [...names], rounds: [...rounds], days: [...days] });
  const put = (player: string, list: StoredRound[]) => {
    rounds.set(player, list);
    changed();
  };

  return {
    name: async (player) => names.get(player)?.name ?? null,
    async setName(player, name, folded) {
      if ([...names].some(([p, n]) => p !== player && n.folded === folded)) return false;
      names.set(player, { name, folded });
      changed();
      return true;
    },
    async forget(player) {
      names.delete(player);
      rounds.delete(player);
      changed();
    },
    round: async (player, id) => copy(mine(player).find((r) => r.id === id) ?? null),
    openRound: async (player) => copy(mine(player).find((r) => r.day === null && r.status === "playing") ?? null),
    async create(player, round) {
      const clash = mine(player).some((r) => r.id === round.id || (round.day === null && r.day === null && r.status === "playing"));
      if (!clash) put(player, [...mine(player), copy(round)]);
      return !clash;
    },
    async save(player, round, before) {
      const at = mine(player).findIndex((r) => r.id === round.id && r.used.length === before);
      if (at >= 0) put(player, mine(player).with(at, copy(round)));
      return at >= 0;
    },
    drop: async (player, id) => put(player, mine(player).filter((r) => r.id !== id)),
    days: async (player) => mine(player).flatMap((r) => (r.day ? [{ day: r.day, status: r.status, pings: r.used.length }] : [])),
    runs: async (player) => mine(player).filter((r) => r.day === null && r.status !== "playing").map(({ answer, run }) => ({ answer, run })),
    day: async (date) => copy(days.get(date) ?? null),
    async keepDay(puzzle) {
      if (days.has(puzzle.date)) return;
      days.set(puzzle.date, copy(puzzle));
      changed();
    },
    dayAnswers: async (from, to) => [...days].filter(([d]) => d >= from && d <= to).map(([, p]) => p.answer),
    async tally(key, until, now) {
      for (const [k, c] of counts) if (c.until <= now.getTime()) counts.delete(k);
      const n = (counts.get(key)?.n ?? 0) + 1;
      counts.set(key, { n, until: until.getTime() });
      return n;
    },
    async board(ask, limit, player) {
      const rows: Row[] = [];
      for (const [p, { name }] of names) {
        const row = { player: p, name, rank: 0 };
        if (ask.board === "run") {
          const score = Math.max(0, ...mine(p).filter((r) => r.day === null && r.status !== "playing").map((r) => r.run));
          if (score > 0) rows.push({ ...row, score, ms: null });
          continue;
        }
        const wins = mine(p).filter((r) => r.day !== null && r.status === "won" && (ask.board === "day" ? r.day === ask.day : r.day >= ask.from && r.day <= ask.to));
        if (wins.length === 0) continue;
        const score = wins.reduce((sum, r) => sum + (ask.board === "day" ? r.used.length : POINTS_FROM - r.used.length), 0);
        rows.push({ ...row, score, ms: wins.reduce((sum, r) => sum + totalMs(r.used), 0) });
      }
      const better = (a: Row, b: Row) => (ask.board === "day" ? a.score - b.score : b.score - a.score) || (a.ms ?? 0) - (b.ms ?? 0);
      rows.sort((a, b) => better(a, b) || a.name.localeCompare(b.name));
      rows.forEach((r, i) => (r.rank = i > 0 && better(rows[i - 1]!, r) === 0 ? rows[i - 1]!.rank : i + 1));
      return rows.filter((r, i) => i < limit || r.player === player);
    },
  };
}
