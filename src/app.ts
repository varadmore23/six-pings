import cities from "./data/cities.json";
import { loadPuzzle } from "./load.ts";
import { createMap, type WorldMap } from "./map/map.ts";
import { practiceCities, practiceDone, practicePuzzle, practiceSteps } from "./practice.ts";
import { dayKey } from "./rules/day.ts";
import { MAX_PINGS, newGame, play } from "./rules/game.ts";
import { distanceKm, hardKm, isRuledOut, shownLimitKm } from "./rules/geo.ts";
import { band, shareText } from "./rules/share.ts";
import type { City, DailyPuzzle, Game, Puzzle, UsedPing } from "./rules/types.ts";
import { createStore } from "./store.ts";

type Child = Node | string | null | false;

function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "onclick") el.addEventListener("click", v as EventListener);
    else if (v !== false && v != null) el.setAttribute(k, v === true ? "" : String(v));
  }
  el.append(...children.filter((c): c is Node | string => c !== null && c !== false));
  return el;
}

const countries = new Intl.DisplayNames(["en"], { type: "region" });
const km = (n: number) => n.toLocaleString("en-US");
/** Half the Earth's circumference: a limit beyond this rules nothing out. */
const EVERYWHERE_KM = 20_015;
const limitText = (ms: number) =>
  hardKm(ms) >= EVERYWHERE_KM ? "could be anywhere" : `within ${km(shownLimitKm(ms))} km`;
const weekday = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
const bandName: Record<string, string> = { "🟦": "far", "🟨": "mid", "🟧": "near", "🟥": "close", "🟩": "found" };

interface Session {
  cities: City[];
  puzzle: Puzzle;
  daily: DailyPuzzle | null;
  game: Game;
  selected: string | null;
}

export async function startApp(root: HTMLElement, storage: Storage | null): Promise<void> {
  const store = createStore(storage);
  let session: Session | null = null;
  let map: WorldMap;

  const about = h("p", { class: "about" });
  const mapBox = h("div", { class: "map-box" });
  const panel = h("section", { class: "panel" });
  const spoken = h("p", { class: "spoken", "aria-live": "polite" });
  root.append(
    h("header", {}, h("h1", {}, "Six Pings"), about, h("button", { type: "button", class: "quiet", onclick: startPractice }, "How to play")),
    mapBox,
    panel,
    spoken,
    h("footer", {},
      "Ping times measured with ", h("a", { href: "https://globalping.io" }, "Globalping"),
      " against ", h("a", { href: "https://atlas.ripe.net" }, "RIPE Atlas"), " anchors. Map from ",
      h("a", { href: "https://www.naturalearthdata.com" }, "Natural Earth"), ".",
    ),
  );

  function open(next: Session): void {
    session = next;
    spoken.textContent = "";
    mapBox.replaceChildren();
    map = createMap(mapBox, next.cities, select);
    render();
    scrollTo(0, 0);
  }

  function startPractice(): void {
    open({ cities: practiceCities, puzzle: practicePuzzle, daily: null, game: newGame(), selected: practiceSteps[0].city });
  }

  async function startToday(): Promise<void> {
    store.markIntro();
    const date = dayKey(new Date());
    const daily = await loadPuzzle(date);
    if (daily) open({ cities, puzzle: daily, daily, game: store.game(date), selected: null });
    else showLate();
  }

  function showLate(): void {
    session = null;
    about.textContent = "";
    mapBox.replaceChildren();
    createMap(mapBox, cities, () => {});
    panel.replaceChildren(
      h("h2", {}, "Today's puzzle is late"),
      h("p", {}, "It has not been published yet, or your connection dropped. Try again in a while."),
      h("div", { class: "actions" },
        h("button", { type: "button", class: "main", onclick: startToday }, "Try again"),
        h("button", { type: "button", onclick: startPractice }, "Play the practice game")),
    );
  }

  const usedPings = (s: Session): UsedPing[] =>
    s.game.used.flatMap((id) => {
      const city = s.cities.find((c) => c.id === id);
      const ms = s.puzzle.pings[id];
      return city && ms != null ? [{ city, ms }] : [];
    });

  function select(id: string): void {
    const s = session;
    if (!s || !s.daily || s.game.status !== "playing") return;
    if (s.puzzle.pings[id] == null || s.game.used.includes(id)) return;
    s.selected = id;
    render();
  }

  function ping(): void {
    const s = session;
    if (!s?.selected) return;
    const before = s.game;
    const id = s.selected;
    s.game = play(before, s.puzzle, id);
    if (s.game === before) return;
    s.selected = s.daily ? null : (practiceSteps[s.game.used.length]?.city ?? null);
    if (s.daily) {
      store.save(s.daily.date, s.game);
      store.finish(s.daily.date, s.game);
    }
    render();
    const ms = s.puzzle.pings[id]!;
    const name = s.cities.find((c) => c.id === id)!.name;
    spoken.textContent = `${name}: ${Math.round(ms)} milliseconds, ${limitText(ms)}.`;
    const next = s.game.status === "playing" ? panel.querySelector<HTMLElement>("select, button.main") : panel.querySelector("h2");
    next?.focus({ preventScroll: s.game.status === "playing" });
  }

  function render(): void {
    const s = session;
    if (!s) return;
    const used = usedPings(s);
    const over = s.game.status !== "playing";
    about.replaceChildren(
      ...(s.daily
        ? [h("strong", {}, `No. ${s.daily.number}`), h("span", {}, weekday(s.daily.date)), h("span", {}, `Difficulty ${s.daily.difficulty} of 5`)]
        : [h("span", {}, "Practice")]),
    );
    map.update({
      used,
      disabled: s.cities.filter((c) => s.puzzle.pings[c.id] == null).map((c) => c.id),
      selected: s.selected,
      answer: over ? s.puzzle.answer : null,
    });
    const top = s.daily ? (over ? result(s, used) : chooser(s, used)) : lesson(s);
    const before = s.daily ? 1 : top.length; // in practice the buttons stay above the log, in reach on a phone
    panel.replaceChildren(...top.slice(0, before), log(s, used), ...top.slice(before));
  }

  function log(s: Session, used: UsedPing[]): HTMLElement {
    const rows = used.map(({ city, ms }) =>
      h("li", { class: bandName[band(ms, city.id === s.puzzle.answer)] },
        h("span", { class: "city" }, city.name),
        h("span", { class: "ms" }, `${Math.round(ms)} ms`),
        h("span", { class: "limit" }, limitText(ms))));
    const total = s.daily ? MAX_PINGS : practiceSteps.length;
    const empty = Array.from({ length: Math.max(0, total - rows.length) }, () => h("li", { class: "empty", "aria-hidden": "true" }));
    return h("ol", { class: "log", "aria-label": "Your pings" }, ...rows, ...empty);
  }

  function pingButton(s: Session): HTMLElement {
    const name = s.cities.find((c) => c.id === s.selected)?.name;
    return h("button", { type: "button", class: "main", disabled: !name, onclick: ping }, name ? `Ping from ${name}` : "Ping");
  }

  function chooser(s: Session, used: UsedPing[]): HTMLElement[] {
    const options = [...s.cities].sort((a, b) => a.name.localeCompare(b.name)).map((c) => {
      const silent = s.puzzle.pings[c.id] == null;
      const done = s.game.used.includes(c.id);
      const note = silent ? " (no reply today)" : done ? " (pinged)" : isRuledOut(c, used) ? " (ruled out)" : "";
      return h("option", { value: c.id, disabled: silent || done, selected: c.id === s.selected },
        `${c.name}, ${countries.of(c.country) ?? c.country}${note}`);
    });
    const picker = h("select", { id: "city" }, h("option", { value: "" }, "Tap the map or pick here"), ...options);
    picker.addEventListener("change", () => {
      s.selected = picker.value || null;
      // Changing the button in place keeps the list focused, so arrow keys go on working.
      const old = panel.querySelector("button.main");
      old?.replaceWith(pingButton(s));
      map.update({ used, disabled: options.filter((o) => o.disabled && !s.game.used.includes(o.value)).map((o) => o.value), selected: s.selected, answer: null });
    });
    return [h("div", { class: "choose" }, h("label", { for: "city" }, "Choose a city"), picker, pingButton(s))];
  }

  function lesson(s: Session): HTMLElement[] {
    const step = practiceSteps[s.game.used.length];
    const { title, text } = step ?? practiceDone;
    const today = h("button", { type: "button", class: step ? "quiet" : "main", onclick: startToday }, step ? "Skip practice" : "Play today's puzzle");
    return [h("div", { class: "lesson" }, h("h2", { tabindex: "-1" }, title), h("p", {}, text)), h("div", { class: "actions" }, step ? pingButton(s) : null, today)];
  }

  function result(s: Session, used: UsedPing[]): HTMLElement[] {
    const daily = s.daily!;
    const home = s.cities.find((c) => c.id === daily.answer)!;
    const won = s.game.status === "won";
    const slowest = used.filter((u) => u.city.id !== daily.answer).sort((a, b) => b.ms - a.ms)[0];
    const detour = slowest && hardKm(slowest.ms) / distanceKm(slowest.city, daily.server);
    const stats = store.stats();
    const most = Math.max(1, ...stats.wins);
    const newer = dayKey(new Date()) !== daily.date;
    const shared = h("p", { class: "shared", role: "status" });
    return [
      h("div", { class: "result" },
        h("h2", { tabindex: "-1" }, won ? `Found it in ${used.length}` : `It was ${home.name}`),
        h("p", {}, `The server is in ${daily.server.city}, run by ${daily.server.company}.`),
        slowest ? h("p", {}, `Your slowest ping, from ${slowest.city.name}, may have travelled up to ${detour!.toFixed(1)} times the straight-line distance.`) : null),
      h("div", { class: "actions" },
        h("button", { type: "button", class: "main", onclick: () => share(shareText(s.game, daily), shared) }, "Share result"),
        newer ? h("button", { type: "button", onclick: startToday }, "Play the new puzzle") : null),
      shared,
      h("div", { class: "stats" },
        h("p", {}, `${stats.played} played, streak of ${stats.streak}`),
        h("ol", { "aria-label": "Wins by number of pings" }, ...stats.wins.map((n) =>
          h("li", {}, h("span", { class: "bar", style: `width:${(n / most) * 100}%` }), h("span", {}, String(n)))))),
      newer ? null : h("p", { class: "next" }, "The next puzzle comes at midnight."),
    ].filter((x): x is Exclude<typeof x, null> => x !== null);
  }

  async function share(text: string, note: HTMLElement): Promise<void> {
    if (typeof navigator.share === "function" && matchMedia("(pointer: coarse)").matches) {
      try {
        await navigator.share({ text });
        return;
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      note.textContent = "Copied";
    } catch {
      note.textContent = text; // copying is blocked, so show it to copy by hand
    }
  }

  // Midnight passes while the page is open: finish the old puzzle first, then offer the new one.
  const checkDay = () => {
    const s = session;
    if (!s?.daily || s.daily.date === dayKey(new Date())) return;
    if (s.game.status !== "playing") render();
    else if (s.game.used.length === 0) void startToday();
  };
  setInterval(checkDay, 30_000);
  document.addEventListener("visibilitychange", checkDay);

  if (store.seenIntro()) await startToday();
  else startPractice();
}
