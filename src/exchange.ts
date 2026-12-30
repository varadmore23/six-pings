import type { Board, Me, Round } from "../server/api.ts";

export type { Board, Me, Round };
export type BoardKind = "day" | "week" | "run";

const WAIT_MS = 10_000;

/** The server's own word for what went wrong, or "offline" when it could not be reached. */
export class ExchangeError extends Error {}

export interface Exchange {
  round(id: string): Promise<Round>;
  /** The unlimited puzzle being played, or a new one. */
  next(): Promise<Round>;
  ping(id: string, city: string): Promise<Round>;
  me(date: string): Promise<Me>;
  rename(name: string, date: string): Promise<Me>;
  forget(): Promise<void>;
  board(kind: BoardKind, date: string): Promise<Board>;
}

export function createExchange(key: string, doFetch: typeof fetch = (...a) => fetch(...a)): Exchange {
  async function once<T>(method: string, path: string, body?: unknown): Promise<T> {
    let res: Response;
    let data: (T & { error?: string }) | null = null;
    try {
      res = await doFetch(`api/${path}`, {
        method,
        headers: { authorization: `Bearer ${key}` },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(WAIT_MS),
      });
      // The firewall in front of the game refuses in its own words.
      if (res.status !== 429) data = await res.json();
    } catch {
      throw new ExchangeError("offline");
    }
    if (res.status === 429) throw new ExchangeError("too-fast");
    if (!res.ok || !data) throw new ExchangeError(data?.error ?? "offline");
    return data;
  }
  /** Every request can be repeated safely, so a dropped connection gets a second try. */
  const send = <T>(method: string, path: string, body?: unknown): Promise<T> =>
    once<T>(method, path, body).catch((e: Error) => {
      if (e.message !== "offline") throw e;
      return once<T>(method, path, body);
    });

  return {
    round: (id) => send("GET", `rounds/${id}`),
    next: () => send("POST", "rounds"),
    ping: (id, city) => send("POST", `rounds/${id}/pings`, { city }),
    me: (date) => send("GET", `me?date=${date}`),
    rename: (name, date) => send("PUT", `me?date=${date}`, { name }),
    forget: () => send("DELETE", "me"),
    board: (kind, date) => send("GET", `boards/${kind}?date=${date}`),
  };
}
