import { geoGraticule, geoPath } from "d3-geo";
import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import land110 from "world-atlas/land-110m.json";
import { distanceKm, hardKm, isRuledOut } from "../rules/geo.ts";
import { glow } from "../rules/glow.ts";
import type { City, LatLon, UsedPing } from "../rules/types.ts";
import { warmth, type Heat } from "../rules/warmth.ts";
import type { Player } from "../sound.ts";
import { flightMs, nearestCity, placeLabels, type LabelBox } from "./pick.ts";
import { HEIGHT, WIDTH, clampView, place, projection, unplace, viewOf, widest, type View } from "./plane.ts";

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
  /** Moves to the cities still possible, or to the answer. */
  focus(): void;
  look(city: City): void;
  destroy(): void;
}

export interface BoardOptions {
  /** Everything the cords hang across. Each `.hole` in it is where one cord comes out. */
  stage: HTMLElement;
  /** The part of the stage the map fills. */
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

const LAMP_GAP = 9.2;
const PLUG = 54;
const WOBBLE_PX = 8;
const MAX_ZOOM = 8;
const ARRIVE = 190;
const PULSE = 260;
const INK = "#10211e";
const IVORY = "#f4ecd8";
const LAND = "#1c1613";

export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

const atlas = land110 as unknown as Topology<{ land: GeometryCollection }>;
const toPath = geoPath(projection);
const landShape = new Path2D(toPath(feature(atlas, atlas.objects.land)) ?? "");
const gridShape = new Path2D(toPath(geoGraticule().step([30, 20])()) ?? "");

interface Lamp extends LatLon {
  x: number;
  y: number;
}

/** Lamps in staggered rows, wherever there is land and no socket. */
function lampsFor(cities: City[]): Lamp[] {
  const c = document.createElement("canvas");
  c.width = WIDTH;
  c.height = Math.ceil(HEIGHT);
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.fill(landShape);
  const { data } = ctx.getImageData(0, 0, c.width, c.height);
  const sockets = cities.map(place);
  const lamps: Lamp[] = [];
  for (let row = 0, y = 4; y < c.height - 3; row++, y += LAMP_GAP * 0.866)
    for (let x = row % 2 ? LAMP_GAP / 2 : 0; x < WIDTH; x += LAMP_GAP) {
      if (data[(Math.round(y) * c.width + Math.round(x)) * 4 + 3]! < 128) continue;
      if (sockets.some(([sx, sy]) => Math.hypot(sx - x, sy - y) < 4.6)) continue;
      const p = unplace([x, y]);
      if (p) lamps.push({ ...p, x, y });
    }
  return lamps;
}

/** A filament warming up: dull red, orange, amber, then almost white. */
const HEAT: [number, number[]][] = [[0, [52, 43, 38]], [0.12, [120, 38, 16]], [0.35, [214, 92, 24]], [0.6, [255, 172, 52]], [1, [255, 226, 146]]];
function filament(v: number): string {
  const i = Math.max(1, HEAT.findIndex(([to]) => v <= to));
  const [[a, from], [b, to]] = [HEAT[i - 1]!, HEAT[i]!];
  const k = (v - a) / (b - a);
  return from.map((n, j) => Math.round(n + (to[j]! - n) * k)).join(",");
}
const LEVELS = 24;
const SPRITE = 72;
function lampSprites(): HTMLCanvasElement[] {
  return Array.from({ length: LEVELS + 1 }, (_, i) => {
    const v = i / LEVELS;
    const c = document.createElement("canvas");
    c.width = c.height = SPRITE;
    const ctx = c.getContext("2d")!;
    const m = SPRITE / 2;
    const color = filament(v);
    if (v > 0.05) {
      const halo = ctx.createRadialGradient(m, m, 8, m, m, m);
      halo.addColorStop(0, `rgba(${color},${0.25 + v * 0.7})`);
      halo.addColorStop(0.45, `rgba(${color},${v * 0.34})`);
      halo.addColorStop(1, `rgba(${color},0)`);
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, SPRITE, SPRITE);
    }
    const glass = ctx.createRadialGradient(m - 4, m - 5, 1, m, m, 13);
    glass.addColorStop(0, v > 0.05 ? `rgb(${filament(Math.min(1, v + 0.3))})` : "#5b4d45");
    glass.addColorStop(1, `rgb(${color})`);
    ctx.beginPath();
    ctx.arc(m, m, 12, 0, 7);
    ctx.fillStyle = glass;
    ctx.fill();
    ctx.strokeStyle = "rgba(0,0,0,.55)";
    ctx.lineWidth = 2;
    ctx.stroke();
    return c;
  });
}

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
  canvas.setAttribute("aria-label", "World map of lamps and sockets. The city list offers the same cities, and every ping is written out as text.");
  stage.prepend(canvas);
  const ctx = canvas.getContext("2d")!;
  const byId = new Map(cities.map((c) => [c.id, c]));
  const lamps = lampsFor(cities);
  const sprites = lampSprites();
  const light = new Float32Array(lamps.length);
  let goal = glow(lamps, []);
  let changeAt = new Float64Array(lamps.length);

  let state: BoardState = { used: [], disabled: [], selected: null, answer: null, won: false, only: null, locked: false };
  let rect = { x: 0, y: 0, w: 1, h: 1 };
  let size = { w: 1, h: 1 };
  let holes: { x: number; y: number }[] = [];
  let view: View = { x: WIDTH * 0.47, y: HEIGHT * 0.52, zoom: 1 };
  let framed = false;
  let turning: { from: View; to: View; start: number; ms: number } | null = null;
  let call: { u: UsedPing; km: number[]; cord: Cord; start: number; ms: number; clicked: boolean; progress(p: number): void; done(): void } | null = null;
  let partyFrom = 0;
  let pointer = { x: 0, y: 0, lift: 0 };
  let target: string | null = null;
  let hovered: string | null = null;
  let labels: (LabelBox & { name: string; paper: string | null; ink: string })[] = [];
  let frame = 0;
  let alive = true;
  let before = performance.now();

  const cords = Array.from({ length: o.cords }, (): Cord => ({ state: "rest", city: null, x: -1, y: -1, home: false, swing: 0, swingSpeed: 0, color: PLAIN, dyed: 0 }));

  const toScreen = (x: number, y: number): [number, number] =>
    [rect.x + rect.w / 2 + (x - view.x) * view.zoom, rect.y + rect.h / 2 + (y - view.y) * view.zoom];
  const socket = (c: LatLon): [number, number] => toScreen(...place(c));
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
      const sharp = Math.min(2, devicePixelRatio || 1);
      canvas.width = Math.round(size.w * sharp);
      canvas.height = Math.round(size.h * sharp);
      ctx.setTransform(sharp, 0, 0, sharp, 0, 0);
    }
    if (!framed) view = { ...view, zoom: widest(rect) };
    view = clampView({ ...view, zoom: Math.max(widest(rect), view.zoom) }, rect);
  }
  const holeOf = (i: number) => holes[i] ?? { x: rect.x + (rect.w * (i + 1)) / (cords.length + 1), y: rect.y + rect.h + 40 };

  // ---- drawing ----

  function drawBoard(now: number): void {
    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.w, rect.h);
    ctx.clip();
    const sea = ctx.createLinearGradient(0, rect.y, 0, rect.y + rect.h);
    sea.addColorStop(0, "#5a9f93");
    sea.addColorStop(1, "#4b8d82");
    ctx.fillStyle = sea;
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);

    const [ox, oy] = toScreen(0, 0);
    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(view.zoom, view.zoom);
    ctx.lineJoin = "round";
    ctx.lineWidth = 1 / view.zoom;
    ctx.strokeStyle = "rgba(16,33,30,.28)";
    ctx.stroke(gridShape);
    ctx.save();
    ctx.translate(0, 1.4 / view.zoom);
    ctx.lineWidth = 3 / view.zoom;
    ctx.strokeStyle = "rgba(214,246,238,.5)";
    ctx.stroke(landShape);
    ctx.restore();
    ctx.fillStyle = LAND;
    ctx.fill(landShape);
    ctx.lineWidth = 1.6 / view.zoom;
    ctx.strokeStyle = "#0a0807";
    ctx.stroke(landShape);
    ctx.restore();

    drawLamps(now);
    drawSockets(now);

    const shade = ctx.createLinearGradient(0, rect.y, 0, rect.y + 14);
    shade.addColorStop(0, "rgba(0,0,0,.45)");
    shade.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = shade;
    ctx.fillRect(rect.x, rect.y, rect.w, 14);
    ctx.restore();
  }

  function drawLamps(now: number): void {
    const box = LAMP_GAP * 0.36 * view.zoom * (SPRITE / 24);
    const front = call && now > call.start ? ((now - call.start) / call.ms) * Math.min(20_000, hardKm(call.u.ms)) : -1;
    const party = partyFrom && now - partyFrom < 4200 ? Math.min(1, (4200 - (now - partyFrom)) / 900) : 0;
    const home = party ? byId.get(state.answer!)! : null;
    const [hx, hy] = home ? place(home) : [0, 0];
    for (let i = 0; i < lamps.length; i++) {
      const l = lamps[i]!;
      const [x, y] = toScreen(l.x, l.y);
      if (x < rect.x - box || x > rect.x + rect.w + box || y < rect.y - box || y > rect.y + rect.h + box) continue;
      let v = light[i]!;
      if (front >= 0) {
        const gap = Math.abs(call!.km[i]! - front);
        if (gap < 700) v = Math.max(v, 1 - gap / 700);
      }
      if (party) v = v * (1 - party) + party * (0.5 + 0.5 * Math.sin(Math.hypot(l.x - hx, l.y - hy) / 14 - (now - partyFrom) / 95));
      ctx.drawImage(sprites[Math.round(Math.min(1, Math.max(0, v)) * LEVELS)]!, x - box / 2, y - box / 2, box, box);
    }
  }

  /** Sockets now, names later: `labels` is drawn over the cords. */
  function drawSockets(now: number): void {
    const r = Math.min(10, Math.max(3.4, 2.3 * view.zoom));
    labels = [];
    const label = (c: City, rank: number, paper: string | null, ink: string, big = false) => {
      const [x, y] = socket(c);
      const px = big ? 17 : 13;
      ctx.font = `700 ${px}px "National Park Variable", sans-serif`;
      const w = ctx.measureText(c.name).width + 14;
      const min = rect.x + w / 2 + 4;
      labels.push({ id: c.id, name: c.name, x: Math.min(rect.x + rect.w - w / 2 - 4, Math.max(min, x)), y: y - r - (big ? 24 : 15), w, h: px + 7, rank, paper, ink });
    };
    const beat = calm() ? 0.5 : (Math.sin(now / 200) + 1) / 2;
    for (const c of cities) {
      const [x, y] = socket(c);
      if (x < rect.x - 60 || x > rect.x + rect.w + 60 || y < rect.y - 20 || y > rect.y + rect.h + 30) continue;
      const cord = cords.findIndex((k) => k.city === c.id && k.state === "in");
      const silent = state.disabled.includes(c.id);
      const dead = !state.answer && isRuledOut(c, state.used);
      const size = silent ? r * 0.5 : dead ? r * 0.75 : r;
      if (!silent && !dead) {
        ctx.beginPath();
        ctx.arc(x, y, size + 2, 0, 7);
        ctx.fillStyle = "rgba(0,0,0,.6)";
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(x, y, size, 0, 7);
      ctx.fillStyle = silent || dead ? "#5d5048" : "#dcae52";
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y, size * 0.5, 0, 7);
      ctx.fillStyle = "#0a0807";
      ctx.fill();

      const wanted = c.id === target || c.id === state.selected || c.id === state.answer || (c.id === state.only && !state.locked);
      if (wanted) {
        ctx.beginPath();
        ctx.arc(x, y, r + 5 + beat * 5, 0, 7);
        ctx.strokeStyle = IVORY;
        ctx.lineWidth = 3;
        ctx.stroke();
      }
      const color = cords[cord]?.color ?? PLAIN;
      if (c.id === state.answer) label(c, 5, "#fff8e2", INK, true);
      else if (c.id === target) label(c, 6, "#fff8e2", INK, true);
      else if (cord >= 0) label(c, 3, color, inkOn(color));
      else if (c.id === state.selected || c.id === state.only) label(c, 4, "#fff8e2", INK);
      else if (!silent && (c.id === hovered || (!dead && view.zoom > 2.3 && !state.answer))) label(c, c.id === hovered ? 2 : 0, null, IVORY);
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
        ctx.strokeStyle = LAND;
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
        if (call && call.cord === c && now < call.start && now > call.start - PULSE) {
          const t = 1 - (call.start - now) / PULSE;
          const q = 1 - t;
          const mix = (k: 0 | 1) => q ** 3 * a[k] + 3 * q * q * t * b[k] + 3 * q * t * t * d[k] + t ** 3 * e[k];
          const s = thick * 9;
          ctx.drawImage(sprites[LEVELS]!, mix(0) - s / 2, mix(1) - s / 2, s, s);
        }
      }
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
    drawBoard(now);
    drawCords(now);
    drawLabels();
    const [ox, oy] = toScreen(0, 0);
    canvas.dataset.view = [view.zoom, ox, oy].map((n) => n.toFixed(3)).join(",");
  }

  // ---- movement ----

  /** Moves everything on by `gap` milliseconds. Says whether anything still has to move. */
  function step(now: number, gap: number): boolean {
    const still = calm();
    let busy = false;
    if (turning) {
      const p = still ? 1 : Math.min(1, (now - turning.start) / turning.ms);
      const k = ease(p);
      const { from, to } = turning;
      const zoom = from.zoom * (to.zoom / from.zoom) ** k;
      view = clampView({ zoom, x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k }, rect);
      if (p >= 1) turning = null;
      busy = true;
    }
    for (let i = 0; i < light.length; i++) {
      const to = goal[i]!;
      if (light[i] === to) continue;
      if (still) light[i] = to;
      else {
        busy = true;
        if (now < changeAt[i]!) continue;
        const next = light[i]! + (to - light[i]!) * (1 - Math.exp(-gap / 70));
        light[i] = Math.abs(next - to) < 0.02 ? to : next;
      }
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
        // Near an edge the board slides along, so every city can be reached in one pull.
        const push = (a: number, from: number, to: number) => (a < from + 44 ? a - from - 44 : a > to - 44 ? a - to + 44 : 0) * 0.012 * gap;
        view = clampView({ ...view, x: view.x + push(px, rect.x, rect.x + rect.w) / view.zoom, y: view.y + (py < rect.y + 44 ? push(py, rect.y, rect.y + rect.h) / view.zoom : 0) }, rect);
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
    if (partyFrom && now - partyFrom < 4300) busy = true;
    if (cords.some((c) => c.dyed && now - c.dyed < DYE_MS + 50)) busy = true;
    if (!still && (state.only || state.selected || state.answer) && !busy) busy = true;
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
    framed = true;
    turning = { from: view, to: clampView({ ...to, zoom: Math.min(MAX_ZOOM, Math.max(widest(rect), to.zoom)) }, rect), start: performance.now(), ms };
    wake();
  }

  // ---- hands ----

  function openDots(): { id: string; x: number; y: number }[] {
    const used = new Set(state.used.map((u) => u.city.id));
    return cities
      .filter((c) => !used.has(c.id) && !state.disabled.includes(c.id) && (!state.only || state.only === c.id))
      .map((c) => ({ id: c.id, x: socket(c)[0], y: socket(c)[1] }))
      .filter((d) => inside(d.x, d.y));
  }
  const spare = (): Cord | undefined => cords.find((c) => c.state === "hover") ?? cords.find((c) => c.state === "rest");
  const free = () => !state.locked && !state.answer;

  const fingers = new Map<number, { x: number; y: number }>();
  let press: { x: number; y: number; moved: boolean; cord: Cord | null } | null = null;
  const local = (e: MouseEvent) => {
    const b = canvas.getBoundingClientRect();
    return { x: e.clientX - b.left, y: e.clientY - b.top };
  };
  const spread = () => {
    const [a, b] = [...fingers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  /** Zooms so that the point under the fingers stays put. */
  function zoomAt(by: number, at: { x: number; y: number }): void {
    const zoom = Math.min(MAX_ZOOM, Math.max(widest(rect), view.zoom * by));
    const [dx, dy] = [at.x - rect.x - rect.w / 2, at.y - rect.y - rect.h / 2];
    view = clampView({ zoom, x: view.x + dx / view.zoom - dx / zoom, y: view.y + dy / view.zoom - dy / zoom }, rect);
    framed = true;
    turning = null;
    wake();
  }
  const plugAt = (p: { x: number; y: number }): Cord | null =>
    (free() && cords.find((c) => (c.state === "rest" || c.state === "hover") && Math.abs(p.x - c.x) < 30 && p.y > c.y - 12 && p.y < c.y + PLUG + 14)) || null;

  canvas.addEventListener("pointerdown", (e) => {
    const p = local(e);
    canvas.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, p);
    if (fingers.size > 1) {
      if (press) press.moved = true;
      return;
    }
    const cord = plugAt(p);
    press = { ...p, moved: false, cord };
    if (cord) {
      for (const c of cords) if (c.state === "hover") Object.assign(c, { state: "rest", city: null, home: false });
      Object.assign(cord, { state: "held", city: null, home: false });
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
      canvas.style.cursor = over ? "pointer" : plugAt(p) || (inside(p.x, p.y) && view.zoom > widest(rect) + 0.01) ? "grab" : "";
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
      framed = true;
      view = clampView({ ...view, x: view.x - (p.x - last.x) / view.zoom, y: view.y - (p.y - last.y) / view.zoom }, rect);
      wake();
    }
  });
  const lift = (e: PointerEvent) => {
    fingers.delete(e.pointerId);
    if (!press) return;
    const { cord, moved } = press;
    if (cord) {
      const id = e.type === "pointerup" ? target : null;
      target = null;
      Object.assign(cord, { state: id ? "hover" : "rest", city: id, home: false });
      if (id) o.onPlug(id);
      else o.sound.play("drop");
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

  // The exchange is switched on: lamps come up from west to east.
  measure();
  lamps.forEach((l, i) => (changeAt[i] = performance.now() + 100 + l.x * 0.8));
  wake();

  return {
    update(s) {
      const now = performance.now();
      const fresh = s.used.length > state.used.length ? s.used.at(-1)! : null;
      const ended = s.answer !== null && state.answer === null;
      const changed = fresh !== null || ended;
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
      if (changed) {
        const home = s.answer ? byId.get(s.answer)! : null;
        if (home) {
          const near = lamps.map((l) => distanceKm(l, home));
          goal = s.won ? lamps.map(() => 0.6) : near.map((km) => (km < 900 ? 1 : 0));
          changeAt = Float64Array.from(near, (km) => now + (s.won ? 0 : (20_000 - km) / 14));
          if (s.won && !calm()) partyFrom = now;
        } else {
          goal = glow(lamps, s.used);
          const limit = fresh ? hardKm(fresh.ms) : 0;
          changeAt = Float64Array.from(lamps, (l, i) => (goal[i] === 0 && fresh ? now + Math.max(0, distanceKm(l, fresh.city) - limit) / 16 : now));
        }
      }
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
        const km = lamps.map((l) => distanceKm(l, u.city));
        call = { u, km, cord, start: performance.now() + ARRIVE + PULSE, ms: flightMs(u.ms), clicked: false, progress, done };
        const [x, y] = place(u.city);
        const wide = widest(rect);
        if (view.zoom > wide * 1.5) moveTo({ x, y, zoom: Math.max(wide, view.zoom * 0.6) }, 420);
      });
    },
    focus() {
      const home = state.answer && byId.get(state.answer);
      if (home) {
        const [x, y] = place(home);
        // A little high, clear of the ticket.
        const zoom = Math.max(widest(rect) * 1.5, 1.9);
        return moveTo({ x, y: y + (rect.h * 0.13) / zoom, zoom }, 1200);
      }
      if (state.used.length === 0) return;
      const left = cities.filter((c) => !isRuledOut(c, state.used));
      moveTo(viewOf(left.length ? left : [state.used.at(-1)!.city], rect));
    },
    look(c) {
      const [sx, sy] = socket(c);
      const edge = 60;
      if (sx > rect.x + edge && sx < rect.x + rect.w - edge && sy > rect.y + edge && sy < rect.y + rect.h - edge) return;
      const [x, y] = place(c);
      moveTo({ x, y, zoom: view.zoom }, 500);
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
