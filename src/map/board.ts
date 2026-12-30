import { EVERYWHERE_KM, hardKm, isRuledOut } from "../rules/geo.ts";
import { chance } from "../rules/glow.ts";
import type { City, LatLon, UsedPing } from "../rules/types.ts";
import { warmth, type Heat } from "../rules/warmth.ts";
import type { Player } from "../sound.ts";
import { flightMs, nearestCity, placeLabels, type LabelBox } from "./pick.ts";
import { between, place, radiusOf, tidy, unplace, viewOf, type Eye, type View } from "./sphere.ts";
import { surface } from "./surface.ts";

export interface BoardState {
  used: UsedPing[];
  /** Cities with no reply today. */
  disabled: string[];
  selected: string | null;
  /** Set only once the game is over. */
  answer: string | null;
  won: boolean;
  /** In practice, the only socket that takes a plug. */
  only: string | null;
  /** True while a reply is on its way. */
  locked: boolean;
}

export interface Board {
  update(s: BoardState): void;
  /** Which cord is in a city's socket. */
  cordOf(id: string): number;
  /** Plugs a cord in and waits for the reply. Calls `progress` from 0 to 1. */
  connect(u: UsedPing, progress: (part: number) => void): Promise<void>;
  /** Turns to where the server probably is, or to the answer. */
  focus(): void;
  look(city: City): void;
  destroy(): void;
}

export interface BoardOptions {
  /** Everything the cords hang across. Each `.hole` in it is where one cord comes out. */
  stage: HTMLElement;
  /** The part of the stage the globe hangs in. */
  frame: HTMLElement;
  cities: City[];
  cords: number;
  sound: Player;
  onSelect(id: string): void;
  onPlug(id: string): void;
}

/** Cords are plain until a reply comes back, then take the colour of its heat. */
const PLAIN = "#f4ecd8";
export const HEAT_COLOR: Record<Heat, string> = { freezing: "#3d74c4", lukewarm: "#f2b632", hot: "#ee7a24", burning: "#d8342b", found: "#7cc04b" };
const DYE_MS = 420;

const PLUG = 54;
const WOBBLE_PX = 8;
const ARRIVE = 190;
const PULSE = 260;
const INK = "#10211e";
const IVORY = "#f4ecd8";
/** The first view of a game: both sides of the Atlantic. */
const START: View = { lat: 16, lon: -8, zoom: 1 };
/** How long the land takes to change its light. */
const RELIGHT_MS = 650;

export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

interface Cord {
  state: "rest" | "held" | "hover" | "in";
  city: string | null;
  /** The tip of the plug, in stage pixels. */
  x: number;
  y: number;
  /** Has reached its socket, and now moves with the board. */
  home: boolean;
  swing: number;
  swingSpeed: number;
  color: string;
  /** When the colour starts to run down from the socket. */
  dyed: number;
}

export function createBoard(o: BoardOptions): Board {
  const { stage, frame: windowEl, cities } = o;
  const canvas = document.createElement("canvas");
  canvas.className = "board";
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "Globe with a socket at every city. The city list offers the same cities, and every ping is written out as text.");
  stage.prepend(canvas);
  const ctx = canvas.getContext("2d")!;
  const byId = new Map(cities.map((c) => [c.id, c]));
  const skin = surface();

  let state: BoardState = { used: [], disabled: [], selected: null, answer: null, won: false, only: null, locked: false };
  let rect = { x: 0, y: 0, w: 1, h: 1 };
  let size = { w: 1, h: 1 };
  let holes: { x: number; y: number }[] = [];
  let sharp = 1;
  let view: View = calm() ? START : { ...START, lon: START.lon - 70 };
  /** What a flick of the globe leaves behind, in degrees per millisecond. */
  let spin = { lat: 0, lon: 0 };
  /** What the land shows. The last ping takes effect as `part` goes to 1, and `even` lights all of it. */
  let shown: { used: UsedPing[]; part: number; even: number; to: number } = { used: [], part: 1, even: 1, to: 1 };
  let opened = false;
  let turning: { from: View; to: View; start: number; ms: number } | null = null;
  let call: { u: UsedPing; cord: Cord; start: number; ms: number; clicked: boolean; progress(p: number): void; done(): void } | null = null;
  let pointer = { x: 0, y: 0, lift: 0 };
  /** The held plug has been over the globe, so its edges now turn it. */
  let edging = false;
  let target: string | null = null;
  let hovered: string | null = null;
  let labels: (LabelBox & { name: string; paper: string | null; ink: string })[] = [];
  let frame = 0;
  let alive = true;
  let before = performance.now();

  const cords = Array.from({ length: o.cords }, (): Cord => ({ state: "rest", city: null, x: -1, y: -1, home: false, swing: 0, swingSpeed: 0, color: PLAIN, dyed: 0 }));

  const eye = (): Eye => ({ x: rect.x + rect.w / 2, y: rect.y + rect.h / 2, r: radiusOf(rect) * view.zoom });
  /** Where a socket is. The third number is above 0 while it faces the player. Behind the globe it waits at the rim. */
  function socket(c: LatLon): [number, number, number] {
    const at = eye();
    const [x, y, depth] = place(c, view, at);
    if (depth >= 0) return [x, y, depth];
    const k = at.r / (Math.hypot(x - at.x, y - at.y) || 1);
    return [at.x + (x - at.x) * k, at.y + (y - at.y) * k, depth];
  }
  const inside = (x: number, y: number) => x > rect.x && x < rect.x + rect.w && y > rect.y && y < rect.y + rect.h;
  const wake = () => {
    if (!frame && alive) {
      before = performance.now();
      frame = requestAnimationFrame(tick);
    }
  };

  function measure(): void {
    const s = stage.getBoundingClientRect();
    const f = windowEl.getBoundingClientRect();
    rect = { x: f.left - s.left, y: f.top - s.top, w: f.width, h: f.height };
    holes = [...stage.querySelectorAll(".hole")].map((el) => {
      const b = el.getBoundingClientRect();
      return { x: b.left - s.left + b.width / 2, y: b.bottom - s.top };
    });
    if (s.width !== size.w || s.height !== size.h) {
      size = { w: s.width, h: s.height };
      sharp = Math.min(2, devicePixelRatio || 1);
      canvas.width = Math.round(size.w * sharp);
      canvas.height = Math.round(size.h * sharp);
      ctx.setTransform(sharp, 0, 0, sharp, 0, 0);
    }
  }
  const holeOf = (i: number) => holes[i] ?? { x: rect.x + (rect.w * (i + 1)) / (cords.length + 1), y: rect.y + rect.h + 40 };

  // ---- drawing ----

  function drawGlobe(now: number): void {
    const at = eye();
    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.w, rect.h);
    ctx.clip();
    // The recess the globe hangs in.
    const well = ctx.createRadialGradient(at.x, at.y, radiusOf(rect) * 0.8, at.x, at.y, Math.max(rect.w, rect.h) * 0.62);
    well.addColorStop(0, "#1d4840");
    well.addColorStop(1, "#0d2622");
    ctx.fillStyle = well;
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    drawRing(at);

    const { used, part, even } = shown;
    const open = cities.filter((c) => !state.disabled.includes(c.id));
    const best = (some: UsedPing[]) => Math.max(...open.map((c) => chance(c, some))) || 1;
    const wave = call && now > call.start ? { from: call.u.city, km: ((now - call.start) / call.ms) * Math.min(EVERYWHERE_KM, hardKm(call.u.ms)) } : null;
    ctx.translate(rect.x, rect.y);
    skin.paint(ctx, rect, sharp, {
      view, eye: { ...at, x: at.x - rect.x, y: at.y - rect.y }, used, part, even, wave,
      best: best(used.slice(0, -1)) * (1 - part) + best(used) * part,
    });
    ctx.translate(-rect.x, -rect.y);
    drawSockets();

    const shade = ctx.createLinearGradient(0, rect.y, 0, rect.y + 14);
    shade.addColorStop(0, "rgba(0,0,0,.45)");
    shade.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = shade;
    ctx.fillRect(rect.x, rect.y, rect.w, 14);
    ctx.restore();
  }

  /** The brass ring that carries the globe, marked every ten degrees. */
  function drawRing({ x, y, r }: Eye): void {
    if (r > Math.hypot(rect.w, rect.h) / 2) return;
    const brass = ctx.createLinearGradient(x - r, y - r, x + r, y + r);
    brass.addColorStop(0, "#f7dc97");
    brass.addColorStop(0.45, "#b98a35");
    brass.addColorStop(1, "#6f4d17");
    const round = (at: number, w: number, style: string | CanvasGradient) => {
      ctx.beginPath();
      ctx.arc(x, y, at, 0, 7);
      ctx.lineWidth = w;
      ctx.strokeStyle = style;
      ctx.stroke();
    };
    round(r + 7, 13, "#081a17");
    round(r + 8, 7, brass);
    ctx.beginPath();
    for (let a = 0; a < 360; a += 10) {
      const [c, s] = [Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180)];
      const long = a % 30 ? 7 : 5;
      ctx.moveTo(x + c * (r + long), y + s * (r + long));
      ctx.lineTo(x + c * (r + 11), y + s * (r + 11));
    }
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = "rgba(16,20,18,.75)";
    ctx.stroke();
  }

  /** Sockets now, names later: `labels` is drawn over the cords. */
  function drawSockets(): void {
    const globe = eye();
    // Small studs from afar, real sockets from close by.
    const r = Math.min(8, Math.max(1.9, globe.r / 105));
    labels = [];
    const label = (c: City, rank: number, paper: string | null, ink: string, big = false) => {
      const [x, y] = socket(c);
      const px = big ? 17 : 13;
      ctx.font = `700 ${px}px "National Park Variable", sans-serif`;
      const w = ctx.measureText(c.name).width + 14;
      const min = rect.x + w / 2 + 4;
      labels.push({ id: c.id, name: c.name, x: Math.min(rect.x + rect.w - w / 2 - 4, Math.max(min, x)), y: y - r - (big ? 24 : 15), w, h: px + 7, rank, paper, ink });
    };
    for (const c of cities) {
      const [x, y, depth] = socket(c);
      if (depth < 0.04 || x < rect.x - 60 || x > rect.x + rect.w + 60 || y < rect.y - 20 || y > rect.y + rect.h + 30) continue;
      const cord = cords.findIndex((k) => k.city === c.id && k.state === "in");
      const wanted = c.id === target || c.id === state.selected || c.id === state.answer || (c.id === state.only && !state.locked);
      // Cities that are out leave the globe, so the ones that count stand clear.
      if (!wanted && cord < 0 && (state.disabled.includes(c.id) || isRuledOut(c, state.used))) continue;
      // A socket is a flat disc on the globe, so it narrows towards the rim.
      const disc = (size: number, style: string) => {
        ctx.beginPath();
        ctx.ellipse(x, y, size * Math.max(0.3, depth), size, Math.atan2(y - globe.y, x - globe.x), 0, 7);
        ctx.fillStyle = style;
        ctx.fill();
      };
      disc(r + 1, "rgba(10,8,7,.8)");
      disc(r, "#dcae52");
      if (r > 3.2) disc(r * 0.52, "#0a0807");
      if (wanted) {
        ctx.beginPath();
        ctx.arc(x, y, r + 7, 0, 7);
        ctx.strokeStyle = INK;
        ctx.lineWidth = 6;
        ctx.stroke();
        ctx.strokeStyle = IVORY;
        ctx.lineWidth = 3;
        ctx.stroke();
      }
      const color = cords[cord]?.color ?? PLAIN;
      if (c.id === state.answer) label(c, 5, "#fff8e2", INK, true);
      else if (c.id === target) label(c, 6, "#fff8e2", INK, true);
      else if (cord >= 0) label(c, 3, color, inkOn(color));
      else if (c.id === state.selected || c.id === state.only) label(c, 4, "#fff8e2", INK);
      else if (c.id === hovered || (globe.r > 430 && !state.answer)) label(c, c.id === hovered ? 2 : 0, null, IVORY);
    }
  }

  function drawLabels(): void {
    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.w, rect.h);
    ctx.clip();
    const shown = new Set(placeLabels(labels));
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    for (const l of labels) {
      if (!shown.has(l.id)) continue;
      ctx.font = `700 ${l.h - 7}px "National Park Variable", sans-serif`;
      if (l.paper) {
        ctx.fillStyle = "rgba(0,0,0,.5)";
        ctx.fillRect(l.x - l.w / 2 + 1, l.y - l.h / 2 + 2, l.w, l.h);
        ctx.fillStyle = l.paper;
        ctx.fillRect(l.x - l.w / 2, l.y - l.h / 2, l.w, l.h);
      } else {
        ctx.strokeStyle = "#1c1613";
        ctx.lineWidth = 4;
        ctx.strokeText(l.name, l.x, l.y + 1);
      }
      ctx.fillStyle = l.ink;
      ctx.fillText(l.name, l.x, l.y + 1);
    }
    ctx.restore();
  }

  /** The curve from a cord's hole to the end of its plug. It hangs straight down, then runs along the shelf. */
  function curve(c: Cord, i: number): [number, number][] {
    const h = holeOf(i);
    const tail: [number, number] = [c.x, c.home && c.state === "in" ? c.y : c.y + PLUG];
    const long = Math.hypot(tail[0] - h.x, tail[1] - h.y);
    const drop = Math.max(0, h.y - tail[1]);
    return [[h.x, h.y], [h.x + c.swing * 0.4, h.y - Math.min(110, long * 0.38)], [tail[0] + c.swing, tail[1] + Math.max(30, drop * 0.86)], tail];
  }

  function drawCords(now: number): void {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, rect.y, size.w, size.h - rect.y);
    ctx.clip();
    const order = cords.map((_, i) => i).sort((a, b) => Number(cords[a]!.state !== "in") - Number(cords[b]!.state !== "in") || Number(cords[a]!.state === "held") - Number(cords[b]!.state === "held"));
    const thick = size.w > 900 ? 8 : 6;
    for (const i of order) {
      const c = cords[i]!;
      const dye = c.dyed ? Math.min(1, (now - c.dyed) / DYE_MS) : 1;
      const color = c.color;
      const hole = holeOf(i);
      if (holes[i]) {
        ctx.beginPath();
        ctx.ellipse(hole.x, hole.y, 13, 6, 0, 0, 7);
        ctx.fillStyle = "#0a0807";
        ctx.fill();
        ctx.strokeStyle = "#dcae52";
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }
      if (c.state !== "rest" || Math.hypot(c.x - hole.x, c.y - (hole.y - PLUG)) > 3) {
        const [a, b, d, e] = curve(c, i) as [[number, number], [number, number], [number, number], [number, number]];
        const line = (dx: number, dy: number, w: number, style: string, dash: number[] = []) => {
          ctx.beginPath();
          ctx.moveTo(a[0] + dx, a[1] + dy);
          ctx.bezierCurveTo(b[0] + dx, b[1] + dy, d[0] + dx, d[1] + dy, e[0] + dx, e[1] + dy);
          ctx.setLineDash(dash);
          ctx.lineWidth = w;
          ctx.strokeStyle = style;
          ctx.stroke();
          ctx.setLineDash([]);
        };
        ctx.lineCap = "round";
        line(4, 7, thick, "rgba(0,0,0,.32)");
        const under = dye < 1 ? PLAIN : color;
        line(0, 0, thick, shadeOf(under, 0.55));
        line(-0.5, 0, thick - 2, under);
        if (dye < 1) {
          // Runs from the socket end, so the path is drawn backwards and only partly.
          const long = 1.6 * (Math.abs(a[0] - e[0]) + Math.abs(a[1] - e[1]));
          ctx.beginPath();
          ctx.moveTo(...e);
          ctx.bezierCurveTo(...d, ...b, ...a);
          ctx.setLineDash([long * dye, long * 3]);
          ctx.lineWidth = thick;
          ctx.strokeStyle = color;
          ctx.stroke();
          ctx.setLineDash([]);
        }
        ctx.lineCap = "butt";
        line(-0.5, 0, thick - 3.5, "rgba(0,0,0,.2)", [2.5, 5]);
      }
      const behind = c.city !== null && c.state !== "held" && socket(byId.get(c.city)!)[2] < 0;
      if (behind) continue; // its cord goes over the rim
      if (c.state === "in" && c.home) cap(c.x, c.y, color);
      else plug(c.x, c.y, color);
    }
    ctx.restore();
  }

  /** A plug seen from the side, tip up. */
  function plug(x: number, y: number, color: string): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = "rgba(0,0,0,.28)";
    ctx.beginPath();
    ctx.roundRect(-4, 24, 18, 32, 5);
    ctx.fill();
    const brass = ctx.createLinearGradient(-4, 0, 4, 0);
    brass.addColorStop(0, "#a87a28");
    brass.addColorStop(0.4, "#ffe6a6");
    brass.addColorStop(1, "#a87a28");
    ctx.fillStyle = brass;
    ctx.beginPath();
    ctx.arc(0, 4, 4, 0, 7);
    ctx.rect(-2, 6, 4, 4);
    ctx.roundRect(-3.5, 9, 7, 14, 1);
    ctx.fill();
    ctx.fillStyle = "#0a0807";
    ctx.fillRect(-3.5, 12.5, 7, 2);
    const body = ctx.createLinearGradient(-9, 0, 9, 0);
    body.addColorStop(0, shadeOf(color, 0.72));
    body.addColorStop(0.35, color);
    body.addColorStop(1, shadeOf(color, 0.55));
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.roundRect(-9, 21, 18, 32, [4, 4, 6, 6]);
    ctx.fill();
    ctx.fillStyle = shadeOf(color, 0.55);
    for (const at of [38, 42, 46]) ctx.fillRect(-9, at, 18, 1.6);
    ctx.restore();
  }

  /** A plug seen from behind, pushed all the way in. */
  function cap(x: number, y: number, color: string): void {
    for (const [r, style] of [[11, "rgba(0,0,0,.45)"], [9.5, shadeOf(color, 0.55)], [8, color], [3.5, shadeOf(color, 0.72)]] as const) {
      ctx.beginPath();
      ctx.arc(x, y + (r === 11 ? 2 : 0), r, 0, 7);
      ctx.fillStyle = style;
      ctx.fill();
    }
  }

  function draw(now: number): void {
    ctx.clearRect(0, 0, size.w, size.h);
    drawGlobe(now);
    drawCords(now);
    drawLabels();
    const at = eye();
    canvas.dataset.view = [view.lat, view.lon, at.r, at.x, at.y].map((n) => n.toFixed(3)).join(",");
  }

  // ---- movement ----

  /** Moves everything on by `gap` milliseconds. Says whether anything still has to move. */
  function step(now: number, gap: number): boolean {
    const still = calm();
    let busy = false;
    if (turning) {
      const p = still ? 1 : Math.min(1, (now - turning.start) / turning.ms);
      view = tidy(between(turning.from, turning.to, ease(p)));
      if (p >= 1) turning = null;
      busy = true;
    }
    if (spin.lat || spin.lon) {
      view = tidy({ ...view, lat: view.lat + spin.lat * gap, lon: view.lon + spin.lon * gap });
      const slow = Math.exp(-gap / 320);
      spin = { lat: spin.lat * slow, lon: spin.lon * slow };
      if (still || Math.hypot(spin.lat, spin.lon) < 0.003) spin = { lat: 0, lon: 0 };
      busy = true;
    }
    if (shown.part < 1 || shown.even !== shown.to) {
      const part = still ? 1 : Math.min(1, shown.part + gap / RELIGHT_MS);
      const even = still ? shown.to : shown.even + Math.sign(shown.to - shown.even) * Math.min(Math.abs(shown.to - shown.even), gap / RELIGHT_MS);
      shown = { ...shown, part, even };
      busy = true;
    }
    cords.forEach((c, i) => {
      const hole = holeOf(i);
      const spot = c.city ? socket(byId.get(c.city)!) : null;
      const [tx, ty] =
        c.state === "held" ? [pointer.x, pointer.y - pointer.lift]
        : c.state === "hover" && spot ? [spot[0], spot[1] + 12]
        : c.state === "in" && spot ? spot
        : [hole.x, hole.y - PLUG - (state.only && !state.locked && i === cords.findIndex((k) => k.state === "rest") && !still ? 7 + 7 * Math.sin(now / 200) : 0)];
      const far = Math.hypot(tx - c.x, ty - c.y);
      if (still || c.x < 0 || (c.home && c.state !== "held") || far < 0.7) {
        [c.x, c.y] = [tx, ty];
        if (c.state === "in" || c.state === "rest") c.home = true;
      } else {
        const k = 1 - Math.exp(-gap / (c.state === "held" ? 28 : c.state === "in" ? 40 : 75));
        const dx = (tx - c.x) * k;
        c.swingSpeed -= dx * 0.09;
        c.x += dx;
        c.y += (ty - c.y) * k;
        busy = true;
      }
      if (still) c.swing = 0;
      else if (Math.abs(c.swing) > 0.3 || Math.abs(c.swingSpeed) > 0.05) {
        const f = gap / 16;
        c.swingSpeed = (c.swingSpeed - c.swing * 0.022 * f) * 0.94 ** f;
        c.swing += c.swingSpeed * f;
        busy = true;
      }
    });
    const held = cords.find((c) => c.state === "held");
    if (held) {
      busy = true;
      const [px, py] = [held.x, held.y];
      if (inside(px, py)) {
        // Near an edge the globe turns, so every city can be reached in one pull.
        const at = eye();
        const [left, right] = [Math.max(rect.x + 40, at.x - at.r * 0.86), Math.min(rect.x + rect.w - 40, at.x + at.r * 0.86)];
        if (px > left && px < right) edging = true; // not while the plug is still on its way up beside the globe
        const push = !edging ? 0 : Math.max(-40, Math.min(40, px < left ? px - left : px > right ? px - right : 0));
        const up = Math.max(0, Math.min(40, rect.y + 40 - py));
        view = tidy({ ...view, lon: view.lon + (push * gap * 0.25) / at.r, lat: view.lat + (up * gap * 0.25) / at.r });
        target = nearestCity([px, py], openDots(), 34);
      } else target = null;
    }
    if (call) {
      busy = true;
      if (!call.clicked && now >= call.start - PULSE) {
        call.clicked = true;
        call.cord.home = true;
        call.cord.swingSpeed += 3;
        o.sound.play("plug");
        o.sound.play("line", { seconds: (PULSE + call.ms) / 1000 });
      }
      if (now >= call.start) call.progress(Math.min(1, (now - call.start) / call.ms));
    }
    if (cords.some((c) => c.dyed && now - c.dyed < DYE_MS + 50)) busy = true;
    if (!still && state.only && !state.locked) busy = true; // the next plug nods
    return busy;
  }

  function tick(now: number): void {
    frame = 0;
    if (!alive) return;
    const busy = step(now, Math.min(50, now - before));
    before = now;
    draw(now);
    if (call && now >= call.start + call.ms) {
      const { done } = call;
      done();
      call = null;
    }
    if (busy) frame = requestAnimationFrame(tick);
  }

  function moveTo(to: View, ms = 800): void {
    spin = { lat: 0, lon: 0 };
    turning = { from: view, to: tidy(to), start: performance.now(), ms };
    wake();
  }

  // ---- hands ----

  function openDots(): { id: string; x: number; y: number }[] {
    const used = new Set(state.used.map((u) => u.city.id));
    return cities
      .filter((c) => !used.has(c.id) && !state.disabled.includes(c.id) && (state.only ? state.only === c.id : !isRuledOut(c, state.used)))
      .map((c) => ({ id: c.id, at: socket(c) }))
      .filter(({ at: [x, y, depth] }) => depth > 0.08 && inside(x, y))
      .map(({ id, at: [x, y] }) => ({ id, x, y }));
  }
  const spare = (): Cord | undefined => cords.find((c) => c.state === "hover") ?? cords.find((c) => c.state === "rest");
  const free = () => !state.locked && !state.answer;

  const fingers = new Map<number, { x: number; y: number }>();
  let movedAt = 0;
  let flick = { lat: 0, lon: 0 };
  let press: { x: number; y: number; moved: boolean; cord: Cord | null } | null = null;
  const local = (e: MouseEvent) => {
    const b = canvas.getBoundingClientRect();
    return { x: e.clientX - b.left, y: e.clientY - b.top };
  };
  const spread = () => {
    const [a, b] = [...fingers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  /** Zooms so that the place under the fingers stays put. */
  function zoomAt(by: number, { x, y }: { x: number; y: number }): void {
    const held = unplace([x, y], view, eye());
    view = tidy({ ...view, zoom: view.zoom * by });
    const now = held && unplace([x, y], view, eye());
    if (held && now) view = between(view, tidy({ zoom: view.zoom, lat: view.lat + held.lat - now.lat, lon: view.lon + held.lon - now.lon }), 1);
    turning = null;
    spin = { lat: 0, lon: 0 };
    wake();
  }
  const plugAt = (p: { x: number; y: number }): Cord | null =>
    (free() && cords.find((c) => (c.state === "rest" || c.state === "hover") && Math.abs(p.x - c.x) < 30 && p.y > c.y - 12 && p.y < c.y + PLUG + 14)) || null;

  canvas.addEventListener("pointerdown", (e) => {
    const p = local(e);
    canvas.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, p);
    spin = { lat: 0, lon: 0 };
    if (fingers.size > 1) {
      if (press) press.moved = true;
      return;
    }
    const cord = plugAt(p);
    flick = { lat: 0, lon: 0 };
    movedAt = e.timeStamp;
    press = { ...p, moved: false, cord };
    if (cord) {
      for (const c of cords) if (c.state === "hover") Object.assign(c, { state: "rest", city: null, home: false });
      Object.assign(cord, { state: "held", city: null, home: false });
      edging = false;
      pointer = { ...p, lift: e.pointerType === "mouse" ? PLUG * 0.65 : PLUG + 26 };
      o.sound.play("lift");
      wake();
    }
  });
  canvas.addEventListener("pointermove", (e) => {
    const p = local(e);
    const last = fingers.get(e.pointerId);
    if (!last) {
      const over = e.pointerType === "mouse" && free() && inside(p.x, p.y) ? nearestCity([p.x, p.y], openDots(), 16) : null;
      canvas.style.cursor = over ? "pointer" : plugAt(p) || (inside(p.x, p.y) && Math.hypot(p.x - eye().x, p.y - eye().y) < eye().r) ? "grab" : "";
      if (over !== hovered) {
        hovered = over;
        wake();
      }
      return;
    }
    if (press && Math.hypot(p.x - press.x, p.y - press.y) > WOBBLE_PX) press.moved = true;
    const wide = spread();
    fingers.set(e.pointerId, p);
    if (press?.cord) {
      pointer = { ...pointer, ...p };
      wake();
    } else if (fingers.size === 2 && wide) {
      const [a, b] = [...fingers.values()] as [typeof p, typeof p];
      zoomAt(spread() / wide, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    } else if (press?.moved && inside(press.x, press.y)) {
      turning = null;
      const turn = 180 / Math.PI / eye().r;
      const by = { lat: (p.y - last.y) * turn, lon: -(p.x - last.x) * turn };
      view = tidy({ ...view, lat: view.lat + by.lat, lon: view.lon + by.lon });
      const gap = Math.max(8, e.timeStamp - movedAt);
      movedAt = e.timeStamp;
      if (!calm()) flick = { lat: flick.lat * 0.4 + (by.lat / gap) * 0.6, lon: flick.lon * 0.4 + (by.lon / gap) * 0.6 };
      wake();
    }
  });
  const lift = (e: PointerEvent) => {
    fingers.delete(e.pointerId);
    if (!press) return;
    const { cord, moved } = press;
    if (cord) {
      // Read here and not from the last picture drawn, which can lag behind a quick hand.
      const p = local(e);
      const tip: [number, number] = [p.x, p.y - pointer.lift];
      const id = e.type === "pointerup" && inside(...tip) ? nearestCity(tip, openDots(), 34) : null;
      target = null;
      Object.assign(cord, { state: id ? "hover" : "rest", city: id, home: false });
      if (id) o.onPlug(id);
      else o.sound.play("drop");
    } else if (moved && fingers.size === 0) {
      if (e.timeStamp - movedAt < 60) spin = flick;
    } else if (e.type === "pointerup" && !moved && fingers.size === 0 && free()) {
      const p = local(e);
      const id = inside(p.x, p.y) ? nearestCity([p.x, p.y], openDots(), 26) : null;
      if (id) o.onSelect(id);
    }
    if (fingers.size === 0 || cord) press = null;
    wake();
  };
  canvas.addEventListener("pointerup", lift);
  canvas.addEventListener("pointercancel", lift);
  canvas.addEventListener("wheel", (e) => {
    const p = local(e);
    if (!inside(p.x, p.y)) return;
    e.preventDefault();
    zoomAt(Math.exp(-e.deltaY * 0.0015), p);
  }, { passive: false });

  const keys = document.createElement("div");
  keys.className = "zoom";
  for (const [sign, name, by] of [["+", "Zoom in", 1.7], ["−", "Zoom out", 1 / 1.7]] as const) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "key";
    b.textContent = sign;
    b.setAttribute("aria-label", name);
    b.addEventListener("click", () => {
      o.sound.play("key");
      moveTo({ ...view, zoom: view.zoom * by }, 250);
    });
    keys.append(b);
  }
  windowEl.append(keys);

  const resized = new ResizeObserver(() => {
    measure();
    draw(performance.now());
    wake();
  });
  resized.observe(stage);
  resized.observe(windowEl);
  void document.fonts.load('700 14px "National Park Variable"').then(wake);

  measure();
  // The globe is set turning once, as the game is laid out.
  if (cords.length) moveTo(START, 1300);
  wake();

  return {
    update(s) {
      const now = performance.now();
      const fresh = s.used.length > state.used.length ? s.used.at(-1)! : null;
      const ended = s.answer !== null && state.answer === null;
      state = s;
      for (const u of s.used) if (!cords.some((c) => c.state === "in" && c.city === u.city.id)) Object.assign(spare()!, { state: "in", city: u.city.id, home: false });
      for (const c of cords) {
        const u = c.state === "in" ? s.used.find((x) => x.city.id === c.city) : undefined;
        const color = u ? HEAT_COLOR[warmth(u.ms, u.city.id === s.answer).heat] : PLAIN;
        if (color !== c.color) Object.assign(c, { color, dyed: calm() ? 0 : now });
      }
      const hover = cords.find((c) => c.state === "hover");
      if (s.selected && hover?.city !== s.selected && !cords.some((c) => c.state === "in" && c.city === s.selected)) {
        const c = spare();
        if (c) Object.assign(c, { state: "hover", city: s.selected, home: false });
      } else if (!s.selected && hover) Object.assign(hover, { state: "rest", city: null, home: false });
      if (fresh || ended) {
        const to = s.used.length === 0 || s.won ? 1 : 0;
        // Only a ping made now is seen taking effect. A game opened again shows how it stands.
        const now = opened;
        shown = { used: s.used, part: now && fresh ? 0 : 1, even: now ? shown.even : to, to };
      }
      opened = true;
      measure();
      wake();
    },
    cordOf: (id) => cords.findIndex((c) => c.city === id && c.state !== "held"),
    connect(u, progress) {
      const cord = spare()!;
      Object.assign(cord, { state: "in", city: u.city.id, home: false });
      wake();
      if (calm()) {
        o.sound.play("plug");
        progress(1);
        return Promise.resolve();
      }
      return new Promise((done) => {
        call = { u, cord, start: performance.now() + ARRIVE + PULSE, ms: flightMs(u.ms), clicked: false, progress, done };
        // From close up, step back far enough to see the ping spread.
        if (view.zoom > 1.5 || socket(u.city)[2] < 0.35) moveTo({ ...u.city, zoom: Math.max(1, view.zoom * 0.6) }, 420);
      });
    },
    focus() {
      const home = state.answer && byId.get(state.answer);
      if (home) {
        // A little high, clear of the ticket.
        const zoom = 1.7;
        const up = ((rect.h * 0.13) / (radiusOf(rect) * zoom)) * (180 / Math.PI);
        return moveTo({ lat: home.lat - up, lon: home.lon, zoom }, 1200);
      }
      if (state.used.length === 0) return;
      // The globe faces the likeliest cities. The others are a turn away.
      const fits = cities.map((c) => (state.disabled.includes(c.id) ? 0 : chance(c, state.used)));
      const best = Math.max(...fits);
      const likely = cities.filter((_, i) => fits[i]! > best * 0.3);
      moveTo(viewOf(likely.length ? likely : [state.used.at(-1)!.city], rect));
    },
    look(c) {
      const to = turning?.to ?? view;
      const at = eye();
      const [x, y, depth] = place(c, to, { ...at, r: radiusOf(rect) * to.zoom });
      const edge = 60;
      if (depth > 0.45 && x > rect.x + edge && x < rect.x + rect.w - edge && y > rect.y + edge && y < rect.y + rect.h - edge) return;
      moveTo({ lat: c.lat, lon: c.lon, zoom: to.zoom }, 700);
    },
    destroy() {
      alive = false;
      cancelAnimationFrame(frame);
      resized.disconnect();
      canvas.remove();
      keys.remove();
    },
  };
}

function shadeOf(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${[n >> 16, (n >> 8) & 255, n & 255].map((c) => Math.round(c * k)).join(",")})`;
}

/** Dark or light lettering, whichever reads better on a cord's colour. */
export function inkOn(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 125 ? INK : "#fff8e2";
}
