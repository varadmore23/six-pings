import { practiceCities, practicePuzzle, practiceSteps } from "../practice.ts";
import { EVERYWHERE_KM, hardKm, isRuledOut } from "../rules/geo.ts";
import { chance } from "../rules/glow.ts";
import type { UsedPing } from "../rules/types.ts";
import { warmth } from "../rules/warmth.ts";
import { HEAT_COLOR, calm, inkOn, shadeOf } from "./board.ts";
import { drawRing, drawStud, drawWell } from "./fittings.ts";
import { between, place, radiusOf, tidy, type Eye, type View } from "./sphere.ts";
import { surface } from "./surface.ts";

// The globe on the landing page. It plays the practice round, one ping a scene.

/** The pings of that round, in the order they are played. */
export const round: UsedPing[] = practiceSteps.map((s) => ({ city: practiceCities.find((c) => c.id === s.city)!, ms: practicePuzzle.pings[s.city]! }));

interface Scene {
  view: View;
  pings: number;
  /** How far the globe stands from the middle, as a part of the window. */
  aside: number;
}
const SCENES: Scene[] = [
  { view: { lat: 14, lon: -24, zoom: 1.3 }, pings: 0, aside: 0.16 },
  { view: { lat: -4, lon: -42, zoom: 1 }, pings: 1, aside: 0 },
  { view: { lat: -16, lon: -52, zoom: 1.35 }, pings: 2, aside: 0 },
  { view: { lat: -27, lon: -62, zoom: 2.1 }, pings: 3, aside: 0 },
  { view: { lat: 24, lon: 100, zoom: 1.12 }, pings: 0, aside: 0.08 },
];
export const LAST_SCENE = SCENES.length - 1;

const TURN_MS = 1000;
const CORD_MS = 420;
const WAVE_MS = 800;
const LIGHT_MS = 600;
const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const upTo = (n: number) => Math.max(0, Math.min(1, n));

export interface Demo {
  show(scene: number): void;
  destroy(): void;
}

export function createDemo(el: HTMLElement): Demo {
  const canvas = document.createElement("canvas");
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "A globe on which the round described beside it is played");
  el.append(canvas);
  const ctx = canvas.getContext("2d")!;
  const skin = surface();
  let size = { w: 1, h: 1 };
  let sharp = 1;
  let scene = 0;
  let from = { view: { ...SCENES[0]!.view, lon: SCENES[0]!.view.lon - 80 }, aside: SCENES[0]!.aside };
  let start = performance.now();
  let turn = 1400;
  /** The last ping is being made now. Otherwise the scene shows how it stands. */
  let live = false;
  let even = 1;
  let evenFrom = 1;
  let frame = 0;

  function draw(now: number): boolean {
    const past = calm() ? 1e9 : now - start;
    const { view: to, pings, aside } = SCENES[scene]!;
    const k = ease(upTo(past / turn));
    const view = tidy(between(from.view, to, k));
    const rect = { x: 0, y: 0, ...size };
    const at: Eye = { x: size.w * (0.5 + from.aside + (aside - from.aside) * k), y: size.h / 2, r: radiusOf(rect) * view.zoom };
    seen = { view, aside: from.aside + (aside - from.aside) * k };

    const used = round.slice(0, pings);
    const cord = live ? upTo((past - turn * 0.35) / CORD_MS) : 1;
    const wave = live ? (past - turn * 0.35 - CORD_MS) / WAVE_MS : 2;
    const part = live ? upTo((past - turn * 0.35 - CORD_MS - WAVE_MS) / LIGHT_MS) : 1;
    // The first ping takes the even light away as it lands. Everything else changes with the turn.
    // Finding the server lights everything again, as in the game.
    const goal = pings === 0 || pings === round.length ? 1 : 0;
    even = evenFrom + (goal - evenFrom) * (live ? part : upTo(past / LIGHT_MS));

    drawWell(ctx, rect, at);
    if (at.r < Math.hypot(size.w, size.h)) drawRing(ctx, at);
    const best = (some: UsedPing[]) => Math.max(...practiceCities.map((c) => chance(c, some))) || 1;
    const last = used.at(-1);
    skin.paint(ctx, size, sharp, {
      view, eye: at, used, part, even, best: best(used.slice(0, -1)) * (1 - part) + best(used) * part,
      wave: last && wave > 0 && wave < 1 ? { from: last.city, km: wave * Math.min(EVERYWHERE_KM, hardKm(last.ms)) } : null,
    });

    const settled = part < 1 ? used.slice(0, -1) : goal ? [] : used;
    const r = Math.min(7, Math.max(2, at.r / 105));
    for (const c of practiceCities) {
      if (isRuledOut(c, settled)) continue;
      const [x, y, depth] = place(c, view, at);
      if (depth > 0.04) drawStud(ctx, x, y, depth, at, r);
    }
    used.forEach((u, i) => drawCord(u, i, used, view, at, u === last ? cord : 1, u !== last || part > 0));
    used.forEach((u) => (u !== last || cord === 1) && drawTag(u, view, at, u !== last || part > 0));
    return past < Math.max(turn, LIGHT_MS, live ? turn * 0.35 + CORD_MS + WAVE_MS + LIGHT_MS : 0) + 50;
  }

  const colorOf = (u: UsedPing) => HEAT_COLOR[warmth(u.ms, u.city.id === practicePuzzle.answer).heat];

  function drawCord(u: UsedPing, i: number, used: UsedPing[], view: View, at: Eye, grown: number, answered: boolean): void {
    if (grown === 0) return;
    const [x, y, depth] = place(u.city, view, at);
    if (depth < 0) return;
    const foot = size.w * 0.5 + (i - (used.length - 1) / 2) * Math.min(90, size.w * 0.16);
    const color = answered ? colorOf(u) : "#f4ecd8";
    const drop = size.h - y;
    const line = (dx: number, dy: number, w: number, style: string, dash?: number[]) => {
      ctx.beginPath();
      ctx.moveTo(foot + dx, size.h + 30 + dy);
      ctx.bezierCurveTo(foot + dx, size.h - drop * 0.35 + dy, x + dx, y + drop * 0.6 + dy, x + dx, y + dy);
      const long = drop + Math.abs(foot - x) + 60;
      ctx.setLineDash(dash ?? [long * grown, long * 3]);
      ctx.lineWidth = w;
      ctx.strokeStyle = style;
      ctx.stroke();
      ctx.setLineDash([]);
    };
    ctx.lineCap = "butt";
    line(4, 7, 7, "rgba(0,0,0,.3)");
    line(0, 0, 7, shadeOf(color, 0.55));
    line(-0.5, 0, 5, color);
    if (grown < 1) return;
    line(-0.5, 0, 3, "rgba(0,0,0,.2)", [2.5, 5]);
    for (const [r, style] of [[11, "rgba(0,0,0,.45)"], [9.5, shadeOf(color, 0.55)], [8, color], [3.5, shadeOf(color, 0.72)]] as const) {
      ctx.beginPath();
      ctx.arc(x, y + (r === 11 ? 2 : 0), r, 0, 7);
      ctx.fillStyle = style;
      ctx.fill();
    }
  }

  function drawTag(u: UsedPing, view: View, at: Eye, answered: boolean): void {
    const [x, y, depth] = place(u.city, view, at);
    if (depth < 0.05) return;
    const color = answered ? colorOf(u) : "#f4ecd8";
    const text = answered ? `${u.city.name} ${Math.round(u.ms)} ms` : u.city.name;
    ctx.font = '700 15px "National Park Variable", sans-serif';
    const w = ctx.measureText(text).width + 16;
    // Towards the outside of the round, so that three tags near each other stay apart.
    const left = u.city.id === practicePuzzle.answer ? x - w - 14 : x + 14;
    const cx = Math.max(6, Math.min(size.w - w - 6, left));
    ctx.fillStyle = "rgba(0,0,0,.45)";
    ctx.fillRect(cx + 1, y - 11, w, 25);
    ctx.fillStyle = color;
    ctx.fillRect(cx, y - 13, w, 25);
    ctx.fillStyle = inkOn(color);
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillText(text, cx + 8, y + 1);
  }

  let seen = { view: from.view, aside: from.aside };
  const tick = () => {
    frame = draw(performance.now()) ? requestAnimationFrame(tick) : 0;
  };
  const wake = () => {
    if (!frame) frame = requestAnimationFrame(tick);
  };
  const resized = new ResizeObserver(() => {
    const b = el.getBoundingClientRect();
    size = { w: b.width, h: b.height };
    sharp = Math.min(2, devicePixelRatio || 1);
    [canvas.width, canvas.height] = [Math.round(size.w * sharp), Math.round(size.h * sharp)];
    ctx.setTransform(sharp, 0, 0, sharp, 0, 0);
    draw(performance.now());
    wake();
  });
  resized.observe(el);
  void document.fonts.load('700 15px "National Park Variable"').then(wake);

  return {
    show(next) {
      if (next === scene) return;
      live = next === scene + 1 && SCENES[next]!.pings > 0;
      from = seen;
      evenFrom = even;
      start = performance.now();
      turn = TURN_MS;
      scene = next;
      wake();
    },
    destroy() {
      cancelAnimationFrame(frame);
      resized.disconnect();
    },
  };
}
