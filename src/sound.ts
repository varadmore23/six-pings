import type { Heat } from "./rules/warmth.ts";

// A telephone exchange. Sounds are recordings from src/sounds where there is one. The rest, and every sound until the
// recordings have arrived, are made on the spot from notes and noise.

export type Sound = Exclude<Heat, "found"> | "win" | "lose" | "lift" | "plug" | "drop" | "line" | "relays" | "key" | "flip";

export interface Note {
  /** Seconds after the sound starts. */
  at: number;
  dur: number;
  freq: number;
  /** Slides to this pitch. */
  to?: number;
  /** "noise" is a click or thud, centred on `freq`. */
  type: OscillatorType | "noise";
  gain: number;
  /** Held at full strength instead of dying away like a struck bell. */
  held?: boolean;
}

export interface SoundOptions {
  /** For "win": how many pings it took. */
  pings?: number;
  /** For "line": seconds until the reply lands. */
  seconds?: number;
  /** For "relays": how many cities went out. */
  out?: number;
}

/** A small brass bell: a few tones that do not quite agree. */
const bell = (freq: number, at: number, dur: number, gain: number): Note[] =>
  ([[1, 1], [2.76, 0.45], [5.4, 0.2]] as const).map(([times, part]) => ({ at, dur: dur / Math.sqrt(times), freq: freq * times, type: "sine", gain: gain * part }));

const click = (at: number, freq: number, gain: number, dur = 0.025): Note => ({ at, dur, freq, type: "noise", gain });

const BELL = { freezing: 262, lukewarm: 392, hot: 587, burning: 880 };

export function recipe(sound: Sound, o: SoundOptions = {}): Note[] {
  switch (sound) {
    case "key":
      return [click(0, 1800, 2), click(0.05, 1200, 1.4)];
    case "flip":
      return Array.from({ length: 7 }, (_, i) => click(i * 0.026, 1500 + i * 190, 0.5 + i * 0.08, 0.02));
    case "lift":
      return [click(0, 2600, 1.6), { at: 0, dur: 0.07, freq: 300, to: 520, type: "triangle", gain: 0.12 }];
    case "drop":
      return [click(0.03, 700, 0.6, 0.05), { at: 0.03, dur: 0.12, freq: 190, to: 90, type: "sine", gain: 0.35 }];
    case "plug":
      return [click(0, 3000, 0.7), click(0.045, 900, 0.9, 0.06), { at: 0.045, dur: 0.16, freq: 150, to: 60, type: "sine", gain: 0.7 }];
    case "line": {
      const seconds = o.seconds ?? 1;
      const ticks = Array.from({ length: Math.floor(seconds / 0.085) }, (_, i) => click(0.1 + i * 0.085, 1500 - i * 40, 0.8));
      const hum = ([350, 440] as const).map((freq): Note => ({ at: 0.06, dur: Math.max(0.1, seconds - 0.1), freq, type: "sine", gain: 0.07, held: true }));
      return [...hum, ...ticks.filter((t) => t.at < seconds - 0.03)];
    }
    case "relays": {
      const many = Math.min(60, Math.round(o.out ?? 0));
      // Spread like falling dominoes: crowded at first, then a few stragglers.
      return Array.from({ length: many }, (_, i) => click((i / many) ** 1.6 * 0.7 + ((i * 7) % 5) * 0.006, 1100 + ((i * 53) % 9) * 260, 0.8, 0.02));
    }
    case "freezing":
    case "lukewarm":
    case "hot":
      return bell(BELL[sound], 0, 1.1, 0.4);
    case "burning":
      return [...bell(BELL.burning, 0, 0.9, 0.4), ...bell(BELL.burning, 0.16, 1.1, 0.4)];
    case "win": {
      // The far telephone rings: two bells and one quick clapper, in bursts.
      const bursts = 2 + Math.ceil((6 - (o.pings ?? 6)) / 2);
      return Array.from({ length: bursts }, (_, b) =>
        Array.from({ length: 12 }, (_, i) => bell(i % 2 ? 1480 : 1245, b * 0.95 + i * 0.045, i > 9 ? 0.8 : 0.22, 0.2))).flat(2);
    }
    case "lose":
      return Array.from({ length: 4 }, (_, i) => [480, 620].map((freq): Note => ({ at: 0.2 + i * 0.6, dur: 0.3, freq, type: "sine", gain: 0.2, held: true }))).flat();
  }
}

function hiss(ctx: BaseAudioContext): AudioBuffer {
  const buffer = ctx.createBuffer(1, ctx.sampleRate / 4, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}

export function schedule(ctx: BaseAudioContext, notes: Note[], start: number): void {
  const out = ctx.createDynamicsCompressor();
  out.connect(ctx.destination);
  let noise: AudioBuffer | null = null;
  for (const n of notes) {
    const from = start + n.at;
    const until = from + n.dur;
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, from);
    amp.gain.exponentialRampToValueAtTime(n.gain, from + 0.004);
    if (n.held) amp.gain.setValueAtTime(n.gain, Math.max(from + 0.005, until - 0.02));
    amp.gain.exponentialRampToValueAtTime(0.0001, until);
    amp.connect(out);
    let source: AudioScheduledSourceNode;
    if (n.type === "noise") {
      const hit = ctx.createBufferSource();
      hit.buffer = noise ??= hiss(ctx);
      const band = ctx.createBiquadFilter();
      band.type = "bandpass";
      band.frequency.value = n.freq;
      band.Q.value = 1.2;
      hit.connect(band).connect(amp);
      source = hit;
    } else {
      const osc = ctx.createOscillator();
      osc.type = n.type;
      osc.frequency.setValueAtTime(n.freq, from);
      if (n.to) osc.frequency.exponentialRampToValueAtTime(n.to, until);
      osc.connect(amp);
      source = osc;
    }
    source.start(from);
    source.stop(until + 0.02);
  }
}

/** One playing of a recording. */
export interface Take {
  file: string;
  /** Seconds after the sound starts. */
  at: number;
  /** Speed, and so pitch. */
  rate: number;
  gain: number;
  /** Cut off after this long. */
  seconds?: number;
}

const PITCH = { freezing: 0.6, lukewarm: 0.8, hot: 1.07, burning: 1.35 };

/** Which recordings make up a sound. */
export function takes(sound: Sound, o: SoundOptions = {}): Take[] {
  const take = (file: string, more: Partial<Take> = {}): Take => ({ file, at: 0, rate: 1, gain: 0.8, ...more });
  switch (sound) {
    case "freezing":
    case "lukewarm":
    case "hot":
      return [take("bell", { rate: PITCH[sound] })];
    case "burning":
      return [take("bell", { rate: PITCH.burning }), take("bell", { rate: PITCH.burning, at: 0.16 })];
    case "line":
      return [take("line", { gain: 0.45, seconds: o.seconds ?? 1 })];
    case "relays":
      return o.out ? [take("relays", { gain: Math.min(0.8, 0.25 + o.out / 100) })] : [];
    case "key":
    case "lift":
    case "flip":
      return [take(sound, { gain: 0.5 })];
    default:
      return [take(sound)];
  }
}

const urls = Object.fromEntries(
  Object.entries(import.meta.glob<string>("./sounds/*.mp3", { eager: true, query: "?url", import: "default" })).map(([path, url]) => [path.slice(9, -4), url]),
);

/** The bytes of a file, or of a file packed into the page itself. */
async function bytesOf(url: string): Promise<ArrayBuffer> {
  if (!url.startsWith("data:")) return (await fetch(url)).arrayBuffer();
  return Uint8Array.from(atob(url.slice(url.indexOf(",") + 1)), (c) => c.charCodeAt(0)).buffer;
}

function playTake(ctx: BaseAudioContext, buffer: AudioBuffer, t: Take, start: number): void {
  const from = start + t.at;
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(t.gain, from);
  amp.connect(ctx.destination);
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = t.rate;
  source.connect(amp);
  source.start(from);
  if (t.seconds !== undefined) {
    amp.gain.setValueAtTime(t.gain, from + Math.max(0, t.seconds - 0.06));
    amp.gain.linearRampToValueAtTime(0.0001, from + t.seconds);
    source.stop(from + t.seconds + 0.02);
  }
}

export interface Player {
  play(sound: Sound, o?: SoundOptions): void;
}

/** Silent until the first tap, because browsers only allow sound after one. */
export function createPlayer(on: () => boolean): Player {
  let ctx: AudioContext | null = null;
  const ready = new Map<string, AudioBuffer>();
  const load = (to: AudioContext) => {
    for (const [name, url] of Object.entries(urls))
      // A recording that cannot be had is simply not used.
      void bytesOf(url).then((b) => to.decodeAudioData(b)).then((buffer) => ready.set(name, buffer), () => {});
  };
  return {
    play(sound, o) {
      if (!on()) return;
      try {
        if (!ctx) load((ctx = new AudioContext()));
        if (ctx.state === "suspended") void ctx.resume();
        const now = ctx.currentTime + 0.01;
        const recorded = takes(sound, o);
        if (recorded.every((t) => ready.has(t.file))) for (const t of recorded) playTake(ctx, ready.get(t.file)!, t, now);
        else schedule(ctx, recipe(sound, o), now);
      } catch {
        // No audio on this device: the game plays on in silence.
      }
    },
  };
}
