import { count, h } from "./dom.ts";
import type { Board, BoardKind, Exchange, Me } from "./exchange.ts";
import type { Player } from "./sound.ts";

const TABS: Record<BoardKind, { tab: string; rule: string; empty: string; score(n: number): string }> = {
  day: {
    tab: "Today",
    rule: "Fewest pings first. Ties go to the least time on the line.",
    empty: "Nobody with a name has found today's server yet.",
    score: (n) => count(n, "ping", "pings"),
  },
  week: {
    tab: "This week",
    rule: "A win in one ping earns 6 points, a win in six earns 1. Starts again on Monday.",
    empty: "Nobody with a name has won this week yet.",
    score: (n) => count(n, "point", "points"),
  },
  run: {
    tab: "Unlimited",
    rule: "The most unlimited puzzles won in a row.",
    empty: "No runs yet. Win an unlimited puzzle to start one.",
    score: (n) => `${n} in a row`,
  },
};

const NAME_TROUBLE: Record<string, string> = {
  "name-taken": "That name is already taken. Try another.",
  "name-refused": "Use 2 to 16 letters, numbers or spaces, with at least one letter. Rude names are refused.",
  "too-fast": "Too many calls from your connection. Wait a while, then try again.",
};
const NO_ANSWER = "The leaderboard did not answer.";

export interface RosterOptions {
  exchange(): Exchange;
  date(): string;
  me(): Me | null;
  sound: Player;
  /** The player saved a name. */
  onMe(me: Me): void;
  /** The player deleted their account. */
  onForget(): void;
}

export interface Roster {
  el: HTMLElement;
  open(kind: BoardKind): void;
  /** A name field for the ticket. */
  nameForm(): HTMLElement;
}

export function createRoster(o: RosterOptions): Roster {
  let kind: BoardKind = "day";
  /** Goes up with each request, so a slow answer cannot replace a newer one. */
  let asked = 0;
  let fields = 0;

  const list = h("div", { class: "slots" });
  const rule = h("p", { class: "rule" });
  const tabs = h("div", { class: "tabs" });
  const account = h("div", { class: "account" });
  const el = h("dialog", { class: "roster", "aria-labelledby": "roster-title" },
    h("div", { class: "rack" },
      h("h2", { id: "roster-title" }, "Leaderboard"),
      h("button", { type: "button", class: "key", "aria-label": "Close", onclick: () => { o.sound.play("key"); el.close(); } }, "×"),
      tabs, rule, list, account));
  // A click on the dark area around the rack lands on the dialog itself.
  el.addEventListener("click", (e) => { if (e.target === el) el.close(); });

  function open(which: BoardKind): void {
    kind = which;
    if (!el.open) el.showModal();
    showAccount();
    void load();
  }

  async function load(): Promise<void> {
    const mine = ++asked;
    tabs.replaceChildren(...(Object.keys(TABS) as BoardKind[]).map((k) =>
      h("button", { type: "button", "aria-pressed": String(k === kind), onclick: () => { o.sound.play("key"); open(k); } }, TABS[k].tab)));
    rule.textContent = TABS[kind].rule;
    list.replaceChildren(h("p", { role: "status" }, "Looking it up"));
    let board: Board | null = null;
    try {
      board = await o.exchange().board(kind, o.date());
    } catch {
      // Said below.
    }
    if (mine !== asked) return;
    if (!board) {
      list.replaceChildren(h("p", { role: "status" }, NO_ANSWER), h("button", { type: "button", class: "main", onclick: () => void load() }, "Try again"));
    } else if (board.rows.length === 0) {
      list.replaceChildren(h("p", { role: "status" }, TABS[kind].empty));
    } else {
      list.replaceChildren(h("ol", {}, ...board.rows.map((r) =>
        h("li", { "aria-current": r.you ? "true" : null },
          h("b", { class: "rank" }, String(r.rank)),
          h("span", { class: "name" }, r.name, r.you ? h("small", {}, " you") : null),
          h("span", { class: "score" }, TABS[kind].score(r.score), r.ms === null || kind !== "day" ? null : h("small", {}, ` ${r.ms} ms`))))));
      list.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" });
    }
  }

  function form(saved: () => void, start = ""): HTMLElement {
    const id = `name-${++fields}`;
    const input = h("input", { id, type: "text", maxlength: 16, autocomplete: "nickname", autocapitalize: "words", spellcheck: "false", enterkeyhint: "done", "aria-describedby": `${id}-note` });
    input.value = start;
    const note = h("p", { id: `${id}-note`, class: "note", role: "status" });
    const save = h("button", { type: "button", class: "side", onclick: () => void submit() }, "Save name");
    const submit = async () => {
      if (save.disabled) return;
      o.sound.play("key");
      save.disabled = true;
      try {
        o.onMe(await o.exchange().rename(input.value, o.date()));
        saved();
      } catch (err) {
        note.textContent = NAME_TROUBLE[(err as Error).message] ?? "The name was not saved. Check your connection and try again.";
        input.focus();
      }
      save.disabled = false;
    };
    input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) void submit(); });
    // Not a <form>: some embedded pages may not submit one.
    return h("div", { class: "name-form" },
      h("label", { for: id }, "Your name on the leaderboard"), input, save, note);
  }

  function showAccount(edit = false): void {
    const name = o.me()?.name;
    const again = () => { showAccount(); void load(); };
    if (!name || edit) {
      account.replaceChildren(form(again, name ?? ""));
      if (edit) account.querySelector("input")!.focus();
      return;
    }
    account.replaceChildren(
      h("p", {}, "Playing as ", h("strong", {}, name)),
      h("button", { type: "button", class: "plain", onclick: () => { o.sound.play("key"); showAccount(true); } }, "Change name"),
      h("button", { type: "button", class: "plain", onclick: confirmDelete }, "Delete account"));
  }

  function confirmDelete(): void {
    o.sound.play("key");
    const note = h("p", { class: "note", role: "status" });
    const remove = async () => {
      try {
        await o.exchange().forget();
        o.onForget();
        showAccount();
        void load();
      } catch {
        note.textContent = "Nothing was deleted. Check your connection and try again.";
      }
    };
    const keep = h("button", { type: "button", class: "side", onclick: () => { o.sound.play("key"); showAccount(); } }, "Keep it");
    account.replaceChildren(
      h("p", {}, "This removes your name and all your scores, from the leaderboard and from here."),
      keep, h("button", { type: "button", class: "main", onclick: () => void remove() }, "Delete for good"), note);
    keep.focus();
  }

  return { el, open, nameForm: () => form(() => {}) };
}
