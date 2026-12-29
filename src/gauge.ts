import type { Heat } from "./rules/warmth.ts";

const SVG = "http://www.w3.org/2000/svg";
/** Where each zone ends, coldest last. Every zone gets a quarter of the dial. */
const ENDS = [0, 15, 50, 120, 300];
const SWEEP = 100;

/** Needle position: 1 is burning, 0 is freezing. It falls while the reply is on its way. */
export function needle(ms: number): number {
  for (let i = 1; i < ENDS.length; i++) {
    const [from, to] = [ENDS[i - 1]!, ENDS[i]!];
    if (ms < to) return 1 - (i - 1 + (ms - from) / (to - from)) / 4;
  }
  return 0;
}

export interface Gauge {
  el: HTMLElement;
  rest(): void;
  show(ms: number): void;
  land(heat: Heat, word: string): void;
}

/** A panel meter. The words beside it carry the same news, so it is hidden from screen readers. */
export function createGauge(): Gauge {
  const el = document.createElement("div");
  el.className = "gauge";
  el.setAttribute("aria-hidden", "true");
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 200 112");
  const angle = (part: number) => ((-90 - SWEEP / 2 + part * SWEEP) * Math.PI) / 180;
  const at = (part: number, r: number) => `${(100 + Math.cos(angle(part)) * r).toFixed(2)} ${(122 + Math.sin(angle(part)) * r).toFixed(2)}`;
  const arc = (from: number, to: number, r: number) => `M${at(from, r)}A${r} ${r} 0 0 1 ${at(to, r)}`;
  const zones = ["freezing", "lukewarm", "hot", "burning"]
    .map((z, i) => `<path class="zone ${z}" d="${arc(i / 4 + 0.006, (i + 1) / 4 - 0.006, 96)}"/>`).join("");
  const ticks = Array.from({ length: 21 }, (_, i) => `<path class="tick" d="M${at(i / 20, 87)}L${at(i / 20, i % 5 ? 82 : 77)}"/>`).join("");
  svg.innerHTML = `${zones}${ticks}<text class="ends" x="12" y="84">Cold</text><text class="ends" x="188" y="84" text-anchor="end">Hot</text><g class="needle"><path d="M100 122V32"/></g><circle class="hub" cx="100" cy="122" r="17"/>`;
  const text = document.createElement("p");
  el.append(svg, text);
  const hand = svg.querySelector<SVGGElement>(".needle")!;
  const point = (part: number) => (hand.style.transform = `rotate(${(-SWEEP / 2 + part * SWEEP).toFixed(1)}deg)`);

  const gauge: Gauge = {
    el,
    rest() {
      el.className = "gauge";
      text.textContent = "";
      point(0);
    },
    show(ms) {
      el.className = "gauge live";
      text.textContent = `${Math.round(ms)} ms`;
      point(needle(ms));
    },
    land(heat, word) {
      el.className = `gauge landed ${heat}`;
      text.textContent = word;
    },
  };
  gauge.rest();
  return gauge;
}
