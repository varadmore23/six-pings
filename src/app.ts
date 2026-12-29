import cities from "./data/cities.json";
import { loadPuzzle } from "./load.ts";
import { calm, createGlobe, type Globe } from "./map/globe.ts";
import { flightMs } from "./map/rings.ts";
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
  /** True for the one render after a ping lands. */
  landed: boolean;
}

export async function startApp(root: HTMLElement, storage: Storage | null): Promise<void> {
  const store = createStore(storage);
  const sound = createPlayer(() => store.sound());
  let session: Session | null = null;
  let globe: Globe | null = null;
  /** Goes up whenever the player opens something, so a slow download cannot replace it. */
  let visit = 0;

  const about = h("p", { class: "about" });
  const mute = h("button", { type: "button", class: "round", "aria-label": "Sound", onclick: toggleSound });
  const box = h("div", { class: "globe-box" });
  const reveal = h("div", { class: "reveal", "aria-hidden": "true" });
  const panel = h("section", { class: "dock" });
  const spoken = h("p", { class: "spoken", "aria-live": "polite" });
  root.append(
    h("div", { class: "stage" },
      h("header", {},
        h("div", {}, h("h1", {}, "Six Pings"), about),
        mute,
        h("button", { type: "button", class: "round", "aria-label": "How to play", onclick: () => { sound.play("start"); startPractice(); } }, "?")),
      h("div", { class: "sky" }, box, reveal),
      panel),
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
    sound.play("select");
  }

  function newGlobe(places: City[]): Globe {
    globe?.destroy();
    reveal.className = "reveal";
    globe = createGlobe(box, places, select);
    return globe;
  }

  function open(next: Omit<Session, "flying" | "landed">): void {
    visit++;
    session = { ...next, flying: null, landed: false };
    spoken.textContent = "";
    newGlobe(next.cities);
    render();
    if (next.game.used.length > 0) globe!.focus();
    else if (!next.daily) globe!.look(next.cities.find((c) => c.id === next.selected)!);
    scrollTo(0, 0);
  }

  function startPractice(): void {
    open({ cities: practiceCities, puzzle: practicePuzzle, daily: null, game: newGame(), selected: practiceSteps[0].city });
  }

  async function startToday(): Promise<void> {
    store.markIntro();
    const mine = ++visit;
    session = null;
    about.textContent = "";
    newGlobe(cities);
    panel.replaceChildren(h("p", { class: "say", role: "status" }, "Loading today's puzzle"));
    const date = dayKey(new Date());
    const daily = await loadPuzzle(date);
    if (mine !== visit) return;
    if (daily) open({ cities, puzzle: daily, daily, game: restore(daily, store.game(date)), selected: null });
    else showLate();
  }
  const playToday = () => {
    sound.play("start");
    void startToday();
  };

  function showLate(): void {
    panel.replaceChildren(
      h("h2", {}, "Today's puzzle is late"),
      h("p", { class: "say" }, "It has not been published yet, or your connection dropped. Try again in a while."),
      h("div", { class: "actions" },
        h("button", { type: "button", class: "main", onclick: playToday }, "Try again"),
        h("button", { type: "button", class: "side", onclick: () => { sound.play("start"); startPractice(); } }, "Play the practice game")),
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
    sound.play("select");
    render();
  }

  async function ping(): Promise<void> {
    const s = session;
    if (!s?.selected || s.flying) return;
    const id = s.selected;
    const after = play(s.game, s.puzzle, id);
    if (after === s.game) return;
    const u: UsedPing = { city: s.cities.find((c) => c.id === id)!, ms: s.puzzle.pings[id]! };
    // Saved before the show starts, so a reload mid-flight cannot win the ping back.
    if (s.daily) {
      store.save(s.daily.date, after);
      store.finish(s.daily.date, after);
    }
    s.flying = u;
    render();
    if (!calm()) {
      sound.play("launch", { seconds: (150 + flightMs(u.ms)) / 1000 });
      reveal.className = "reveal counting";
    }
    await globe!.ping(u, (part) => {
      reveal.textContent = `${Math.round(u.ms * part)} ms`;
    });
    if (session !== s) return;
    land(s, u, after);
  }

  function land(s: Session, u: UsedPing, after: Game): void {
    const { heat, word } = warmth(u.ms, u.city.id === s.puzzle.answer);
    s.game = after;
    s.flying = null;
    s.landed = true;
    s.selected = s.daily ? null : (practiceSteps[after.used.length]?.city ?? null);
    render();
    s.landed = false;
    globe!.focus();

    const ms = `${Math.round(u.ms)} ms`;
    reveal.replaceChildren(h("span", {}, word), h("small", {}, ms));
    reveal.className = `reveal landed ${heat}`;
    if (after.status === "won") {
      sound.play("win", { pings: after.used.length });
      globe!.celebrate(u.city);
    } else if (after.status === "lost") sound.play("lose");
    else if (heat !== "found") sound.play(heat);

    spoken.textContent = `${u.city.name}: ${Math.round(u.ms)} milliseconds. ${word} ${heat === "found" ? "" : `${limitText(u.ms)}, ${likelyText(u.ms)}.`}`;
    const playing = after.status === "playing";
    panel.querySelector<HTMLElement>(playing ? "select, button.main" : "h2")?.focus({ preventScroll: playing });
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
    showOnGlobe(s, used);
    panel.replaceChildren(...(!s.daily ? lesson(s, used) : over ? result(s, used) : turn(s, used)));
  }

  function showOnGlobe(s: Session, used: UsedPing[]): void {
    globe!.update({
      used,
      disabled: s.cities.filter((c) => s.puzzle.pings[c.id] == null).map((c) => c.id),
      selected: s.selected,
      answer: s.game.status !== "playing" ? s.puzzle.answer : null,
    });
  }

  const level = (n: number): HTMLElement =>
    h("span", { class: "level", role: "img", "aria-label": `Difficulty ${n} of 5` },
      "Difficulty", ...Array.from({ length: 5 }, (_, i) => h("i", { class: i < n ? "on" : false })));

  function log(s: Session, used: UsedPing[]): HTMLElement {
    const rows = used.map(({ city, ms }, i) => {
      const found = city.id === s.puzzle.answer;
      const fresh = s.landed && i === used.length - 1;
      return h("li", { class: `${warmth(ms, found).heat}${fresh ? " fresh" : ""}` },
        h("span", { class: "ms" }, String(Math.round(ms)), h("small", {}, " ms")),
        h("span", { class: "city" }, city.name),
        h("span", { class: "limit" }, found ? "the closest city" : `${limitText(ms)}, ${likelyText(ms)}`));
    });
    const total = s.daily ? MAX_PINGS : practiceSteps.length;
    const empty = Array.from({ length: Math.max(0, total - rows.length) }, (_, i) =>
      h("li", { class: `empty${s.flying && i === 0 ? " waiting" : ""}`, "aria-hidden": "true" }));
    return h("ol", { class: "log", "aria-label": "Your pings" }, ...rows, ...empty);
  }

  function pingButton(s: Session): HTMLElement {
    if (s.flying) return h("button", { type: "button", class: "main", disabled: true }, `Pinging ${s.flying.city.name}`);
    const name = s.cities.find((c) => c.id === s.selected)?.name;
    return h("button", { type: "button", class: "main", disabled: !name, onclick: ping }, name ? `Ping from ${name}` : "Pick a city to ping");
  }

  function turn(s: Session, used: UsedPing[]): HTMLElement[] {
    const last = used.at(-1);
    const left = stillIn(s, used);
    const say = !last
      ? h("p", { class: "say" }, "A server is hidden near one of these cities. Ping that city to win.")
      : h("p", { class: "say" },
          h("strong", { class: warmth(last.ms, false).heat }, `${warmth(last.ms, false).word}.`),
          hardKm(last.ms) >= EVERYWHERE_KM
            ? " So slow that the server could be anywhere. "
            : ` The server is ${limitText(last.ms)} of ${last.city.name}. `,
          h("b", {}, `${count(stillIn(s, used.slice(0, -1)) - left, "city", "cities")} out, ${left} left.`));
    return [say, log(s, used), used.length ? key() : null, chooser(s, used)].filter((x): x is HTMLElement => x !== null);
  }

  const key = (): HTMLElement =>
    h("p", { class: "key" }, h("i", { class: "pink" }), "probably about here", h("i", { class: "dark" }), "ruled out");

  function chooser(s: Session, used: UsedPing[]): HTMLElement {
    const options = [...s.cities].sort((a, b) => a.name.localeCompare(b.name)).map((c) => {
      const silent = s.puzzle.pings[c.id] == null;
      const done = s.game.used.includes(c.id);
      const note = silent ? " (no reply today)" : done ? " (pinged)" : isRuledOut(c, used) ? " (ruled out)" : "";
      return h("option", { value: c.id, disabled: silent || done, selected: c.id === s.selected },
        `${c.name}, ${countries.of(c.country) ?? c.country}${note}`);
    });
    const picker = h("select", { id: "city", "aria-label": "Choose a city", disabled: s.flying !== null },
      h("option", { value: "" }, "Tap the globe or pick a city"), ...options);
    picker.addEventListener("change", () => {
      s.selected = picker.value || null;
      sound.play("select");
      // Changing the button in place keeps the list focused, so arrow keys go on working.
      panel.querySelector("button.main")?.replaceWith(pingButton(s));
      showOnGlobe(s, used);
      const city = s.cities.find((c) => c.id === s.selected);
      if (city) globe!.look(city);
    });
    return h("div", { class: "choose" }, picker, pingButton(s));
  }

  function lesson(s: Session, used: UsedPing[]): HTMLElement[] {
    const step = practiceSteps[s.game.used.length];
    const { title, text } = step ?? practiceDone;
    return [
      h("h2", { tabindex: "-1" }, title),
      h("p", { class: "say" }, text),
      log(s, used),
      h("div", { class: "actions" },
        step ? pingButton(s) : null,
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
    return [
      h("div", { class: `verdict ${won ? "won" : "lost"}` },
        h("h2", { tabindex: "-1" }, won ? `${rankFor(used.length)}! Found it in ${used.length}` : `So close! It was ${home.name}`),
        h("p", { class: "say" }, `The server is in ${daily.server.city}, run by ${daily.server.company}.`)),
      log(s, used),
      h("div", { class: "actions" },
        newer ? h("button", { type: "button", class: "main newer", onclick: playToday }, "Play the new puzzle") : null,
        h("button", { type: "button", class: newer ? "side" : "main", onclick: () => { sound.play("tap"); void share(shareText(s.game, daily), shared); } }, "Share result")),
      shared,
      h("div", { class: "stats" },
        h("p", { class: "streak" }, h("b", {}, String(stats.streak)), " day streak"),
        h("p", { class: "streak" }, h("b", {}, String(stats.played)), " played"),
        h("ol", { "aria-label": "Wins by number of pings" }, ...stats.wins.map((n, i) =>
          h("li", { class: won && i === used.length - 1 ? "today" : false },
            h("span", { class: "bar", style: `--part:${n / most}` }, String(n)))))),
      slowest ? h("p", { class: "fact" }, `Your slowest ping, from ${slowest.city.name}, may have travelled up to ${detour!.toFixed(1)} times the straight-line distance.`) : null,
      newer ? null : h("p", { class: "next" }, "Next puzzle in ", h("b", { class: "clock" }, untilMidnight())),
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
