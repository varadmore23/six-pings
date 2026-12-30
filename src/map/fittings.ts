import { radiusOf, type Eye } from "./sphere.ts";

// The furniture around the globe, the same in the game and on the landing page.

/** The dark recess the globe hangs in. */
export function drawWell(ctx: CanvasRenderingContext2D, rect: { x: number; y: number; w: number; h: number }, at: Eye): void {
  const well = ctx.createRadialGradient(at.x, at.y, radiusOf(rect) * 0.8, at.x, at.y, Math.max(rect.w, rect.h) * 0.62);
  well.addColorStop(0, "#1d4840");
  well.addColorStop(1, "#0d2622");
  ctx.fillStyle = well;
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
}

/** The brass ring that carries the globe, marked every ten degrees. */
export function drawRing(ctx: CanvasRenderingContext2D, { x, y, r }: Eye): void {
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

/** A city's socket: a stud from afar, with its hole from close by. It is a flat disc, so it narrows towards the rim. */
export function drawStud(ctx: CanvasRenderingContext2D, x: number, y: number, depth: number, globe: Eye, r: number): void {
  const disc = (size: number, style: string) => {
    ctx.beginPath();
    ctx.ellipse(x, y, size * Math.max(0.3, depth), size, Math.atan2(y - globe.y, x - globe.x), 0, 7);
    ctx.fillStyle = style;
    ctx.fill();
  };
  disc(r + 1, "rgba(10,8,7,.8)");
  disc(r, "#dcae52");
  if (r > 3.2) disc(r * 0.52, "#0a0807");
}
