import { h } from "./dom.ts";
import type { Player } from "./sound.ts";

// The exchange's card index of cities: a drawer that rises over the shelf, with a line to search it.

export interface Entry {
  id: string;
  name: string;
  country: string;
  /** What can still be done with it. Pinged and silent cities cannot be chosen. */
  kind: "open" | "out" | "used" | "silent";
  /** For a pinged city: its time, and the colour of its cord with the lettering that goes on it. */
  ping?: { ms: number; color: string; ink: string };
}
export interface Group {
  kind: Entry["kind"];
  entries: Entry[];
}

const TITLES: Record<Entry["kind"], string> = { open: "Still possible", out: "Ruled out", used: "Pinged", silent: "No reply today" };
const canChoose = (e: Entry): boolean => e.kind === "open" || e.kind === "out";

const plain = (text: string): string => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

/** Groups the cities that fit what was typed. Names that begin with it come first. */
export function find(all: Entry[], typed: string): Group[] {
  const q = plain(typed);
  const rank = (e: Entry): number => {
    const name = plain(e.name);
    if (name.startsWith(q)) return 0;
    if (` ${name} ${plain(e.country)}`.includes(` ${q}`)) return 1;
    return name.includes(q) ? 2 : 3;
  };
  const fits = all.map((e) => ({ e, r: rank(e) })).filter((x) => x.r < 3);
  fits.sort((a, b) => a.r - b.r || a.e.name.localeCompare(b.e.name));
  return (Object.keys(TITLES) as Entry["kind"][])
    .map((kind) => ({ kind, entries: fits.filter((x) => x.e.kind === kind).map((x) => x.e) }))
    .filter((g) => g.entries.length > 0);
}

export interface Directory {
  /** The key that opens the drawer, and the drawer. */
  el: HTMLElement;
  update(s: { entries: Entry[]; selected: string | null; disabled: boolean }): void;
}

/** Cards past this many are below the edge, so they need not be seen arriving. */
const SEEN = 9;
const CLOSE_MS = 170;

export function createDirectory(o: { sound: Player; onPick(id: string): void }): Directory {
  let entries: Entry[] = [];
  let selected: string | null = null;
  let active: string | null = null;
  let closing: ReturnType<typeof setTimeout> | undefined;

  const value = h("span", { class: "value" });
  const key = h("button", { type: "button", class: "drawer-key", "aria-haspopup": "dialog", "aria-expanded": "false", onclick: (e: MouseEvent) => (isOpen() ? close(true) : open("", e.detail === 0)) }, value);
  key.insertAdjacentHTML("beforeend", '<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M4 13l6-6 6 6" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>');
  const search = h("input", {
    type: "text", role: "combobox", "aria-label": "Find a city or country", "aria-controls": "cards", "aria-expanded": "true", "aria-autocomplete": "list",
    placeholder: "Find a city or country", autocomplete: "off", autocapitalize: "off", spellcheck: "false", enterkeyhint: "go",
  }) as HTMLInputElement;
  const cards = h("div", { id: "cards", class: "cards", role: "listbox", "aria-label": "Cities", tabindex: "-1" });
  const drawer = h("div", { class: "drawer", role: "dialog", "aria-label": "City directory", hidden: true }, search, cards);
  const el = h("div", { class: "directory" }, key, drawer);

  const isOpen = () => !drawer.hidden && !drawer.classList.contains("closing");
  const options = () => [...cards.querySelectorAll<HTMLElement>('[role="option"]:not([aria-disabled])')];

  function point(option: HTMLElement | undefined, scroll = true): void {
    cards.querySelector('[aria-selected="true"]')?.setAttribute("aria-selected", "false");
    active = option?.dataset.id ?? null;
    if (option) {
      option.setAttribute("aria-selected", "true");
      search.setAttribute("aria-activedescendant", option.id);
      if (scroll) option.scrollIntoView({ block: "nearest" });
    } else search.removeAttribute("aria-activedescendant");
  }

  function list(arriving = false): void {
    let n = 0;
    const groups = find(entries, search.value);
    cards.replaceChildren(...groups.map(({ kind, entries }) =>
      h("div", { class: `cards-${kind}`, role: "group", "aria-label": TITLES[kind] },
        h("p", { class: "cards-title", "aria-hidden": "true" }, TITLES[kind], h("span", {}, String(entries.length))),
        ...entries.map((e) => {
          const i = n++;
          return h("div", {
            class: arriving && i < SEEN ? "card arriving" : "card", style: `--i:${i}`, role: "option", id: `card-${e.id}`, "data-id": e.id,
            "aria-selected": "false", "aria-disabled": canChoose(e) ? null : "true", "aria-label": `${e.name}, ${e.country}${e.ping ? `, ${Math.round(e.ping.ms)} ms` : ""}`,
          },
            h("b", {}, e.name), h("span", {}, e.country),
            e.ping ? h("i", { style: `background:${e.ping.color};color:${e.ping.ink}` }, `${Math.round(e.ping.ms)} ms`) : null);
        }))));
    if (groups.length === 0) cards.append(h("p", { class: "cards-none" }, "No city or country begins that way"));
    const all = options();
    point((!search.value && all.find((x) => x.dataset.id === selected)) || all[0]);
    if (!search.value && !selected) cards.scrollTop = 0;
  }

  function open(typed = "", byKey = false): void {
    if (isOpen() || (key as HTMLButtonElement).disabled) return;
    clearTimeout(closing);
    drawer.classList.remove("closing");
    search.value = typed;
    drawer.hidden = false;
    // As tall as there is room above the key.
    drawer.style.setProperty("--room", `${Math.max(200, key.getBoundingClientRect().top - 16)}px`);
    key.setAttribute("aria-expanded", "true");
    list(true);
    o.sound.play("flip");
    // On a touch screen the keyboard would cover the cards, so it waits for a tap on the search line.
    (matchMedia("(pointer: coarse)").matches && !byKey ? cards : search).focus({ preventScroll: true });
  }

  function close(back = false): void {
    if (!isOpen()) return;
    key.setAttribute("aria-expanded", "false");
    if (back) key.focus({ preventScroll: true });
    drawer.classList.add("closing");
    const done = () => {
      drawer.hidden = true;
      drawer.classList.remove("closing");
    };
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) done();
    else closing = setTimeout(done, CLOSE_MS);
  }

  function pick(id: string | null): void {
    const e = entries.find((x) => x.id === id);
    if (!e || !canChoose(e)) return;
    close();
    o.onPick(e.id);
  }

  search.addEventListener("input", () => list());
  cards.addEventListener("click", (e) => pick((e.target as HTMLElement).closest<HTMLElement>('[role="option"]')?.dataset.id ?? null));
  cards.addEventListener("pointermove", (e) => {
    const over = (e.target as HTMLElement).closest<HTMLElement>('[role="option"]:not([aria-disabled])');
    if (e.pointerType === "mouse" && over && over.dataset.id !== active) point(over, false);
  });
  drawer.addEventListener("keydown", (e) => {
    const all = options();
    const at = all.findIndex((x) => x.dataset.id === active);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, PageDown: at + 8, PageUp: at - 8 }[e.key];
    if (to !== undefined) point(all[Math.max(0, Math.min(all.length - 1, to))]);
    else if (e.key === "Enter") pick(active);
    else if (e.key === "Escape") close(true);
    else {
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) search.focus(); // typing always goes to the search line
      return;
    }
    e.preventDefault();
  });
  key.addEventListener("keydown", (e) => {
    if (isOpen()) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") open("", true);
    else if (e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey && !e.altKey) open(e.key, true);
    else return;
    e.preventDefault();
  });
  // Leaving it shuts it: a press anywhere else, or tabbing on.
  document.addEventListener("pointerdown", (e) => {
    if (!el.contains(e.target as Node)) close();
  });
  el.addEventListener("focusout", (e) => {
    if (e.relatedTarget && !el.contains(e.relatedTarget as Node)) close();
  });

  return {
    el,
    update(s) {
      const before = selected;
      ({ entries, selected } = s);
      (key as HTMLButtonElement).disabled = s.disabled;
      if (s.disabled) close();
      const e = entries.find((x) => x.id === selected);
      key.setAttribute("aria-label", `Choose a city${e ? `: ${e.name}, ${e.country}` : ""}`);
      key.classList.toggle("chosen", !!e);
      const text = e ? [h("b", {}, e.name), h("span", {}, e.country)] : ["City directory"];
      if (before !== selected || !value.hasChildNodes()) {
        // A new card drops into the window of the key.
        value.replaceChildren(h("span", { class: before === selected ? false : "fresh" }, ...text));
      }
      if (isOpen()) list();
    },
  };
}
