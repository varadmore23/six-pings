import { geoCircle, geoEquirectangular, geoOrthographic, geoPath, type GeoPermissibleObjects } from "d3-geo";
import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import land110 from "world-atlas/land-110m.json";
import { EVERYWHERE_KM, QUICK_MS, hardKm, likelyKm } from "../rules/geo.ts";
import { CLOSER, FURTHER, LEFTOVER } from "../rules/glow.ts";
import type { LatLon, UsedPing } from "../rules/types.ts";
import type { Eye } from "./sphere.ts";

// The skin of the globe: enamel sea and raised land. The land itself is lit, brightest where the server probably is,
// and goes dark where it cannot be.

const EARTH_KM = 6371;
const MOST = 6;
const RAD = Math.PI / 180;

export interface Skin {
  view: LatLon;
  eye: Eye;
  used: UsedPing[];
  /** How far the last ping has taken effect, from 0 to 1. */
  part: number;
  /** The best fit of any city, before and after the last ping. */
  best: number;
  /** 1 lights the whole globe evenly, as before the first ping. */
  even: number;
  /** The line a ping draws as it spreads. */
  wave: { from: LatLon; km: number } | null;
}

const atlas = land110 as unknown as Topology<{ land: GeometryCollection }>;
const land = feature(atlas, atlas.objects.land) as GeoPermissibleObjects;

const VERTEX = `#version 300 es
in vec2 at;
void main() { gl_Position = vec4(at, 0., 1.); }`;

const f = (n: number) => n.toFixed(6);
const FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D u_land;
uniform vec3 u_eye;      // middle and radius, in canvas pixels from the bottom left
uniform mat3 u_turn;     // columns: east, north and forward at the middle of the view
uniform vec3 u_from[${MOST}];
uniform vec3 u_ping[${MOST}]; // hard limit, likely distance, how far it has taken effect
uniform int u_count;
uniform float u_best;
uniform float u_even;
uniform vec4 u_wave;     // where from, and kilometres, below 0 for none
uniform float u_sharp;
out vec4 color;

const float PI = 3.14159265;
float km(vec3 p, vec3 q) { return ${f(EARTH_KM)} * 2. * asin(min(1., length(p - q) / 2.)); }
vec3 heat(float v) {
  vec3 a = mix(vec3(.43, .19, .115), vec3(.74, .31, .12), smoothstep(0., .4, v));
  a = mix(a, vec3(.95, .61, .20), smoothstep(.35, .72, v));
  return mix(a, vec3(1., .90, .60), smoothstep(.7, 1., v));
}
void main() {
  vec2 q = (gl_FragCoord.xy - u_eye.xy) / u_eye.z;
  float far = length(q);
  float px = 1. / u_eye.z;
  if (far > 1.) { color = vec4(0.); return; }
  vec3 n = vec3(q, sqrt(1. - far * far));
  vec3 p = u_turn * n;
  float lat = asin(clamp(p.z, -1., 1.));
  float lon = atan(p.y, p.x);
  vec2 uv = vec2(lon / (2. * PI) + .5, .5 - lat / PI);

  // How high the land stands here, and which way it slopes.
  vec2 e = vec2(1. / 2048., 1. / 1024.);
  float h = textureLod(u_land, uv, 0.).r;
  float c = max(.12, cos(lat));
  vec2 slope = vec2(
    textureLod(u_land, uv + vec2(e.x, 0.), 0.).r - textureLod(u_land, uv - vec2(e.x, 0.), 0.).r,
    textureLod(u_land, uv - vec2(0., e.y), 0.).r - textureLod(u_land, uv + vec2(0., e.y), 0.).r) / (4. * PI * e.x) / vec2(c, 1.);
  float steep = length(slope);
  float shore = (h - .46) / max(steep, 2.) * u_eye.z; // pixels from the coast, above 0 on land
  float ground = clamp(shore + .5, 0., 1.);

  // What the pings say about this place.
  float fits = 1., open = 1.;
  for (int i = 0; i < u_count; i++) {
    float d = km(p, u_from[i]);
    vec3 g = u_ping[i];
    float off = log(max(d, 1.) / max(g.y, 1.));
    float s = off < 0. ? ${f(CLOSER)} : ${f(FURTHER)};
    float fit = g.y > 0. ? ${f(LEFTOVER)} + ${f(1 - LEFTOVER)} * exp(-off * off / (2. * s * s)) : 1.;
    float within = clamp((g.x - d) * u_eye.z / ${f(EARTH_KM)} / u_sharp + .5, 0., 1.);
    fits *= mix(1., fit, g.z);
    open *= mix(1., within, g.z);
  }
  float v = clamp(fits / u_best, 0., 1.);

  vec3 soil = mix(vec3(.105, .088, .078), mix(heat(v), vec3(.93, .85, .67), u_even), max(open, u_even));
  vec3 sea = mix(vec3(.075, .175, .160), mix(vec3(.25, .50, .455) + .10 * v, vec3(.31, .60, .55), u_even), max(open, u_even));

  // Engraved lines every 30 and 20 degrees, on the sea only.
  vec2 deg = vec2(lon, lat) * 180. / PI;
  vec2 line = abs(fract(deg / vec2(30., 20.) + .5) - .5) * vec2(30., 20.) * PI / 180. * vec2(cos(lat), 1.) * u_eye.z;
  float ruled = 1. - smoothstep(.4 * u_sharp, 1.1 * u_sharp, min(line.x, line.y) / max(.35, n.z));
  sea *= 1. - .22 * ruled * step(abs(deg.y), 81.);

  vec3 skin = mix(sea, soil, ground);
  float rim = smoothstep(2.2 * u_sharp, .6 * u_sharp, abs(shore));
  skin = mix(skin, vec3(.05, .08, .075), .72 * rim);

  // Light from the upper left. Land catches it on its edges.
  vec3 east = vec3(-sin(lon), cos(lon), 0.);
  vec3 north = cross(p, east);
  vec3 bent = normalize(p - (east * slope.x + north * slope.y) * .012);
  vec3 lamp = u_turn * normalize(vec3(-.48, .62, .72));
  float day = max(0., dot(bent, lamp));
  float glowing = ground * (1. - u_even) * open * v;
  vec3 lit = skin * mix(.60 + .50 * day, 1.04, .6 * glowing);
  float gloss = pow(max(0., dot(reflect(-lamp, bent), u_turn[2])), 26.);
  lit += vec3(1., .97, .88) * gloss * mix(.17, .07, ground);
  lit *= 1. - .38 * pow(far, 9.);

  if (u_wave.w >= 0.) {
    float w = abs(km(p, u_wave.xyz) - u_wave.w) * u_eye.z / ${f(EARTH_KM)};
    lit = mix(lit, vec3(.957, .925, .847), smoothstep(2.4 * u_sharp, 1.2 * u_sharp, w));
  }
  float edge = clamp((1. - far) / px + .5, 0., 1.);
  color = vec4(lit * edge, edge);
}`;

/** Land as heights from 0 to 1, with soft shores so that it can catch the light. */
function landHeights(): { data: Uint8Array; w: number; h: number } {
  const [w, h] = [2048, 1024];
  const c = document.createElement("canvas");
  [c.width, c.height] = [w, h];
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  geoPath(geoEquirectangular().scale(w / (2 * Math.PI)).translate([w / 2, h / 2]).precision(0.1), ctx)(land);
  ctx.fill();
  const { data } = ctx.getImageData(0, 0, w, h);
  let from: Float32Array<ArrayBufferLike> = Float32Array.from({ length: w * h }, (_, i) => data[i * 4 + 3]!);
  let to: Float32Array<ArrayBufferLike> = new Float32Array(w * h);
  // Two soft passes each way. West and east meet, north and south do not.
  for (const down of [false, true, false, true]) {
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const near = (d: number) => (down ? from[Math.max(0, Math.min(h - 1, y + d)) * w + x]! : from[y * w + ((x + d + w) % w)]!);
        to[y * w + x] = (near(-1) + near(0) + near(1)) / 3;
      }
    [from, to] = [to, from];
  }
  return { data: Uint8Array.from(from), w, h };
}

const unit = (p: LatLon): [number, number, number] =>
  [Math.cos(p.lat * RAD) * Math.cos(p.lon * RAD), Math.cos(p.lat * RAD) * Math.sin(p.lon * RAD), Math.sin(p.lat * RAD)];

export interface Surface {
  /** Draws the globe into a context whose units are page pixels. */
  paint(ctx: CanvasRenderingContext2D, size: { w: number; h: number }, sharp: number, s: Skin): void;
}

/** Drawn by the graphics chip. Null where the browser does not offer it. */
function shaded(): Surface | null {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: false, depth: false, preserveDrawingBuffer: true });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [type, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, text);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn("The globe is drawn plainly:", gl.getProgramInfoLog(program), ...(gl.getAttachedShaders(program) ?? []).map((x) => gl.getShaderInfoLog(x)));
    return null;
  }
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const at = gl.getAttribLocation(program, "at");
  gl.enableVertexAttribArray(at);
  gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
  const { data, w, h } = landHeights();
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const u = (name: string) => gl.getUniformLocation(program, name);
  const [eye, turn, from, ping, count, best, even, wave, fine] = ["u_eye", "u_turn", "u_from", "u_ping", "u_count", "u_best", "u_even", "u_wave", "u_sharp"].map(u);
  let last = "";

  return {
    paint(ctx, size, sharp, s) {
      const key = JSON.stringify([size, sharp, s.view, s.eye, s.used.map((p) => [p.city.id, p.ms]), s.part, s.best, s.even, s.wave]);
      if (key !== last) {
        last = key;
        const [cw, ch] = [Math.max(1, Math.round(size.w * sharp)), Math.max(1, Math.round(size.h * sharp))];
        if (canvas.width !== cw || canvas.height !== ch) [canvas.width, canvas.height] = [cw, ch];
        gl.viewport(0, 0, cw, ch);
        gl.uniform3f(eye!, s.eye.x * sharp, ch - s.eye.y * sharp, s.eye.r * sharp);
        const [lat, lon] = [s.view.lat * RAD, s.view.lon * RAD];
        gl.uniformMatrix3fv(turn!, false, [
          -Math.sin(lon), Math.cos(lon), 0,
          -Math.sin(lat) * Math.cos(lon), -Math.sin(lat) * Math.sin(lon), Math.cos(lat),
          ...unit(s.view),
        ]);
        const used = s.used.slice(-MOST);
        if (used.length) {
          gl.uniform3fv(from!, used.flatMap((p) => unit(p.city)));
          gl.uniform3fv(ping!, used.flatMap((p, i) => [Math.min(hardKm(p.ms), EVERYWHERE_KM * 2), p.ms < QUICK_MS ? 0 : likelyKm(p.ms), i === used.length - 1 ? s.part : 1]));
        }
        gl.uniform1i(count!, used.length);
        gl.uniform1f(best!, s.best);
        gl.uniform1f(even!, s.even);
        gl.uniform4fv(wave!, s.wave ? [...unit(s.wave.from), s.wave.km] : [0, 0, 0, -1]);
        gl.uniform1f(fine!, sharp);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      if (gl.isContextLost()) {
        last = "";
        plain.paint(ctx, size, sharp, s);
      } else ctx.drawImage(canvas, 0, 0, size.w, size.h);
    },
  };
}

/** For browsers without the graphics chip: the same facts, in flat colours. */
export const plain: Surface = {
  paint(ctx, _size, _sharp, s) {
    const path = geoPath(geoOrthographic().rotate([-s.view.lon, -s.view.lat]).scale(s.eye.r).translate([s.eye.x, s.eye.y]).clipAngle(90).precision(0.5), ctx);
    const fill = (shape: GeoPermissibleObjects, style: string) => {
      ctx.beginPath();
      path(shape);
      ctx.fillStyle = style;
      ctx.fill();
    };
    fill({ type: "Sphere" }, "#4f998c");
    fill(land, s.even > 0.5 ? "#edd9ab" : "#e09a3c");
    if (s.even > 0.5) return;
    for (const { city, ms } of s.used) {
      const beyond = 180 - (hardKm(ms) / EVERYWHERE_KM) * 180;
      if (beyond > 0) fill(geoCircle().center([city.lon + 180, -city.lat]).radius(beyond)(), "rgba(12,26,23,.72)");
    }
  },
};

let shared: Surface | null = null;
/** One surface for the whole visit, because browsers allow only a few. */
export function surface(): Surface {
  return (shared ??= shaded() ?? plain);
}
