import cities from "./data/cities.json";
import { createDirectory, type Entry } from "./directory.ts";
import { count, h, nth } from "./dom.ts";
import { ExchangeError, createExchange, type Me, type Round } from "./exchange.ts";
import { createGauge } from "./gauge.ts";
import { createLanding, type Landing } from "./landing.ts";
import { HEAT_COLOR, createBoard, inkOn, type Board } from "./map/board.ts";
import { practiceCities, practiceDone, practicePuzzle, practiceSteps } from "./practice.ts";
import { createRoster } from "./roster.ts";
import { dayKey } from "./rules/day.ts";
import { MAX_PINGS, play } from "./rules/game.ts";
import { EVERYWHERE_KM, distanceKm, hardKm, isRuledOut, likelyKm, shownLimitKm } from "./rules/geo.ts";
import { shareText } from "./rules/share.ts";
import type { City, Difficulty, Game, UsedPing } from "./rules/types.ts";
import { rankFor, warmth } from "./rules/warmth.ts";
import { createPlayer } from "./sound.ts";
import { createStore } from "./store.ts";

const countries = new Intl.DisplayNames(["en"], { type: "region" });
const km = (n: number) => `${n.toLocaleString("en-US")} km`;
const limitText = (ms: number) => (hardKm(ms) >= EVERYWHERE_KM ? "could be anywhere" : `within ${km(shownLimitKm(ms))}`);
const likelyText = (ms: number) => `probably about ${km(Math.round(likelyKm(ms) / 100) * 100)}`;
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

type Kind = "practice" | "daily" | "free";

interface Session {
  kind: Kind;
  id: string;
  number: number | null;
  difficulty: Difficulty;
  /** An invented server, with times modelled on real pings. */
  simulated: boolean;
  cities: City[];
  /** Cities with no reply today. */
  silent: Set<string>;
  used: UsedPing[];
  status: Game["status"];
  end: Round["end"];
  selected: string | null;
  /** The city a ping is on its way from. */
  flying: City | null;
  /** The last ping did not get through. */
  /** Why the last ping did not go through. */
  dropped: false | "offline" | "too-fast";
}

/** What one ping changes. */
type After = Pick<Session, "used" | "status" | "end">;

function shotsOf(places: City[], used: Round["used"]): UsedPing[] {
  return used.flatMap(({ city, ms }) => {
    const at = places.find((c) => c.id === city);
    return at ? [{ city: at, ms }] : [];
  });
}

const fromRound = (kind: Kind, r: Round): Session => ({
  kind, id: r.id, number: r.number, difficulty: r.difficulty, simulated: r.simulated, cities, silent: new Set(r.silent),
  used: shotsOf(cities, r.used), status: r.status, end: r.end, selected: null, flying: null, dropped: false,
});

const newPractice = (): Session => ({
  kind: "practice", id: "practice", number: null, difficulty: 1, simulated: false, cities: practiceCities,
  silent: new Set(practiceCities.filter((c) => practicePuzzle.pings[c.id] == null).map((c) => c.id)),
  used: [], status: "playing", end: null, selected: null, flying: null, dropped: false,
});

/** Practice needs no server. */
function practicePing(s: Session, id: string): After {
  const g = play({ used: s.used.map((u) => u.city.id), status: "playing" }, practicePuzzle, id);
  const used = shotsOf(s.cities, g.used.map((city) => ({ city, ms: practicePuzzle.pings[city]! })));
  return { used, status: g.status, end: g.status === "playing" ? null : { answer: practicePuzzle.answer, server: practicePuzzle.server } };
}

export async function startApp(root: HTMLElement, storage: Storage | null, doFetch?: typeof fetch): Promise<void> {
  const store = createStore(storage);
  let exchange = createExchange(store.key(), doFetch);
  let me: Me | null = null;
  const sound = createPlayer(() => store.sound());
  let session: Session | null = null;
  let board: Board | null = null;
  let landing: Landing | null = null;
  /** Goes up whenever the player opens something, so a slow download cannot replace it. */
  let visit = 0;

  const about = h("p", { class: "about" });
  const gauge = createGauge();
  const roster = createRoster({
    exchange: () => exchange,
    date: () => dayKey(new Date()),
    me: () => me,
    sound,
    onMe(next) {
      me = next;
      showRecord();
    },
    onForget() {
      store.dropKey();
      exchange = createExchange(store.key(), doFetch);
      me = null;
      if (landing) showLanding();
      else void startToday();
    },
  });
  const directory = createDirectory({
    sound,
    onPick(id) {
      const s = session;
      if (!s || !canPing(s, id)) return;
      s.selected = id;
      sound.play("lift");
      showChoice(s);
      board!.look(s.cities.find((c) => c.id === id)!);
      panel.querySelector<HTMLElement>("button.main")?.focus({ preventScroll: true });
    },
  });
  const levers = {
    daily: h("button", { type: "button", onclick: () => playToday() }, "Today"),
    free: h("button", { type: "button", onclick: () => playFree() }, "Unlimited"),
  };
  const mute = h("button", { type: "button", class: "key", "aria-label": "Sound", onclick: toggleSound });
  const frame = h("div", { class: "frame" });
  const panel = h("section", { class: "shelf" });
  const spoken = h("p", { class: "spoken", "aria-live": "polite" });
  const stage = h("div", { class: "stage" },
    h("header", {},
      h("h1", {}, h("button", { type: "button", class: "home", onclick: () => { sound.play("key"); showLanding(); } }, "Six Pings")),
      h("div", { class: "desk" }, h("div", { class: "lever", role: "group", "aria-label": "Puzzles" }, levers.daily, levers.free), about),
      h("div", { class: "keys" }, mute,
        h("button", { type: "button", class: "key", "aria-label": "How to play", onclick: () => { sound.play("key"); startPractice(); } }, "?"),
        h("button", { type: "button", class: "key ranks", "aria-label": "Leaderboard", onclick: () => { sound.play("key"); roster.open(session?.kind === "free" ? "run" : "day"); } }, h("i"), h("i"), h("i"))),
      gauge.el),
    frame,
    panel);
  root.append(
    stage,
    spoken,
    roster.el,
    h("footer", {},
      "Ping times measured with ", h("a", { href: "https://globalping.io" }, "Globalping"),
      " against ", h("a", { href: "https://atlas.ripe.net" }, "RIPE Atlas"), " anchors, or modelled on those where a puzzle says simulated. Map from ",
      h("a", { href: "https://www.naturalearthdata.com" }, "Natural Earth"), ". Sounds made with ", h("a", { href: "https://elevenlabs.io" }, "ElevenLabs"), ".",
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

  function showLanding(): void {
    visit++;
    session = null;
    board?.destroy();
    board = null;
    landing?.destroy();
    stage.hidden = true;
    landing = createLanding({
      date: dayKey(new Date()),
      exchange: () => exchange,
      onToday: playToday,
      onFree: playFree,
      onPractice: () => { sound.play("key"); startPractice(); },
      onRanks: () => { sound.play("key"); roster.open("day"); },
    });
    root.prepend(landing.el);
    scrollTo(0, 0);
  }
  /** The game has to be on the page before its board is made, because the board measures it. */
  function leaveLanding(): void {
    if (!landing) return;
    landing.destroy();
    landing = null;
    stage.hidden = false;
    scrollTo(0, 0);
  }

  function newBoard(places: City[], cords: number): void {
    board?.destroy();
    gauge.rest();
    board = createBoard({ stage, frame, cities: places, cords, sound, onSelect: select, onPlug: (id) => void ping(id) });
  }

  function open(next: Session): void {
    leaveLanding();
    visit++;
    session = next;
    spoken.textContent = "";
    showLever(next.kind);
    newBoard(next.cities, next.kind === "practice" ? practiceSteps.length : MAX_PINGS);
    render();
    const last = next.used.at(-1);
    if (last) showLast(next, last);
    if (last) board!.focus();
    else if (next.kind === "practice") board!.look(next.cities.find((c) => c.id === practiceSteps[0].city)!);
    scrollTo(0, 0);
  }

  function showLever(kind: Kind): void {
    levers.daily.setAttribute("aria-pressed", String(kind === "daily"));
    levers.free.setAttribute("aria-pressed", String(kind === "free"));
  }

  const isFound = (s: Session, u: UsedPing): boolean => s.status === "won" && u.city.id === s.end?.answer;

  function showLast(s: Session, u: UsedPing): void {
    const { heat, word } = warmth(u.ms, isFound(s, u));
    gauge.show(u.ms);
    gauge.land(heat, word);
  }

  const startPractice = () => open(newPractice());

  async function load(kind: "daily" | "free", wait: string, ask: () => Promise<Round>): Promise<void> {
    leaveLanding();
    store.markIntro();
    const mine = ++visit;
    session = null;
    about.textContent = "";
    stage.classList.remove("over");
    showLever(kind);
    newBoard(cities, 0);
    panel.replaceChildren(h("p", { class: "say", role: "status" }, wait));
    let round: Round | null = null;
    let trouble = "";
    try {
      // The record is only an extra, so the puzzle opens without it.
      [round] = await Promise.all([ask(), refreshMe()]);
    } catch (e) {
      trouble = e instanceof ExchangeError ? e.message : "offline";
    }
    if (mine !== visit) return;
    if (round) open(fromRound(kind, round));
    else showLate(kind, trouble);
  }
  const startToday = () => load("daily", "Loading today's puzzle", () => exchange.round(dayKey(new Date())));
  const startFree = () => load("free", "Loading a puzzle", () => exchange.next());
  const playToday = () => {
    sound.play("key");
    void startToday();
  };
  const playFree = () => {
    sound.play("key");
    void startFree();
  };

  async function refreshMe(): Promise<void> {
    try {
      me = await exchange.me(dayKey(new Date()));
    } catch {
      // The record stays as it was.
    }
  }

  function showLate(kind: "daily" | "free", trouble: string): void {
    const [title, text] =
      trouble === "offline" ? ["The exchange did not answer", "Your connection may have dropped. Try again in a moment."]
      : trouble === "too-fast" ? ["Too many calls", "Your connection has sent a lot of them. Wait a minute, then try again."]
      : trouble === "not-open" ? ["That day is not open", "Check the date on this device, then try again."]
      : kind === "daily" ? ["Today's puzzle is late", "It has not been published yet. Try again in a while."]
      : ["No puzzles to play", "None have been published yet. Try again in a while."];
    panel.replaceChildren(
      h("div", { class: "say" }, h("h2", {}, title), h("p", {}, text)),
      h("div", { class: "actions" },
        h("button", { type: "button", class: "main", onclick: kind === "daily" ? playToday : playFree }, "Try again"),
        h("button", { type: "button", class: "side", onclick: () => { sound.play("key"); startPractice(); } }, "Play the practice game")),
    );
  }

  /** Cities that could still win: not ruled out, not pinged, not silent. */
  const stillIn = (s: Session, used: UsedPing[]): number =>
    s.cities.filter((c) => !s.silent.has(c.id) && !used.some((u) => u.city.id === c.id) && !isRuledOut(c, used)).length;
  const canPing = (s: Session, id: string): boolean =>
    s.status === "playing" && !s.flying && !s.silent.has(id) && !s.used.some((u) => u.city.id === id);

  function select(id: string): void {
    const s = session;
    if (!s || s.kind === "practice" || !canPing(s, id)) return;
    s.selected = id;
    sound.play("lift");
    if (s.dropped) render();
    else showChoice(s);
  }

  async function ping(id: string): Promise<void> {
    const s = session;
    if (!s || !canPing(s, id)) return;
    const city = s.cities.find((c) => c.id === id)!;
    s.flying = city;
    s.selected = id;
    s.dropped = false;
    render();
    let after: After;
    try {
      // The server counts the ping before the show starts, so a reload mid-flight cannot win it back.
      const r = s.kind === "practice" ? practicePing(s, id) : await exchange.ping(s.id, id);
      after = "id" in r ? fromRound(s.kind, r as Round) : (r as After);
    } catch (e) {
      if (session !== s) return;
      s.flying = null;
      const busy = e instanceof ExchangeError && e.message === "too-fast";
      if (e instanceof ExchangeError && e.message !== "offline" && !busy) {
        // This game went on somewhere else, such as in another tab. Show it as it is now.
        void (s.kind === "daily" ? startToday() : startFree());
        return;
      }
      s.dropped = busy ? "too-fast" : "offline";
      render();
      return;
    }
    if (session !== s) return;
    const u = after.used.find((x) => x.city.id === id)!;
    const record = after.status === "playing" || s.kind === "practice" ? null : refreshMe();
    gauge.show(0);
    await board!.connect(u, (part) => gauge.show(u.ms * part));
    if (session !== s) return;
    land(s, u, after);
    await record;
    if (record && session === s) showRecord();
  }

  function land(s: Session, u: UsedPing, after: After): void {
    const before = stillIn(s, s.used);
    Object.assign(s, after, { flying: null, selected: null });
    render();
    board!.focus();
    showLast(s, u);

    const { heat, word } = warmth(u.ms, isFound(s, u));
    if (s.status === "won") sound.play("win", { pings: s.used.length });
    else if (s.status === "lost") sound.play("lose");
    else if (heat !== "found") {
      sound.play(heat);
      sound.play("relays", { out: before - stillIn(s, s.used) });
    }

    spoken.textContent = `${u.city.name}: ${Math.round(u.ms)} milliseconds. ${word}. ${heat === "found" ? "" : `${limitText(u.ms)}, ${likelyText(u.ms)}.`}`;
    const playing = s.status === "playing";
    panel.querySelector<HTMLElement>(playing ? ".drawer-key, button.main" : "h2")?.focus({ preventScroll: true });
    if (!playing) scrollTo(0, 0);
  }

  function render(): void {
    const s = session;
    if (!s) return;
    const over = s.status !== "playing";
    const run = me?.run ?? 0;
    about.replaceChildren(
      ...(s.kind === "practice" ? [h("strong", {}, "Practice")]
        : s.kind === "daily" ? [h("strong", {}, `No. ${s.number}`), h("span", {}, weekday(s.id)), level(s.difficulty), mark(s)]
        : [run > 0 && !over ? h("span", {}, `${run} won in a row`) : "", level(s.difficulty), mark(s)]),
    );
    const board = showOnBoard(s);
    stage.classList.toggle("over", over && s.kind !== "practice");
    panel.replaceChildren(...(s.kind === "practice" ? lesson(s) : over ? [result(s)] : turn(s)));
    board();
  }

  /** Updates the board now, and returns a step to run once the shelf is drawn, so that cords find their holes. */
  function showOnBoard(s: Session): () => void {
    const update = () =>
      board!.update({
        used: s.used,
        disabled: [...s.silent],
        selected: s.selected,
        answer: s.end?.answer ?? null,
        won: s.status === "won",
        only: s.kind === "practice" ? (practiceSteps[s.used.length]?.city ?? null) : null,
        locked: s.flying !== null,
      });
    update();
    return update;
  }

  const mark = (s: Session): HTMLElement | string => (s.simulated ? h("span", {}, "Simulated") : "");
  const level = (n: number): HTMLElement =>
    h("span", { class: "level", role: "img", "aria-label": `Difficulty ${n} of 5` },
      "Difficulty", ...Array.from({ length: 5 }, (_, i) => h("i", { class: i < n ? "on" : false })));

  const row = (s: Session, u: UsedPing, hole: boolean): HTMLElement => {
    const { city, ms } = u;
    const found = isFound(s, u);
    const color = HEAT_COLOR[warmth(ms, found).heat];
    return h("li", { style: `--cord:${color};--on:${inkOn(color)};--len:${city.name.length}` },
      hole ? h("span", { class: "hole" }) : null,
      h("span", { class: "ms" }, String(Math.round(ms)), h("small", {}, " ms")),
      h("span", { class: "city" }, h("span", {}, city.name)),
      h("span", { class: "limit" }, found ? "the closest city" : `${limitText(ms)}, ${likelyText(ms)}`));
  };

  /** One place on the shelf for every cord. The board reads where the holes are. */
  function shelf(s: Session): HTMLElement {
    const { used } = s;
    const total = s.kind === "practice" ? practiceSteps.length : MAX_PINGS;
    const rows = used.map((u) => row(s, u, true));
    const taken = new Set(used.map((u) => Math.max(0, board!.cordOf(u.city.id))));
    // Holes stay in cord order in the page, because the board counts them that way.
    const all = Array.from({ length: total }, (_, i) =>
      taken.has(i) ? rows[used.findIndex((u) => board!.cordOf(u.city.id) === i)]! : h("li", { class: "spare", "aria-hidden": "true" }, h("span", { class: "hole" })));
    return h("ol", { class: "cords", "aria-label": "Your pings" }, ...all);
  }

  function pingButton(s: Session, long = false): HTMLElement {
    const id = s.selected ?? (s.kind === "practice" ? practiceSteps[s.used.length]?.city : null) ?? null;
    const name = s.cities.find((c) => c.id === id)?.name;
    if (s.flying) return h("button", { type: "button", class: "main", disabled: true, "aria-label": `Pinging ${s.flying.name}` }, "Calling");
    return h("button", { type: "button", class: "main", disabled: !name, "aria-label": name && !long ? `Ping from ${name}` : null, onclick: () => void ping(id!) },
      long ? `Ping from ${name}` : "Ping");
  }

  function turn(s: Session): HTMLElement[] {
    const { used } = s;
    const last = used.at(-1);
    const left = stillIn(s, used);
    const say = s.dropped === "too-fast"
      ? h("p", { class: "say", role: "status" }, h("strong", {}, "The exchange is holding you."), " Too many calls from your connection. Wait a minute, then try the same city again. It has not cost a ping.")
      : s.dropped
      ? h("p", { class: "say", role: "status" }, h("strong", {}, "The line dropped."), " Try the same city again. It will not cost a second ping.")
      : !last
      ? h("p", { class: "say" }, "A server is hidden near one of these sockets. Pull up a cord and plug into a city. Reach the closest city within six pings to win.")
      : h("p", { class: "say" },
          h("strong", {}, `${warmth(last.ms, false).word}.`),
          hardKm(last.ms) >= EVERYWHERE_KM
            ? " So slow that the server could be anywhere. "
            : ` The server is ${limitText(last.ms)} of ${last.city.name}. `,
          h("b", {}, `${count(stillIn(s, used.slice(0, -1)) - left, "city", "cities")} out, ${left} left.`),
          used.length <= 2 ? h("span", { class: "hint" }, "Bright land: probably about here. Dark land: ruled out.") : null);
    return [shelf(s), say, chooser(s)];
  }

  function entriesOf(s: Session): Entry[] {
    return s.cities.map((c): Entry => {
      const u = s.used.find((x) => x.city.id === c.id);
      const color = u && HEAT_COLOR[warmth(u.ms, isFound(s, u)).heat];
      return {
        id: c.id, name: c.name, country: countries.of(c.country) ?? c.country,
        kind: u ? "used" : s.silent.has(c.id) ? "silent" : isRuledOut(c, s.used) ? "out" : "open",
        ...(u && color ? { ping: { ms: u.ms, color, ink: inkOn(color) } } : {}),
      };
    });
  }

  function chooser(s: Session): HTMLElement {
    directory.update({ entries: entriesOf(s), selected: s.selected, disabled: s.flying !== null });
    return h("div", { class: "choose" }, directory.el, pingButton(s));
  }

  /** Shows a new choice without drawing the whole shelf again. */
  function showChoice(s: Session): void {
    directory.update({ entries: entriesOf(s), selected: s.selected, disabled: s.flying !== null });
    panel.querySelector("button.main")?.replaceWith(pingButton(s));
    showOnBoard(s);
  }

  function lesson(s: Session): HTMLElement[] {
    const step = practiceSteps[s.used.length];
    const { title, text } = step ?? practiceDone;
    return [
      shelf(s),
      h("div", { class: "say" }, h("h2", { tabindex: "-1" }, title), h("p", {}, text)),
      h("div", { class: "actions" },
        step ? pingButton(s, true) : null,
        h("button", { type: "button", class: step ? "plain" : "main", onclick: playToday }, step ? "Skip practice" : "Play today's puzzle")),
    ];
  }

  function result(s: Session): HTMLElement {
    const { used } = s;
    const { answer, server } = s.end!;
    const home = s.cities.find((c) => c.id === answer);
    const won = s.status === "won";
    const slowest = used.filter((u) => u.city.id !== answer).sort((a, b) => b.ms - a.ms)[0];
    const detour = slowest && hardKm(slowest.ms) / distanceKm(slowest.city, server);
    return h("div", { class: "ticket" },
      h("div", { class: "verdict" },
        h("h2", { tabindex: "-1" }, won ? `Found it in ${used.length}` : `It was ${home?.name ?? server.city}`),
        h("p", { class: "stamp" }, won ? rankFor(used.length) : "Line busy"),
        h("p", {}, s.simulated ? `This server is invented. It would stand near ${server.city}, and its times follow the pattern of real pings.` : `The server is in ${server.city}, run by ${server.company}.`),
        slowest && !s.simulated ? h("p", {}, `Your slowest ping, from ${slowest.city.name}, may have travelled up to ${detour!.toFixed(1)} times the straight-line distance.`) : null),
      h("ol", { class: "calls", "aria-label": "Your pings" }, ...used.map((u) => row(s, u, false))),
      record(s));
  }

  /** Redraws only the record, so the ticket is not printed again. */
  function showRecord(): void {
    const old = panel.querySelector(".record");
    // A note such as "Copied" stays where it is.
    const note = old?.querySelector(".shared")?.textContent ?? "";
    if (!session || !old) return;
    const next = record(session);
    next.querySelector(".shared")!.textContent = note;
    old.replaceWith(next);
  }

  function record(s: Session): HTMLElement {
    const won = s.status === "won";
    const newer = s.kind === "daily" && dayKey(new Date()) !== s.id;
    const shared = h("p", { class: "shared", role: "status" });
    const place = h("span", { class: "place" });
    const kind = s.kind === "daily" ? "day" : "run";
    if (won && me?.name) void showPlace(place, kind, s);
    const button = (style: "main" | "side", text: string, go: () => void) => h("button", { type: "button", class: style, onclick: go }, text);
    const press = (go: () => void) => () => { sound.play("key"); go(); };
    const shareButton = (style: "main" | "side") => button(style, "Share result", press(() => void share(shareText(s), shared)));
    const wins = me?.wins ?? Array<number>(MAX_PINGS).fill(0);
    const most = Math.max(1, ...wins);
    const facts = s.kind === "daily"
      ? [h("p", {}, h("b", {}, String(me?.streak ?? 0)), " day streak"),
         h("p", {}, h("b", {}, String(me?.played ?? 0)), " played"),
         h("ol", { "aria-label": "Wins by number of pings" }, ...wins.map((n, i) =>
           h("li", { class: won && i === s.used.length - 1 ? "today" : false },
             h("span", { class: "bar", style: `--part:${n / most}` }, String(n)))))]
      : [h("p", {}, h("b", {}, String(me?.run ?? 0)), " in a row"),
         h("p", {}, h("b", {}, String(me?.bestRun ?? 0)), " best run")];
    return h("div", { class: "record" },
      ...facts,
      won && me && !me.name ? roster.nameForm() : null,
      h("div", { class: "actions" },
        newer ? h("button", { type: "button", class: "main newer", onclick: playToday }, "Play the new puzzle") : null,
        s.kind === "free" ? button("main", "Next puzzle", playFree) : null,
        shareButton(newer || s.kind === "free" ? "side" : "main"),
        h("div", { class: "pair" },
          button("side", "Leaderboard", press(() => roster.open(kind))),
          s.kind === "daily" ? button("side", "Play unlimited", playFree) : null)),
      place,
      shared,
      s.kind === "free" || newer ? null : h("p", { class: "next" }, "Next puzzle in ", h("b", { class: "clock" }, untilMidnight())));
  }

  async function showPlace(el: HTMLElement, kind: "day" | "run", s: Session): Promise<void> {
    try {
      const { rows } = await exchange.board(kind, kind === "day" ? s.id : dayKey(new Date()));
      const mine = rows.find((r) => r.you);
      if (mine) el.textContent = kind === "day" ? `${nth(mine.rank)} today` : `${nth(mine.rank)} longest run`;
    } catch {
      // The place is only an extra.
    }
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
    if (s?.kind !== "daily" || s.flying || s.id === dayKey(new Date())) return;
    if (s.status !== "playing") {
      if (!panel.querySelector(".newer")) showRecord();
    } else if (s.used.length === 0) void startToday();
  };
  setInterval(checkDay, 1000);
  document.addEventListener("visibilitychange", checkDay);

  // Focus moves by itself after each ping. Outline it only for people using the keyboard.
  const page = document.documentElement;
  addEventListener("pointerdown", () => page.classList.add("pointing"), true);
  addEventListener("keydown", () => page.classList.remove("pointing"), true);

  if (store.seenIntro()) await startToday();
  else showLanding();
}
