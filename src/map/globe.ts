import { geoDistance, geoGraticule, geoOrthographic, geoPath, type GeoPermissibleObjects } from "d3-geo";
import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import land110 from "world-atlas/land-110m.json";
import { hardKm, isRuledOut } from "../rules/geo.ts";
import type { City, UsedPing } from "../rules/types.ts";
import { warmth } from "../rules/warmth.ts";
import { beltKm, flightMs, nearestCity, placeLabels, ringShape, viewOf, type LabelBox, type View } from "./rings.ts";

export interface GlobeState {
  used: UsedPing[];
  /** Cities with no reply today. */
  disabled: string[];
  selected: string | null;
  /** Set only once the game is over. */
  answer: string | null;
}

export interface Globe {
  update(s: GlobeState): void;
  /** Sends the shockwave out from a city. Calls `progress` from 0 to 1, and resolves when the reply lands. */
  ping(u: UsedPing, progress: (part: number) => void): Promise<void>;
  /** Turns to the cities still possible, or to the answer. */
  focus(): void;
  look(city: City): void;
  celebrate(city: City): void;
  destroy(): void;
}

const TAP_PX = 26;
/** Fingers and mice wobble, so a press that moves less than this is still a tap. */
const WOBBLE_PX = 8;
const MAX_ZOOM = 9;
const SEE = Math.PI / 2 - 0.03;
const COLOR = {
  sea: "#1b9ad6", land: "#b5e566", shore: "#6fae2f", grid: "rgba(255,255,255,.13)",
  darkSea: "#0c2c49", darkLand: "#153c5e", belt: "rgba(255,46,116,.38)", likely: "#ff2e74", wave: "#ffffff",
  pin: "#ffffff", ink: "#071d33", pick: "#ffcb2e", found: "#2ee6a0",
};
export const HEAT_COLOR = { freezing: "#58c4ff", lukewarm: "#ffd84a", hot: "#ff9330", burning: "#ff4d4d", found: "#2ee6a0" } as const;

const atlas = land110 as unknown as Topology<{ land: GeometryCollection }>;
const land = feature(atlas, atlas.objects.land) as GeoPermissibleObjects;
const grid = geoGraticule().step([20, 20])();
const sphere: GeoPermissibleObjects = { type: "Sphere" };
export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

interface Bit { x: number; y: number; vx: number; vy: number; spin: number; color: string; born: number }

export function createGlobe(el: HTMLElement, cities: City[], onSelect: (id: string) => void): Globe {
  const canvas = document.createElement("canvas");
  canvas.className = "globe";
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "Globe of cities. The list below offers the same cities, and every ping is written out as text.");
  el.append(canvas);
  const ctx = canvas.getContext("2d")!;
  const projection = geoOrthographic().clipAngle(90).precision(0.5);
  const path = geoPath(projection, ctx);

  let state: GlobeState = { used: [], disabled: [], selected: null, answer: null };
  let view: View = { lat: 18, lon: -30, zoom: 1 };
  let size = { w: 0, h: 0 };
  let touched = false;
  let hover: string | null = null;
  let turning: { from: View; to: View; start: number; ms: number } | null = null;
  let wave: { u: UsedPing; start: number; ms: number; progress(p: number): void; done(): void } | null = null;
  let fade: { u: UsedPing; start: number } | null = null;
  let bits: Bit[] = [];
  let frame = 0;
  let alive = true;

  const stars = Array.from({ length: 140 }, (_, i) => ({ x: (i * 0.6180339) % 1, y: (i * 0.7548776) % 1, r: 0.5 + ((i * 7) % 5) * 0.28 }));

  function radius(): number {
    return Math.max(60, Math.min(size.w, size.h) / 2 - 14);
  }
  function aim(): void {
    projection.rotate([-view.lon, -view.lat]).scale(radius() * view.zoom).translate([size.w / 2, size.h / 2]);
    canvas.dataset.view = [view.lon, view.lat, projection.scale()].map((n) => n.toFixed(3)).join(",");
  }
  const facing = (c: City): boolean => geoDistance([view.lon, view.lat], [c.lon, c.lat]) < SEE;
  const at = (c: City): [number, number] => projection([c.lon, c.lat])!;

  function trace(shape: GeoPermissibleObjects): void {
    ctx.beginPath();
    path(shape);
  }
  const outline = (c: City, km: number): GeoPermissibleObjects | null => {
    const ring = ringShape(c, km);
    return ring && { type: "LineString", coordinates: ring.coordinates[0]! };
  };

  function ground(sea: string, soil: string, shore: string | null): void {
    trace(sphere);
    ctx.fillStyle = sea;
    ctx.fill();
    trace(grid);
    ctx.strokeStyle = COLOR.grid;
    ctx.lineWidth = 1;
    ctx.stroke();
    trace(land);
    ctx.fillStyle = soil;
    ctx.fill();
    if (shore) {
      ctx.strokeStyle = shore;
      ctx.lineWidth = 1.25;
      ctx.stroke();
    }
  }

  function draw(now: number): void {
    const { w, h } = size;
    const r = projection.scale();
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#cfe8ff";
    for (const s of stars) {
      ctx.globalAlpha = 0.25 + 0.35 * Math.abs(Math.sin(now / 1400 + s.x * 30));
      ctx.beginPath();
      ctx.arc(s.x * w, s.y * h, s.r, 0, 7);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    const glow = ctx.createRadialGradient(w / 2, h / 2, r * 0.96, w / 2, h / 2, r * 1.16);
    glow.addColorStop(0, "rgba(88,196,255,.5)");
    glow.addColorStop(1, "rgba(88,196,255,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    ground(COLOR.darkSea, COLOR.darkLand, null);

    // Lights stay on only where every ring overlaps, and all come back when the game is over.
    ctx.save();
    if (state.answer) fade = null;
    const landing = fade?.u;
    if (!state.answer) for (const u of state.used) {
      const ring = u.city.id === landing?.city.id ? null : ringShape(u.city, hardKm(u.ms));
      if (!ring) continue;
      trace(ring);
      ctx.clip();
    }
    ground(COLOR.sea, COLOR.land, COLOR.shore);
    if (landing && fade) {
      const ring = ringShape(landing.city, hardKm(landing.ms));
      const part = Math.min(1, (now - fade.start) / 500);
      if (ring) {
        ctx.beginPath();
        path(sphere);
        path(ring);
        ctx.fillStyle = COLOR.darkSea;
        ctx.globalAlpha = part * 0.9;
        ctx.fill("evenodd");
        ctx.globalAlpha = 1;
      }
      if (part >= 1) fade = null;
    }
    // Belts add up, so the hottest pink is where several pings agree.
    if (!state.answer) for (const u of state.used) {
      const [from, to] = beltKm(u.ms);
      const outer = ringShape(u.city, to);
      const inner = from > 0 ? ringShape(u.city, from) : null;
      if (from > 0 && !inner) continue;
      ctx.beginPath();
      path(outer ?? sphere);
      if (inner) path(inner);
      ctx.fillStyle = COLOR.belt;
      ctx.fill("evenodd");
    }
    ctx.restore();

    // Soft light from the upper left makes it a ball.
    trace(sphere);
    const shade = ctx.createRadialGradient(w / 2 - r * 0.35, h / 2 - r * 0.4, r * 0.1, w / 2, h / 2, r);
    shade.addColorStop(0, "rgba(255,255,255,.2)");
    shade.addColorStop(0.5, "rgba(255,255,255,0)");
    shade.addColorStop(1, "rgba(3,16,34,.5)");
    ctx.fillStyle = shade;
    ctx.fill();

    state.used.forEach((u, i) => {
      const line = outline(u.city, hardKm(u.ms));
      if (!line) return;
      const last = i === state.used.length - 1;
      trace(line);
      ctx.strokeStyle = HEAT_COLOR[warmth(u.ms, u.city.id === state.answer).heat];
      ctx.globalAlpha = last ? 1 : 0.45;
      ctx.lineWidth = last ? 4 : 2;
      ctx.stroke();
      ctx.globalAlpha = 1;
    });

    drawWave(now);
    drawCities(now);
    drawBits(now);
  }

  function drawWave(now: number): void {
    if (!wave) return;
    const part = Math.min(1, (now - wave.start) / wave.ms);
    const reach = Math.min(hardKm(wave.u.ms), 19_900);
    for (let i = 0; i < 4; i++) {
      const p = part - i * 0.07;
      const line = p > 0 && outline(wave.u.city, reach * p);
      if (!line) continue;
      trace(line);
      ctx.strokeStyle = COLOR.wave;
      ctx.globalAlpha = (1 - i * 0.24) * (1 - part * 0.35);
      ctx.lineWidth = 6 - i * 1.3;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function drawCities(now: number): void {
    const base = 3.6 + Math.min(3, (view.zoom - 1) * 1.3);
    const beat = calm() ? 0.5 : (Math.sin(now / 220) + 1) / 2;
    const labels: (LabelBox & { name: string; color: string })[] = [];
    ctx.font = '800 14px "Nunito Variable", sans-serif';
    const label = (c: City, rank: number, color: string) => {
      const [x, y] = at(c);
      labels.push({ id: c.id, name: c.name, x, y: y - base - 13, w: ctx.measureText(c.name).width + 8, h: 18, rank, color });
    };
    const circle = (c: City, r: number, fill: string, edge: string | null = null, line = 2.5) => {
      const [x, y] = at(c);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, 7);
      ctx.fillStyle = fill;
      ctx.fill();
      if (edge) {
        ctx.strokeStyle = edge;
        ctx.lineWidth = line;
        ctx.stroke();
      }
    };
    const usedMs = new Map(state.used.map((u) => [u.city.id, u.ms]));
    for (const c of cities) {
      if (!facing(c)) continue;
      const ms = usedMs.get(c.id);
      if (c.id === state.answer || c.id === state.selected || c.id === wave?.u.city.id) continue;
      if (ms !== undefined) {
        circle(c, base + 3, HEAT_COLOR[warmth(ms, false).heat], COLOR.ink);
        label(c, 2, "#fff");
      } else if (state.disabled.includes(c.id)) circle(c, base * 0.6, "rgba(255,255,255,.2)");
      else if (isRuledOut(c, state.used)) circle(c, base * 0.7, "rgba(143,178,207,.5)");
      else {
        circle(c, c.id === hover ? base + 2.5 : base, COLOR.pin, COLOR.ink, 2);
        if (view.zoom > 1.7 || c.id === hover) label(c, c.id === hover ? 1 : 0, "#fff");
      }
    }
    const special = (id: string | null | undefined, color: string, rank: number) => {
      const c = cities.find((x) => x.id === id);
      if (!c || !facing(c)) return;
      const [x, y] = at(c);
      ctx.beginPath();
      ctx.arc(x, y, base + 7 + beat * 7, 0, 7);
      ctx.strokeStyle = color;
      ctx.globalAlpha = 1 - beat * 0.6;
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.globalAlpha = 1;
      circle(c, base + 4, color, COLOR.ink, 3);
      label(c, rank, color);
    };
    special(wave?.u.city.id, COLOR.wave, 3);
    if (!wave) special(state.selected, COLOR.pick, 3);
    special(state.answer, COLOR.found, 4);

    const shown = new Set(placeLabels(labels));
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    for (const l of labels) {
      if (!shown.has(l.id) || l.x < l.w / 2 || l.x > size.w - l.w / 2) continue;
      ctx.strokeStyle = COLOR.ink;
      ctx.lineWidth = 4;
      ctx.strokeText(l.name, l.x, l.y);
      ctx.fillStyle = l.color;
      ctx.fillText(l.name, l.x, l.y);
    }
  }

  function drawBits(now: number): void {
    bits = bits.filter((b) => now - b.born < 2200);
    for (const b of bits) {
      const t = (now - b.born) / 1000;
      ctx.save();
      ctx.translate(b.x + b.vx * t, b.y + b.vy * t + 420 * t * t);
      ctx.rotate(b.spin * t);
      ctx.globalAlpha = Math.max(0, 1 - t / 2.2);
      ctx.fillStyle = b.color;
      ctx.fillRect(-5, -3, 10, 6);
      ctx.restore();
    }
  }

  let before = performance.now();
  function tick(now: number): void {
    if (!alive) return;
    const gap = Math.min(50, now - before);
    before = now;
    if (turning) {
      const p = Math.min(1, (now - turning.start) / turning.ms);
      const k = ease(p);
      const { from, to } = turning;
      const east = ((to.lon - from.lon + 540) % 360) - 180;
      view = { lon: from.lon + east * k, lat: from.lat + (to.lat - from.lat) * k, zoom: from.zoom + (to.zoom - from.zoom) * k };
      if (p >= 1) turning = null;
    } else if (!touched && !calm()) view.lon += gap * 0.006;
    aim();
    draw(now);
    if (wave) {
      const p = Math.min(1, (now - wave.start) / wave.ms);
      wave.progress(p);
      if (p >= 1) {
        const { u, done } = wave;
        wave = null;
        fade = { u, start: now };
        done();
      }
    }
    frame = calm() && !turning && !fade ? 0 : requestAnimationFrame(tick);
  }
  const wake = (): void => {
    if (!frame && alive) frame = requestAnimationFrame(tick);
  };

  function turnTo(to: View, ms = 900): void {
    touched = true;
    if (calm()) {
      view = to;
      turning = null;
    } else turning = { from: { ...view, lon: (((view.lon % 360) + 540) % 360) - 180 }, to, start: performance.now(), ms };
    wake();
  }

  // One finger turns, two fingers or the wheel zoom, a press that barely moves picks a city.
  const fingers = new Map<number, { x: number; y: number }>();
  let pressed: { x: number; y: number; moved: boolean } | null = null;
  const spread = () => {
    const [a, b] = [...fingers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  const zoomBy = (by: number) => {
    view.zoom = Math.min(MAX_ZOOM, Math.max(1, view.zoom * by));
    touched = true;
    turning = null;
    wake();
  };
  const place = (e: MouseEvent): [number, number] => {
    const box = canvas.getBoundingClientRect();
    return [e.clientX - box.left, e.clientY - box.top];
  };
  function cityAt(e: MouseEvent, reach: number): string | null {
    const used = new Set(state.used.map((u) => u.city.id));
    const open = cities.filter((c) => facing(c) && !used.has(c.id) && !state.disabled.includes(c.id));
    return nearestCity(place(e), open.map((c) => ({ id: c.id, x: at(c)[0], y: at(c)[1] })), reach);
  }
  canvas.addEventListener("pointerdown", (e) => {
    canvas.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    pressed = { x: e.clientX, y: e.clientY, moved: fingers.size > 1 };
    touched = true;
  });
  canvas.addEventListener("pointermove", (e) => {
    const last = fingers.get(e.pointerId);
    if (!last) {
      const over = e.pointerType === "mouse" ? cityAt(e, 16) : null;
      if (over !== hover) {
        hover = over;
        canvas.style.cursor = over ? "pointer" : "";
        wake();
      }
      return;
    }
    if (pressed && Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) > WOBBLE_PX) pressed.moved = true;
    const wide = spread();
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size === 2 && wide) zoomBy(spread() / wide);
    else if (pressed?.moved && fingers.size === 1) {
      turning = null;
      const degrees = 57.3 / projection.scale();
      view.lon -= ((e.clientX - last.x) * degrees) / Math.max(0.3, Math.cos((view.lat * Math.PI) / 180));
      view.lat = Math.max(-85, Math.min(85, view.lat + (e.clientY - last.y) * degrees));
      wake();
    }
  });
  const lift = (e: PointerEvent) => {
    fingers.delete(e.pointerId);
    if (e.type === "pointerup" && pressed && !pressed.moved && fingers.size === 0) {
      const id = cityAt(e, TAP_PX);
      if (id) onSelect(id);
    }
    if (fingers.size === 0) pressed = null;
  };
  canvas.addEventListener("pointerup", lift);
  canvas.addEventListener("pointercancel", lift);
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    zoomBy(Math.exp(-e.deltaY * 0.0015));
  }, { passive: false });

  const buttons = document.createElement("div");
  buttons.className = "zoom";
  for (const [sign, name, by] of [["+", "Zoom in", 1.6], ["−", "Zoom out", 1 / 1.6]] as const) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = sign;
    b.setAttribute("aria-label", name);
    b.addEventListener("click", () => turnTo({ ...view, zoom: Math.min(MAX_ZOOM, Math.max(1, view.zoom * by)) }, 250));
    buttons.append(b);
  }
  el.append(buttons);

  const resized = new ResizeObserver(() => {
    const [w, h] = [el.clientWidth, el.clientHeight];
    if (!w || !h) return;
    const sharp = Math.min(2, devicePixelRatio || 1);
    size = { w, h };
    canvas.width = Math.round(w * sharp);
    canvas.height = Math.round(h * sharp);
    ctx.setTransform(sharp, 0, 0, sharp, 0, 0);
    aim();
    draw(performance.now());
    wake();
  });
  resized.observe(el);
  void document.fonts.load('800 14px "Nunito Variable"').then(wake);
  wake();

  function focus(): void {
    const home = cities.find((c) => c.id === state.answer);
    if (home) return turnTo({ lat: home.lat, lon: home.lon, zoom: 2.4 }, 1200);
    const last = state.used.at(-1)?.city;
    if (!last) return;
    const seen = viewOf(cities.filter((c) => !isRuledOut(c, state.used)));
    turnTo(seen.zoom > 1 ? seen : { lat: last.lat, lon: last.lon, zoom: 1 });
  }

  return {
    update(s) {
      state = s;
      wake();
    },
    ping(u, progress) {
      if (calm()) {
        progress(1);
        return Promise.resolve();
      }
      turnTo({ lat: u.city.lat, lon: u.city.lon, zoom: Math.min(view.zoom, 1.4) }, 450);
      return new Promise((done) => {
        wave = { u, start: performance.now() + 150, ms: flightMs(u.ms), progress, done };
        wake();
      });
    },
    focus,
    look: (c) => turnTo({ lat: c.lat, lon: c.lon, zoom: Math.max(view.zoom, 1.4) }, 600),
    celebrate(c) {
      if (calm()) return;
      const [x, y] = facing(c) ? at(c) : [size.w / 2, size.h / 2];
      const born = performance.now();
      const colors = Object.values(HEAT_COLOR);
      bits = Array.from({ length: 110 }, (_, i) => {
        const angle = Math.random() * Math.PI * 2;
        const speed = 120 + Math.random() * 380;
        return { x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 220, spin: Math.random() * 14 - 7, color: colors[i % colors.length]!, born };
      });
      wake();
    },
    destroy() {
      alive = false;
      cancelAnimationFrame(frame);
      resized.disconnect();
      el.replaceChildren();
    },
  };
}
