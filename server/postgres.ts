import type { DailyPuzzle } from "../src/rules/types.ts";
import { POINTS_FROM, totalMs, type Ask, type Row, type Store, type StoredRound } from "./store.ts";

export type Query = (text: string, params: unknown[]) => Promise<Record<string, unknown>[]>;

const FIELDS = "id, day, answer, used, status, run";
const DUPLICATE = "23505";

const SCORES: Record<Ask["board"], string> = {
  day: `select player, pings as score, ms, pings as first from rounds where status = 'won' and day = $3`,
  week: `select player, sum(${POINTS_FROM} - pings)::int as score, sum(ms)::int as ms, -sum(${POINTS_FROM} - pings) as first
    from rounds where status = 'won' and day between $3 and $4 group by player`,
  run: `select player, max(run) as score, null::int as ms, -max(run) as first
    from rounds where day is null and status <> 'playing' and run > 0 group by player`,
};

export function postgresStore(query: Query): Store {
  const one = async (text: string, params: unknown[]) => ((await query(text, params))[0] ?? null) as StoredRound | null;
  const done = async (text: string, params: unknown[]) => (await query(text, params)).length > 0;

  return {
    name: async (player) => ((await query("select name from players where id = $1", [player]))[0]?.name as string) ?? null,
    async setName(player, name, folded) {
      try {
        await query(
          "insert into players (id, name, folded) values ($1, $2, $3) on conflict (id) do update set name = $2, folded = $3",
          [player, name, folded]);
        return true;
      } catch (e) {
        if ((e as { code?: string }).code === DUPLICATE) return false;
        throw e;
      }
    },
    async forget(player) {
      await query("with gone as (delete from players where id = $1) delete from rounds where player = $1", [player]);
    },
    round: (player, id) => one(`select ${FIELDS} from rounds where player = $1 and id = $2`, [player, id]),
    openRound: (player) => one(`select ${FIELDS} from rounds where player = $1 and day is null and status = 'playing'`, [player]),
    create: (player, r) => done(
      `insert into rounds (player, id, day, answer, used, status, run, pings, ms)
       values ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9) on conflict do nothing returning id`,
      [player, r.id, r.day, r.answer, JSON.stringify(r.used), r.status, r.run, r.used.length, totalMs(r.used)]),
    save: (player, r, before) => done(
      `update rounds set used = $3::jsonb, status = $4, run = $5, pings = $6, ms = $7
       where player = $1 and id = $2 and pings = $8 returning id`,
      [player, r.id, JSON.stringify(r.used), r.status, r.run, r.used.length, totalMs(r.used), before]),
    async drop(player, id) {
      await query("delete from rounds where player = $1 and id = $2", [player, id]);
    },
    days: async (player) =>
      (await query("select day, status, pings from rounds where player = $1 and day is not null", [player])) as Awaited<ReturnType<Store["days"]>>,
    runs: async (player) =>
      (await query("select answer, run from rounds where player = $1 and day is null and status <> 'playing' order by since", [player])) as Awaited<ReturnType<Store["runs"]>>,
    day: async (date) => ((await query("select puzzle from days where day = $1", [date]))[0]?.puzzle as DailyPuzzle) ?? null,
    async keepDay(puzzle) {
      await query("insert into days (day, answer, puzzle) values ($1, $2, $3::jsonb) on conflict do nothing", [puzzle.date, puzzle.answer, JSON.stringify(puzzle)]);
    },
    dayAnswers: async (from, to) => (await query("select answer from days where day between $1 and $2", [from, to])).map((r) => r.answer as string),
    tally: async (key, until, now) =>
      (await query(
        `with ended as (delete from counts where until <= $3)
         insert into counts (key, n, until) values ($1, 1, $2) on conflict (key) do update set n = counts.n + 1 returning n`,
        [key, until.toISOString(), now.toISOString()]))[0]!.n as number,
    async board(ask, limit, player) {
      const range = ask.board === "day" ? [ask.day] : ask.board === "week" ? [ask.from, ask.to] : [];
      const rows = await query(
        `with scores as (${SCORES[ask.board]}),
         ranked as (
           select s.player, p.name, s.score, s.ms,
             rank() over (order by s.first, s.ms)::int as rank,
             row_number() over (order by s.first, s.ms, p.name)::int as place
           from scores s join players p on p.id = s.player
         )
         select player, name, rank, score, ms from ranked where place <= $1 or player = $2 order by place`,
        [limit, player ?? "", ...range]);
      return rows as unknown as Row[];
    },
  };
}
