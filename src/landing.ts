import type { Exchange } from "./exchange.ts";
import { count, h, type Child } from "./dom.ts";
import { HEAT_COLOR, inkOn } from "./map/board.ts";
import { createDemo, round } from "./map/demo.ts";
import { practicePuzzle } from "./practice.ts";
import { puzzleNumber } from "./rules/day.ts";
import { shownLimitKm } from "./rules/geo.ts";
import { warmth } from "./rules/warmth.ts";

export interface LandingOptions {
  date: string;
  exchange(): Exchange;
  onToday(): void;
  onFree(): void;
  onPractice(): void;
  onRanks(): void;
}
export interface Landing {
  el: HTMLElement;
  destroy(): void;
}

const SHOWN = 5;

/** What the game is, told by one round of it. The globe beside the text plays along as the page is scrolled. */
export function createLanding(o: LandingOptions): Landing {
  const [first, second, last] = round as [(typeof round)[0], (typeof round)[0], (typeof round)[0]];
  const day = new Date(`${o.date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
  const button = (style: "main" | "side" | "plain", text: string, go: () => void) => h("button", { type: "button", class: style, onclick: go }, text);
  /** The strip of tape that a ping leaves on the shelf. */
  const tape = (u: (typeof round)[0]) => {
    const color = HEAT_COLOR[warmth(u.ms, u.city.id === practicePuzzle.answer).heat];
    return h("p", { class: "tape", style: `background:${color};color:${inkOn(color)}` }, h("b", {}, `${Math.round(u.ms)} ms`), h("span", {}, u.city.name));
  };

  const view = h("div", { class: "view", "data-scene": "0" });
  const best = h("div", { class: "best" });
  const part = (...children: Child[]) => h("section", {}, ...children);
  const parts = [
    part(
      h("h1", {}, "Six Pings"),
      h("p", { class: "lead" }, "A server is hiding somewhere on Earth. Find it with six pings and the speed of light."),
      h("div", { class: "actions" }, button("main", "Play today's puzzle", o.onToday), button("side", "Practice first", o.onPractice)),
      h("p", { class: "small" }, `No. ${puzzleNumber(o.date)}, ${day}. Nothing to install, no email.`),
      button("plain", "Watch a round", () => parts[1]!.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })),
    ),
    part(
      tape(first),
      h("h2", {}, "Plug into a city"),
      h("p", {}, `You see how long a message takes from there to the server and back. Nothing outruns light, so ${Math.round(first.ms)} ms puts the server within ${shownLimitKm(first.ms).toLocaleString("en-US")} km of ${first.city.name}. Land beyond that goes dark.`),
    ),
    part(
      tape(second),
      h("h2", {}, "Faster means closer"),
      h("p", {}, "The brightest land is where the server probably is. Cables take detours, so bright is a hint. Dark is certain."),
    ),
    part(
      tape(last),
      h("h2", {}, "Reach the closest city"),
      h("p", {}, `${last.city.name} answers almost at once: found in three. You get six. These times were measured on the real internet in December 2026.`),
    ),
    part(
      h("h2", {}, "One server a day"),
      h("p", {}, "Everybody hunts the same one, and a new one hides at midnight. Win and put your name on the board, or play unlimited puzzles until then."),
      best,
      h("div", { class: "actions" }, button("main", "Play today's puzzle", o.onToday), button("side", "Play unlimited", o.onFree)),
      button("plain", "See the whole leaderboard", o.onRanks),
    ),
  ];
  const el = h("div", { class: "landing" }, view, h("div", { class: "story" }, ...parts));
  const demo = createDemo(view);

  // The scene belongs to the part in the middle of the space where the text shows.
  const follow = () => {
    const v = view.getBoundingClientRect();
    const top = v.width > innerWidth * 0.9 ? v.bottom : 0;
    const line = top + (innerHeight - top) / 2;
    const ended = scrollY > 0 && scrollY + innerHeight > document.documentElement.scrollHeight - 80;
    const at = ended ? parts.length - 1 : Math.max(0, parts.findLastIndex((p) => p.getBoundingClientRect().top <= line));
    if (view.dataset.scene !== String(at)) {
      view.dataset.scene = String(at);
      demo.show(at);
    }
  };
  addEventListener("scroll", follow, { passive: true });
  addEventListener("resize", follow);

  void o.exchange().board("day", o.date).then(({ rows }) => {
    best.replaceChildren(rows.length === 0
      ? h("p", { class: "small" }, "Nobody with a name has found today's server yet.")
      : h("div", { class: "slots" }, h("ol", { "aria-label": "Today's best" }, ...rows.slice(0, SHOWN).map((r) =>
          h("li", { "aria-current": r.you ? "true" : null },
            h("b", { class: "rank" }, String(r.rank)), h("span", { class: "name" }, r.name), h("span", { class: "score" }, count(r.score, "ping", "pings")))))));
  }, () => {
    // Without the server there is no list. The buttons say what is wrong when they are pressed.
  });

  return {
    el,
    destroy() {
      removeEventListener("scroll", follow);
      removeEventListener("resize", follow);
      demo.destroy();
      el.remove();
    },
  };
}
