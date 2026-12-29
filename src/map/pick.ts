/** How long a reply takes on screen. Slower replies feel slower. */
export const flightMs = (ms: number): number => Math.min(1600, 600 + ms * 2.5);

export interface Dot {
  id: string;
  x: number;
  y: number;
}

export function nearestCity([x, y]: [number, number], dots: Dot[], maxPx: number): string | null {
  let best: string | null = null;
  let bestPx = maxPx;
  for (const d of dots) {
    const px = Math.hypot(d.x - x, d.y - y);
    if (px <= bestPx) [best, bestPx] = [d.id, px];
  }
  return best;
}

export interface LabelBox extends Dot {
  w: number;
  h: number;
  rank: number;
}

/** Which names to draw so that none overlap. Higher rank goes first. */
export function placeLabels(boxes: LabelBox[]): string[] {
  const placed: LabelBox[] = [];
  for (const b of [...boxes].sort((a, c) => c.rank - a.rank)) {
    const free = placed.every((p) => Math.abs(p.x - b.x) > (p.w + b.w) / 2 || Math.abs(p.y - b.y) > (p.h + b.h) / 2);
    if (free) placed.push(b);
  }
  return placed.map((p) => p.id);
}
