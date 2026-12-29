import cities from "./data/cities.json";
import { loadPuzzle } from "./load.ts";
import { createGauge } from "./gauge.ts";
import { HEAT_COLOR, createBoard, inkOn, type Board } from "./map/board.ts";
import { practiceCities, practiceDone, practicePuzzle, practiceSteps } from "./practice.ts";
import { dayKey } from "./rules/day.ts";
import { MAX_PINGS, newGame, play, restore } from "./rules/game.ts";
import { distanceKm, hardKm, isRuledOut, likelyKm, shownLimitKm } from "./rules/geo.ts";
import { shareText } from "./rules/share.ts";
import type { City, DailyPuzzle, Game, Puzzle, UsedPing } from "./rules/types.ts";
import { rankFor, warmth } from "./rules/warmth.ts";
import { createPlayer } from "./sound.ts";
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
const km = (n: number) => `${n.toLocaleString("en-US")} km`;
/** Half the Earth's circumference: a limit beyond this rules nothing out. */
const EVERYWHERE_KM = 20_015;
const limitText = (ms: number) => (hardKm(ms) >= EVERYWHERE_KM ? "could be anywhere" : `within ${km(shownLimitKm(ms))}`);
const likelyText = (ms: number) => `probably about ${km(Math.round(likelyKm(ms) / 100) * 100)}`;
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const weekday = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });

function untilMidnight(): string {
  const now = new Date();
  const left = Math.max(0, new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime());
  const two = (n: number) => String(Math.floor(n)).padStart(2, "0");
  return `${two(left / 3_600_000)}:${two((left / 60_000) % 60)}:${two((left / 1000) % 60)}`;
}

const SPEAKER = '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path fill="currentColor" d="M4 9.5v5h3.5L12 19V5L7.500 9.500z"/>';
const SOUND_ON = `${SPEAKER}<path d="M15.500 9a4.500 4.500 0 0 1 0 6M18.300 6.200a8.500 8.500 0 0 1 0 11.600"/></svg>`;
const SOUND_OFF = `${SPEAKER}<path d="M16 9.500l5 5M21 9.500l-5 5"/></svg>`;

interface Session {
  cities: City[];
  puzzle: Puzzle;
  daily: DailyPuzzle | null;
  game: Game;
  selected: string | null;
  /** A ping on its way. It is already spent, but its time is not shown yet. */
  flying: UsedPing | null;
}

export async function startApp(root: HTMLElement, storage: Storage | null): Promise<void> {
  const store = createStore(storage);
  const sound = createPlayer(() => store.sound());
  let session: Session | null = null;
  let board: Board | null = null;
  /** Goes up whenever the player opens something, so a slow download cannot replace it. */
  let visit = 0;

  const about = h("p", { class: "about" });
  const gauge = createGauge();
  const mute = h("button", { type: "button", class: "key", "aria-label": "Sound", onclick: toggleSound });
  const frame = h("div", { class: "frame" });
  const panel = h("section", { class: "shelf" });
  const spoken = h("p", { class: "spoken", "aria-live": "polite" });
  const stage = h("div", { class: "stage" },
    h("header", {},
      h("div", { class: "plate" }, h("h1", {}, "Six Pings"), about),
      h("div", { class: "keys" }, mute,
        h("button", { type: "button", class: "key", "aria-label": "How to play", onclick: () => { sound.play("key"); startPractice(); } }, "?")),
      gauge.el),
    frame,
    panel);
  root.append(
    stage,
    spoken,
    h("footer", {},
      "Real ping times, measured with ", h("a", { href: "https://globalping.io" }, "Globalping"),
      " against ", h("a", { href: "https://atlas.ripe.net" }, "RIPE Atlas"), " anchors. Map from ",
      h("a", { href: "https://www.naturalearthdata.com" }, "Natural Earth"), ".",
    ),
  );
  showSound();

  function showSound(): void {
    mute.innerHTML = store.sound() ? SOUND_ON : SOUND_OFF;
    mute.setAttribute("aria-pressed", String(store.sound()));
  }
  function toggleSound(): void {
    store.setSound(!store.sound());
    showSound();
    sound.play("key");
  }

  function newBoard(places: City[], cords: number): void {
    board?.destroy();
    gauge.rest();
    board = createBoard({ stage, frame, cities: places, cords, sound, onSelect: select, onPlug: (id) => void ping(id) });
  }

  function open(next: Omit<Session, "flying">): void {
    visit++;
    session = { ...next, flying: null };
    spoken.textContent = "";
    newBoard(next.cities, next.daily ? MAX_PINGS : practiceSteps.length);
    render();
    const last = usedPings(session).at(-1);
    if (last) showLast(session, last);
    if (last) board!.focus();
    else if (!next.daily) board!.look(next.cities.find((c) => c.id === practiceSteps[0].city)!);
    scrollTo(0, 0);
  }

  function showLast(s: Session, u: UsedPing): void {
    const { heat, word } = warmth(u.ms, u.city.id === s.puzzle.answer);
    gauge.show(u.ms);
    gauge.land(heat, word);
  }

  function startPractice(): void {
    open({ cities: practiceCities, puzzle: practicePuzzle, daily: null, game: newGame(), selected: null });
  }

  async function startToday(): Promise<void> {
    store.markIntro();
    const mine = ++visit;
    session = null;
    about.textContent = "";
    newBoard(cities, 0);
    panel.replaceChildren(h("p", { class: "say", role: "status" }, "Loading today's puzzle"));
    const date = dayKey(new Date());
    const daily = await loadPuzzle(date);
    if (mine !== visit) return;
    if (daily) open({ cities, puzzle: daily, daily, game: restore(daily, store.game(date)), selected: null });
    else showLate();
  }
  const playToday = () => {
    sound.play("key");
    void startToday();
  };

  function showLate(): void {
    panel.replaceChildren(
      h("div", { class: "say" },
        h("h2", {}, "Today's puzzle is late"),
        h("p", {}, "It has not been published yet, or your connection dropped. Try again in a while.")),
      h("div", { class: "actions" },
        h("button", { type: "button", class: "main", onclick: playToday }, "Try again"),
        h("button", { type: "button", class: "side", onclick: () => { sound.play("key"); startPractice(); } }, "Play the practice game")),
    );
  }

  const usedPings = (s: Session): UsedPing[] =>
    s.game.used.flatMap((id) => {
      const city = s.cities.find((c) => c.id === id);
      const ms = s.puzzle.pings[id];
      return city && ms != null ? [{ city, ms }] : [];
    });
  /** Cities that could still win: not ruled out, not pinged, not silent. */
  const stillIn = (s: Session, used: UsedPing[]): number =>
    s.cities.filter((c) => s.puzzle.pings[c.id] != null && !used.some((u) => u.city.id === c.id) && !isRuledOut(c, used)).length;

  function select(id: string): void {
    const s = session;
    if (!s?.daily || s.flying || s.game.status !== "playing") return;
    if (s.puzzle.pings[id] == null || s.game.used.includes(id)) return;
    s.selected = id;
    sound.play("lift");
    render();
  }

  async function ping(id: string): Promise<void> {
    const s = session;
    if (!s || s.flying) return;
    const after = play(s.game, s.puzzle, id);
    if (after === s.game) return;
    const u: UsedPing = { city: s.cities.find((c) => c.id === id)!, ms: s.puzzle.pings[id]! };
    // Saved before the show starts, so a reload mid-flight cannot win the ping back.
    if (s.daily) {
      store.save(s.daily.date, after);
      store.finish(s.daily.date, after);
    }
    s.flying = u;
    s.selected = id;
    render();
    gauge.show(0);
    await board!.connect(u, (part) => gauge.show(u.ms * part));
    if (session !== s) return;
    land(s, u, after);
  }

  function land(s: Session, u: UsedPing, after: Game): void {
    const before = stillIn(s, usedPings(s));
    s.game = after;
    s.flying = null;
    s.selected = null;
    render();
    board!.focus();
    showLast(s, u);

    const { heat, word } = warmth(u.ms, u.city.id === s.puzzle.answer);
    if (after.status === "won") sound.play("win", { pings: after.used.length });
    else if (after.status === "lost") sound.play("lose");
    else if (heat !== "found") {
      sound.play(heat);
      sound.play("relays", { out: before - stillIn(s, usedPings(s)) });
    }

    spoken.textContent = `${u.city.name}: ${Math.round(u.ms)} milliseconds. ${word}. ${heat === "found" ? "" : `${limitText(u.ms)}, ${likelyText(u.ms)}.`}`;
    const playing = after.status === "playing";
    panel.querySelector<HTMLElement>(playing ? "select, button.main" : "h2")?.focus({ preventScroll: true });
    if (!playing) scrollTo(0, 0);
  }

  function render(): void {
    const s = session;
    if (!s) return;
    const used = usedPings(s);
    const over = s.game.status !== "playing";
    about.replaceChildren(
      ...(s.daily
        ? [h("strong", {}, `No. ${s.daily.number}`), h("span", {}, weekday(s.daily.date)), level(s.daily.difficulty)]
        : [h("strong", {}, "Practice")]),
    );
    const board = showOnBoard(s, used);
    stage.classList.toggle("over", over && s.daily !== null);
    panel.replaceChildren(...(!s.daily ? lesson(s, used) : over ? result(s, used) : turn(s, used)));
    board();
  }

  /** Updates the board now, and returns a step to run once the shelf is drawn, so that cords find their holes. */
  function showOnBoard(s: Session, used: UsedPing[]): () => void {
    const over = s.game.status !== "playing";
    const update = () =>
      board!.update({
        used,
        disabled: s.cities.filter((c) => s.puzzle.pings[c.id] == null).map((c) => c.id),
        selected: s.selected,
        answer: over ? s.puzzle.answer : null,
        won: s.game.status === "won",
        only: s.daily ? null : (practiceSteps[s.game.used.length]?.city ?? null),
        locked: s.flying !== null,
      });
    update();
    return update;
  }

  const level = (n: number): HTMLElement =>
    h("span", { class: "level", role: "img", "aria-label": `Difficulty ${n} of 5` },
      "Difficulty", ...Array.from({ length: 5 }, (_, i) => h("i", { class: i < n ? "on" : false })));

  const row = (s: Session, { city, ms }: UsedPing, hole: boolean): HTMLElement => {
    const found = city.id === s.puzzle.answer;
    const color = HEAT_COLOR[warmth(ms, found).heat];
    return h("li", { style: `--cord:${color};--on:${inkOn(color)};--len:${city.name.length}` },
      hole ? h("span", { class: "hole" }) : null,
      h("span", { class: "ms" }, String(Math.round(ms)), h("small", {}, " ms")),
      h("span", { class: "city" }, h("span", {}, city.name)),
      h("span", { class: "limit" }, found ? "the closest city" : `${limitText(ms)}, ${likelyText(ms)}`));
  };

  /** One place on the shelf for every cord. The board reads where the holes are. */
  function shelf(s: Session, used: UsedPing[]): HTMLElement {
    const total = s.daily ? MAX_PINGS : practiceSteps.length;
    const rows = used.map((u) => row(s, u, true));
    const taken = new Set(used.map((u) => Math.max(0, board!.cordOf(u.city.id))));
    // Holes stay in cord order in the page, because the board counts them that way.
    const all = Array.from({ length: total }, (_, i) =>
      taken.has(i) ? rows[used.findIndex((u) => board!.cordOf(u.city.id) === i)]! : h("li", { class: "spare", "aria-hidden": "true" }, h("span", { class: "hole" })));
    return h("ol", { class: "cords", "aria-label": "Your pings" }, ...all);
  }

  function pingButton(s: Session, long = false): HTMLElement {
    const id = s.selected ?? (s.daily ? null : practiceSteps[s.game.used.length]?.city) ?? null;
    const name = s.cities.find((c) => c.id === id)?.name;
    if (s.flying) return h("button", { type: "button", class: "main", disabled: true, "aria-label": `Pinging ${name}` }, "Calling");
    return h("button", { type: "button", class: "main", disabled: !name, "aria-label": name && !long ? `Ping from ${name}` : null, onclick: () => void ping(id!) },
      long ? `Ping from ${name}` : "Ping");
  }

  function turn(s: Session, used: UsedPing[]): HTMLElement[] {
    const last = used.at(-1);
    const left = stillIn(s, used);
    const say = !last
      ? h("p", { class: "say" }, "A server is hidden near one of these sockets. Pull up a cord and plug into a city. Reach the closest city within six pings to win.")
      : h("p", { class: "say" },
          h("strong", {}, `${warmth(last.ms, false).word}.`),
          hardKm(last.ms) >= EVERYWHERE_KM
            ? " So slow that the server could be anywhere. "
            : ` The server is ${limitText(last.ms)} of ${last.city.name}. `,
          h("b", {}, `${count(stillIn(s, used.slice(0, -1)) - left, "city", "cities")} out, ${left} left.`),
          used.length <= 2 ? h("span", { class: "hint" }, "Bright lamps: probably about here. Dead lamps: ruled out.") : null);
    return [shelf(s, used), say, chooser(s, used)];
  }

  function chooser(s: Session, used: UsedPing[]): HTMLElement {
    const options = [...s.cities].sort((a, b) => a.name.localeCompare(b.name)).map((c) => {
      const silent = s.puzzle.pings[c.id] == null;
      const done = s.game.used.includes(c.id);
      const note = silent ? " (no reply today)" : done ? " (pinged)" : isRuledOut(c, used) ? " (ruled out)" : "";
      return h("option", { value: c.id, disabled: silent || done, selected: c.id === s.selected },
        `${c.name}, ${countries.of(c.country) ?? c.country}${note}`);
    });
    const picker = h("select", { id: "city", "aria-label": "Choose a city", disabled: s.flying !== null },
      h("option", { value: "" }, "City directory"), ...options);
    picker.addEventListener("change", () => {
      s.selected = picker.value || null;
      sound.play("lift");
      // Changing the button in place keeps the list focused, so arrow keys go on working.
      panel.querySelector("button.main")?.replaceWith(pingButton(s));
      showOnBoard(s, used);
      const city = s.cities.find((c) => c.id === s.selected);
      if (city) board!.look(city);
    });
    return h("div", { class: "choose" }, picker, pingButton(s));
  }

  function lesson(s: Session, used: UsedPing[]): HTMLElement[] {
    const step = practiceSteps[s.game.used.length];
    const { title, text } = step ?? practiceDone;
    return [
      shelf(s, used),
      h("div", { class: "say" }, h("h2", { tabindex: "-1" }, title), h("p", {}, text)),
      h("div", { class: "actions" },
        step ? pingButton(s, true) : null,
        h("button", { type: "button", class: step ? "plain" : "main", onclick: playToday }, step ? "Skip practice" : "Play today's puzzle")),
    ];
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
    const ticket = h("div", { class: "ticket" },
      h("div", { class: "verdict" },
        h("h2", { tabindex: "-1" }, won ? `Found it in ${used.length}` : `It was ${home.name}`),
        h("p", { class: "stamp" }, won ? rankFor(used.length) : "Line busy"),
        h("p", {}, `The server is in ${daily.server.city}, run by ${daily.server.company}.`),
        slowest ? h("p", {}, `Your slowest ping, from ${slowest.city.name}, may have travelled up to ${detour!.toFixed(1)} times the straight-line distance.`) : null),
      h("ol", { class: "calls", "aria-label": "Your pings" }, ...used.map((u) => row(s, u, false))),
      h("div", { class: "record" },
        h("p", {}, h("b", {}, String(stats.streak)), " day streak"),
        h("p", {}, h("b", {}, String(stats.played)), " played"),
        h("ol", { "aria-label": "Wins by number of pings" }, ...stats.wins.map((n, i) =>
          h("li", { class: won && i === used.length - 1 ? "today" : false },
            h("span", { class: "bar", style: `--part:${n / most}` }, String(n))))),
        h("div", { class: "actions" },
          newer ? h("button", { type: "button", class: "main newer", onclick: playToday }, "Play the new puzzle") : null,
          h("button", { type: "button", class: newer ? "side" : "main", onclick: () => { sound.play("key"); void share(shareText(s.game, daily), shared); } }, "Share result")),
        shared,
        newer ? null : h("p", { class: "next" }, "Next puzzle in ", h("b", { class: "clock" }, untilMidnight()))));
    return [ticket];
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
    const clock = panel.querySelector(".clock");
    if (clock) clock.textContent = untilMidnight();
    const s = session;
    if (!s?.daily || s.flying || s.daily.date === dayKey(new Date())) return;
    if (s.game.status !== "playing") {
      if (!panel.querySelector(".newer")) render();
    } else if (s.game.used.length === 0) void startToday();
  };
  setInterval(checkDay, 1000);
  document.addEventListener("visibilitychange", checkDay);

  // Focus moves by itself after each ping. Outline it only for people using the keyboard.
  const page = document.documentElement;
  addEventListener("pointerdown", () => page.classList.add("pointing"), true);
  addEventListener("keydown", () => page.classList.remove("pointing"), true);

  if (store.seenIntro()) await startToday();
  else startPractice();
}
