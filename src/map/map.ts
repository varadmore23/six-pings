import { geoGraticule10, geoNaturalEarth1, geoPath, type GeoPermissibleObjects } from "d3-geo";
import { select } from "d3-selection";
import "d3-transition";
import { zoom, zoomIdentity, type D3ZoomEvent, type ZoomTransform } from "d3-zoom";
import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import land110 from "world-atlas/land-110m.json";
import { distanceKm, hardKm, isRuledOut, likelyKm } from "../rules/geo.ts";
import type { City, UsedPing } from "../rules/types.ts";
import { nearestCity, ringShape } from "./rings.ts";

export interface MapState {
  used: UsedPing[];
  /** Cities with no ping today. */
  disabled: string[];
  selected: string | null;
  /** Set only once the game is over. */
  answer: string | null;
}

export interface WorldMap {
  update(s: MapState): void;
}

const TAP_PX = 24;
const MAX_ZOOM = 8;
/** At the end, show the answer and the pings around it rather than the whole world. */
const END_VIEW_KM = 5000;
const atlas = land110 as unknown as Topology<{ land: GeometryCollection }>;
const land = feature(atlas, atlas.objects.land) as GeoPermissibleObjects;
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export function createMap(el: HTMLElement, cities: City[], onSelect: (id: string) => void): WorldMap {
  const svg = select(el).append("svg").attr("class", "map").attr("role", "img")
    .attr("aria-label", "World map. Every ping is also listed as text below.");
  const defs = svg.append("defs");
  const world = svg.append("g");
  const projection = geoNaturalEarth1();
  const path = geoPath(projection);
  let state: MapState = { used: [], disabled: [], selected: null, answer: null };
  let view: ZoomTransform = zoomIdentity;
  let width = 0;
  let height = 0;

  const at = (c: City) => projection([c.lon, c.lat])!;

  const zoomer = zoom<SVGSVGElement, unknown>()
    .scaleExtent([1, MAX_ZOOM])
    .on("zoom", (e: D3ZoomEvent<SVGSVGElement, unknown>) => {
      view = e.transform;
      world.attr("transform", view.toString());
      sizeMarks();
    });
  svg.call(zoomer).on("dblclick.zoom", null);
  svg.on("click", (e: MouseEvent) => {
    const box = svg.node()!.getBoundingClientRect();
    const dots = cities.map((c) => {
      const [x, y] = view.apply(at(c));
      return { id: c.id, x, y };
    });
    const id = nearestCity([e.clientX - box.left, e.clientY - box.top], dots, TAP_PX);
    if (id) onSelect(id);
  });

  const buttons = select(el).append("div").attr("class", "zoom");
  for (const [sign, label, by] of [["+", "Zoom in", 1.8], ["−", "Zoom out", 1 / 1.8]] as const) {
    buttons.append("button").attr("type", "button").attr("aria-label", label).text(sign)
      .on("click", () => svg.transition().duration(calm() ? 0 : 200).call(zoomer.scaleBy, by));
  }

  /** Dots and names keep their size on screen at any zoom. */
  function sizeMarks(): void {
    world.selectAll<SVGCircleElement, City>("circle.dot").attr("r", (c) => (marked(c) ? 6 : 3.5) / view.k);
    world.selectAll<SVGTextElement, City>("text")
      .style("font-size", `${13 / view.k}px`).style("stroke-width", `${4 / view.k}px`).attr("dy", -10 / view.k);
  }

  const marked = (c: City): boolean =>
    c.id === state.selected || c.id === state.answer || state.used.some((u) => u.city.id === c.id);

  function kind(c: City): string {
    if (c.id === state.answer) return "answer";
    if (c.id === state.selected) return "selected";
    if (state.used.some((u) => u.city.id === c.id)) return "used";
    if (state.disabled.includes(c.id)) return "silent";
    return isRuledOut(c, state.used) ? "out" : "open";
  }

  function draw(): void {
    if (!width) return;
    defs.selectAll("*").remove();
    world.selectAll("*").remove();
    const ground = (g: typeof world, look: string) => {
      g.append("path").attr("class", `sea ${look}`).attr("d", path({ type: "Sphere" }));
      g.append("path").attr("class", `grid ${look}`).attr("d", path(geoGraticule10()));
      g.append("path").attr("class", `land ${look}`).attr("d", path(land));
    };

    ground(world, "dim");
    // Each solid ring clips a group inside the last one, so only the shared area stays bright.
    let bright = world;
    state.used.forEach((u, i) => {
      const shape = ringShape(u.city, hardKm(u.ms));
      if (!shape) return;
      defs.append("clipPath").attr("id", `ring-${i}`).append("path").attr("d", path(shape));
      bright = bright.append("g").attr("clip-path", `url(#ring-${i})`);
    });
    ground(bright, "bright");

    state.used.forEach((u, i) => {
      const last = i === state.used.length - 1 ? " last" : "";
      const hard = ringShape(u.city, hardKm(u.ms));
      const likely = ringShape(u.city, likelyKm(u.ms));
      if (hard) world.append("path").attr("class", `ring hard${last}`).attr("d", path(hard));
      if (likely) world.append("path").attr("class", `ring likely${last}`).attr("d", path(likely));
    });

    const important = (c: City) => (c.id === state.answer ? 2 : Number(marked(c)));
    const ordered = [...cities].sort((a, b) => important(a) - important(b));
    world.selectAll("circle.dot").data(ordered).join("circle")
      .attr("class", (c) => `dot ${kind(c)}`).attr("data-city", (c) => c.id)
      .attr("cx", (c) => at(c)[0]).attr("cy", (c) => at(c)[1]);
    world.selectAll("text").data(ordered.filter(marked)).join("text")
      .attr("class", (c) => `name ${kind(c)}`).attr("x", (c) => at(c)[0]).attr("y", (c) => at(c)[1])
      .text((c) => c.name);
    sizeMarks();
  }

  /** Moves the view to the cities still possible, which matters most on a phone. */
  function focus(): void {
    const home = cities.find((c) => c.id === state.answer);
    const left = home
      ? cities.filter((c) => marked(c) && distanceKm(c, home) < END_VIEW_KM)
      : cities.filter((c) => !isRuledOut(c, state.used));
    if (!width || !state.used.length || !left.length) return;
    const xs = left.map((c) => at(c)[0]);
    const ys = left.map((c) => at(c)[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const pad = 70;
    const k = Math.max(1, Math.min(5, (width - 2 * pad) / Math.max(x1 - x0, 1), (height - 2 * pad) / Math.max(y1 - y0, 1)));
    const to = zoomIdentity.translate(width / 2, height / 2).scale(k).translate(-(x0 + x1) / 2, -(y0 + y1) / 2);
    svg.transition().duration(calm() ? 0 : 700).call(zoomer.transform, to);
  }

  new ResizeObserver(() => {
    const [w, h] = [el.clientWidth, el.clientHeight];
    if (!w || !h || (w === width && h === height)) return;
    [width, height] = [w, h];
    svg.attr("width", w).attr("height", h);
    projection.fitExtent([[6, 6], [w - 6, h - 6]], { type: "Sphere" });
    zoomer.extent([[0, 0], [w, h]]).translateExtent([[0, 0], [w, h]]);
    svg.call(zoomer.transform, zoomIdentity);
    draw();
    focus();
  }).observe(el);

  return {
    update(s) {
      const moved = s.used.length !== state.used.length || s.answer !== state.answer;
      state = s;
      draw();
      if (moved) focus();
    },
  };
}
