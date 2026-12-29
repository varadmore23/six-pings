import { describe, expect, test } from "vitest";
import { createApi, type Board, type Me, type Round } from "../server/api.ts";
import { fixture, puzzleFrom } from "./helpers.ts";
import { stores } from "./stores.ts";

const f = fixture("santiago");
const puzzle = puzzleFrom(f, { difficulty: 2 });
const daily = (date: string) => (date >= "2027-01-04" ? { ...puzzle, date, number: Number(date.slice(8)) - 3 } : null);
const others = ["buenos-aires-ar", "sao-paulo-br", "santiago-cl"].map((answer) => puzzleFrom(f, { answer, simulated: true }));
/** Makes a puzzle from its id alone, as the real generator does. */
const make = (id: string) => others[[...id].reduce((n, c) => n + c.charCodeAt(0), 0) % 3]!;
const MISSES = Object.keys(f.pings).filter((id) => id !== f.answer && f.pings[id] !== null);
const key = (n: number) => String(n).padStart(20, "a");

describe.each(stores)("the exchange, kept in %s", (_, makeStore) => {
  async function start(now = "2027-01-04T12:00:00Z", o: { make?: typeof make } = {}) {
    const clock = { now: new Date(now) };
    const api = createApi({ store: await makeStore(), daily, make: o.make ?? make, cities: Object.keys(f.pings).concat("new-town-xx"), now: () => clock.now });
    const send = async <T>(method: string, path: string, o: { as?: number; body?: unknown } = {}) => {
      const headers: Record<string, string> = o.as === undefined ? {} : { authorization: `Bearer ${key(o.as)}` };
      const res = await api(new Request(`https://x.test/api/${path}`, { method, headers, body: o.body === undefined ? undefined : JSON.stringify(o.body) }));
      return { status: res.status, body: (await res.json()) as T & { error?: string } };
    };
    const ping = (as: number, city: string, round = "2027-01-04") => send<Round>("POST", `rounds/${round}/pings`, { as, body: { city } });
    const name = (as: number, text: string) => send<Me>("PUT", "me", { as, body: { name: text } });
    const win = async (as: number, misses: number, round = "2027-01-04") => {
      for (const c of MISSES.slice(0, misses)) await ping(as, c, round);
      return ping(as, f.answer, round);
    };
    const lose = async (as: number, round = "2027-01-04") => {
      for (const c of MISSES.slice(0, 6)) await ping(as, c, round);
    };
    return { send, ping, name, win, lose, clock };
  }

  test("a new day shows the puzzle without its answer", async () => {
    const { send } = await start();
    const { status, body } = await send<Round>("GET", "rounds/2027-01-04", { as: 1 });
    expect(status).toBe(200);
    expect(body).toEqual({ id: "2027-01-04", number: 1, difficulty: 2, silent: [...Object.keys(f.pings).filter((id) => f.pings[id] === null), "new-town-xx"], simulated: false, used: [], status: "playing", end: null });
    expect(JSON.stringify(body)).not.toContain(f.answer);
  });

  test("each ping gives one time, and the answer comes only at the end", async () => {
    const { ping, send } = await start();
    const first = await ping(1, MISSES[0]!);
    expect(first.body.used).toEqual([{ city: MISSES[0], ms: f.pings[MISSES[0]!] }]);
    expect(first.body.end).toBeNull();
    expect(JSON.stringify(first.body)).not.toContain(f.answer);
    const last = await ping(1, f.answer);
    expect(last.body).toMatchObject({ status: "won", end: { answer: f.answer, server: puzzle.server } });
    expect((await send<Round>("GET", "rounds/2027-01-04", { as: 1 })).body).toEqual(last.body);
  });

  test("the same city twice costs nothing, so a lost connection can be retried", async () => {
    const { ping } = await start();
    const once = await ping(1, MISSES[0]!);
    expect((await ping(1, MISSES[0]!)).body).toEqual(once.body);
  });

  test("two pings sent at once are both counted, one after the other", async () => {
    const { ping, send } = await start();
    await Promise.all([ping(1, MISSES[0]!), ping(1, MISSES[1]!)]);
    const { body } = await send<Round>("GET", "rounds/2027-01-04", { as: 1 });
    expect(body.used.map((u) => u.city).sort()).toEqual([MISSES[0], MISSES[1]].sort());
  });

  test("a finished game takes no more pings", async () => {
    const { lose, ping } = await start();
    await lose(1);
    const { status, body } = await ping(1, f.answer);
    expect(status).toBe(409);
    expect(body.error).toBe("game-over");
  });

  test("refuses unknown cities, missing keys, bad paths and bad input", async () => {
    const { send, ping } = await start();
    expect((await ping(1, "atlantis")).status).toBe(400);
    expect((await ping(1, "__proto__")).status).toBe(400);
    expect((await send("GET", "rounds/2027-01-04")).status).toBe(401);
    expect((await send("POST", "rounds/2027-01-04/pings", { as: 1, body: [] })).status).toBe(400);
    expect((await send("GET", "nothing", { as: 1 })).status).toBe(404);
  });

  test("only days that have begun somewhere on Earth can be opened", async () => {
    const { send } = await start("2027-01-10T09:00:00Z");
    const open = async (day: string) => (await send("GET", `rounds/2027-01-${day}`, { as: 1 })).status;
    expect(await open("10")).toBe(200);
    expect(await open("09")).toBe(200); // still the 9th in Hawaii
    expect(await open("11")).toBe(403); // the 11th starts on Kiribati at 10:00
    expect(await open("08")).toBe(403);
  });

  test("a game begun before midnight can be finished after it", async () => {
    const { ping, clock } = await start("2027-01-04T23:50:00Z");
    await ping(1, MISSES[0]!);
    clock.now = new Date("2027-01-05T13:00:00Z");
    expect((await ping(1, f.answer)).body.status).toBe("won");
    expect((await ping(2, f.answer)).status).toBe(403);
  });

  test("a day without a puzzle says so", async () => {
    const { send } = await start("2027-01-02T12:00:00Z");
    expect(await send("GET", "rounds/2027-01-02", { as: 1 })).toMatchObject({ status: 404, body: { error: "no-puzzle" } });
  });

  describe("names", () => {
    test("are kept tidy and shown back", async () => {
      const { name, send } = await start();
      expect((await name(1, "  Zoë   K. ")).body.name).toBe("Zoë K.");
      expect((await send<Me>("GET", "me?date=2027-01-04", { as: 1 })).body.name).toBe("Zoë K.");
    });
    test("belong to one player, whatever the capitals, accents or spaces", async () => {
      const { name } = await start();
      await name(1, "Zoë K");
      expect(await name(2, "ZOE-K")).toMatchObject({ status: 409, body: { error: "name-taken" } });
      expect((await name(1, "Zoe K")).status).toBe(200);
    });
    test.each(["", "a", "x".repeat(17), "<b>hi</b>", "12", "a\u202Eb", "fuck you", "F.u.c.k"])("refuses %j", async (bad) => {
      const { name } = await start();
      expect(await name(1, bad)).toMatchObject({ status: 400, body: { error: "name-refused" } });
    });
    test("harmless names that contain rude letters are fine", async () => {
      const { name } = await start();
      expect((await name(1, "Scunthorpe")).status).toBe(200);
    });
  });

  describe("the boards", () => {
    test("today: fewest pings first, then least time on the line, named players only", async () => {
      const { win, lose, name, send } = await start();
      await win(1, 3); await win(2, 1); await win(3, 1); await lose(4); await win(5, 0);
      for (const n of [1, 2, 4]) await name(n, `Player ${"abcdef"[n]}`);
      const { body } = await send<Board>("GET", "boards/day?date=2027-01-04", { as: 1 });
      expect(body.rows.map((r) => [r.rank, r.name, r.score])).toEqual([[1, "Player c", 2], [2, "Player b", 4]]);
      expect(body.rows.map((r) => r.you)).toEqual([false, true]);
      expect(body.rows[0]!.ms).toBe(Math.round(f.pings[MISSES[0]!]! + f.pings[f.answer]!));
    });
    test("nobody sees today's answer or other players' cities on the board", async () => {
      const { win, name, send } = await start();
      await win(1, 2); await name(1, "Ada");
      const text = JSON.stringify((await send("GET", "boards/day?date=2027-01-04", { as: 2 })).body);
      for (const id of [f.answer, MISSES[0]!]) expect(text).not.toContain(id);
    });
    test("this week: six points for one ping down to one for six, added up from Monday", async () => {
      const { win, lose, name, send, clock } = await start();
      await name(1, "Ada"); await name(2, "Bo");
      await win(1, 0); await win(2, 2);
      clock.now = new Date("2027-01-05T12:00:00Z");
      await lose(1, "2027-01-05"); await win(2, 1, "2027-01-05");
      const { body } = await send<Board>("GET", "boards/week?date=2027-01-05", { as: 9 });
      expect(body.rows.map((r) => [r.name, r.score])).toEqual([["Bo", 9], ["Ada", 6]]);
      clock.now = new Date("2027-01-11T12:00:00Z");
      expect((await send<Board>("GET", "boards/week?date=2027-01-11", { as: 9 })).body.rows).toEqual([]);
    });
    test("you are always on the list, even far down it", async () => {
      const { win, name, send } = await start();
      for (let n = 1; n <= 52; n++) { await win(n, 0); await name(n, `P ${String.fromCharCode(97 + (n % 26))}${n}`); }
      await win(60, 4); await name(60, "Last");
      const { body } = await send<Board>("GET", "boards/day?date=2027-01-04", { as: 60 });
      expect(body.rows.at(-1)).toMatchObject({ name: "Last", you: true, rank: 53 });
      expect(body.rows.length).toBeLessThanOrEqual(53);
    });
  });

  describe("unlimited", () => {
    test("makes a new puzzle each time, and does not return to a recent answer", async () => {
      const { send, ping } = await start();
      const seen: string[] = [];
      for (let i = 0; i < 3; i++) {
        const { body } = await send<Round>("POST", "rounds", { as: 1 });
        expect(body).toMatchObject({ number: null, simulated: true });
        let at = body;
        for (const c of MISSES.filter((m) => !others.some((o) => o.answer === m)).slice(0, 6)) at = (await ping(1, c, body.id)).body;
        expect(at.status).toBe("lost");
        seen.push(at.end!.answer);
      }
      expect(new Set(seen).size).toBe(3);
      expect((await send<Round>("POST", "rounds", { as: 1 })).body.status).toBe("playing");
    });
    test("returns to the unfinished puzzle instead of swapping a hard one away", async () => {
      const { send, ping } = await start();
      const { body } = await send<Round>("POST", "rounds", { as: 1 });
      const miss = MISSES.find((m) => !others.some((o) => o.answer === m))!;
      await ping(1, miss, body.id);
      const again = (await send<Round>("POST", "rounds", { as: 1 })).body;
      expect(again.id).toBe(body.id);
      expect(again.used).toHaveLength(1);
    });
    test("when the generator has changed under an open puzzle, the run goes on with a new one", async () => {
      let answer = others[0]!;
      const { send, ping } = await start(undefined, { make: () => answer });
      const first = (await send<Round>("POST", "rounds", { as: 1 })).body;
      await ping(1, answer.answer, first.id);
      const open = (await send<Round>("POST", "rounds", { as: 1 })).body;
      answer = others[1]!;
      expect((await ping(1, MISSES[0]!, open.id)).status).toBe(404);
      const next = (await send<Round>("POST", "rounds", { as: 1 })).body;
      expect(next.id).not.toBe(open.id);
      await ping(1, answer.answer, next.id);
      expect((await send<Me>("GET", "me", { as: 1 })).body.run).toBe(2);
    });
    test("the board ranks the longest run of wins in a row", async () => {
      const { send, ping, name } = await start();
      await name(1, "Ada");
      const play = async (won: boolean) => {
        const { body } = await send<Round>("POST", "rounds", { as: 1 });
        let at = body;
        const tries = won ? others.map((o) => o.answer) : MISSES.filter((m) => !others.some((o) => o.answer === m)).slice(0, 6);
        for (const c of tries) if (at.status === "playing") at = (await ping(1, c, body.id)).body;
        expect(at.status).toBe(won ? "won" : "lost");
      };
      for (const won of [true, true, false, true]) await play(won);
      expect((await send<Me>("GET", "me?date=2027-01-04", { as: 1 })).body).toMatchObject({ run: 1, bestRun: 2, played: 0 });
      expect((await send<Board>("GET", "boards/run?date=2027-01-04", { as: 1 })).body.rows).toMatchObject([{ rank: 1, name: "Ada", score: 2, you: true }]);
    });
    test("another player's puzzle cannot be opened", async () => {
      const { send, ping } = await start();
      const { body } = await send<Round>("POST", "rounds", { as: 1 });
      expect((await ping(2, MISSES[0]!, body.id)).status).toBe(404);
    });
  });

  test("your record counts wins, days played and the daily streak", async () => {
    const { win, lose, send, clock } = await start();
    const me = async (date: string) => (await send<Me>("GET", `me?date=${date}`, { as: 1 })).body;
    await win(1, 0);
    expect(await me("2027-01-04")).toEqual({ name: null, played: 1, streak: 1, wins: [1, 0, 0, 0, 0, 0], run: 0, bestRun: 0 });
    clock.now = new Date("2027-01-05T12:00:00Z");
    expect((await me("2027-01-05")).streak).toBe(1);
    await win(1, 1, "2027-01-05");
    expect(await me("2027-01-05")).toMatchObject({ played: 2, streak: 2, wins: [1, 1, 0, 0, 0, 0] });
    clock.now = new Date("2027-01-06T12:00:00Z");
    await lose(1, "2027-01-06");
    expect(await me("2027-01-06")).toMatchObject({ played: 3, streak: 0 });
  });

  test("deleting an account removes its name and scores", async () => {
    const { win, name, send } = await start();
    await win(1, 0); await name(1, "Ada");
    expect((await send("DELETE", "me", { as: 1 })).status).toBe(200);
    expect((await send<Board>("GET", "boards/day?date=2027-01-04", { as: 2 })).body.rows).toEqual([]);
    expect((await name(2, "Ada")).status).toBe(200);
  });
});
