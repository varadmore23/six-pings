import type { Heat } from "./rules/warmth.ts";

// Every sound is made on the spot from a few notes, so there are no audio files to download.

export type Sound = Exclude<Heat, "found"> | "win" | "lose" | "launch" | "select" | "tap" | "start";

export interface Note {
  /** Seconds after the sound starts. */
  at: number;
  dur: number;
  freq: number;
  /** Slides to this pitch. */
  to?: number;
  type: OscillatorType;
  gain: number;
}

const run = (freqs: number[], step: number, dur: number, type: OscillatorType, gain: number): Note[] =>
  freqs.map((freq, i) => ({ at: i * step, dur, freq, type, gain }));

export interface SoundOptions {
  /** For "win": how many pings it took. */
  pings?: number;
  /** For "launch": seconds until the reply lands. */
  seconds?: number;
}

export function recipe(sound: Sound, o: SoundOptions = {}): Note[] {
  switch (sound) {
    case "tap":
      return [{ at: 0, dur: 0.05, freq: 330, to: 220, type: "triangle", gain: 0.25 }];
    case "select":
      return run([660, 990], 0.05, 0.08, "triangle", 0.25);
    case "start":
      return run([392, 523, 659], 0.09, 0.2, "triangle", 0.3);
    case "launch": {
      const seconds = o.seconds ?? 1;
      const ticks = Array.from({ length: Math.floor(seconds / 0.075) }, (_, i): Note => ({
        at: 0.12 + i * 0.075, dur: 0.03, freq: 420 + i * 45, type: "square", gain: 0.05,
      }));
      return [
        { at: 0, dur: 0.9, freq: 1175, to: 1150, type: "sine", gain: 0.45 },
        { at: 0.22, dur: 0.7, freq: 1175, to: 1150, type: "sine", gain: 0.16 },
        { at: 0.44, dur: 0.5, freq: 1175, to: 1150, type: "sine", gain: 0.06 },
        ...ticks.filter((t) => t.at < seconds - 0.05),
      ];
    }
    case "freezing":
      return [
        { at: 0, dur: 0.22, freq: 220, to: 175, type: "triangle", gain: 0.45 },
        { at: 0.16, dur: 0.45, freq: 165, to: 110, type: "triangle", gain: 0.45 },
      ];
    case "lukewarm":
      return run([294, 330], 0.12, 0.28, "triangle", 0.4);
    case "hot":
      return run([392, 494, 587], 0.09, 0.28, "triangle", 0.4);
    case "burning":
      return [...run([587, 740, 880, 1175], 0.07, 0.26, "triangle", 0.4), ...run([587, 740, 880, 1175], 0.07, 0.12, "square", 0.05)];
    case "win": {
      const extra = 6 - (o.pings ?? 6);
      const tune = run([523, 659, 784, 1047], 0.11, 0.3, "triangle", 0.4);
      const chord = [523, 659, 784, 1047].map((freq): Note => ({ at: 0.5, dur: 1.3, freq, type: "triangle", gain: 0.2 }));
      const sparkle = Array.from({ length: extra * 2 }, (_, i): Note => ({
        at: 0.62 + i * 0.08, dur: 0.16, freq: [1319, 1568, 2093, 1568][i % 4]! * (i > 5 ? 1.5 : 1), type: "sine", gain: 0.14,
      }));
      return [...tune, ...chord, ...sparkle];
    }
    case "lose":
      return [
        { at: 0, dur: 0.28, freq: 392, type: "triangle", gain: 0.4 },
        { at: 0.24, dur: 0.28, freq: 349, type: "triangle", gain: 0.4 },
        { at: 0.48, dur: 0.9, freq: 294, to: 185, type: "triangle", gain: 0.45 },
      ];
  }
}

export function schedule(ctx: BaseAudioContext, notes: Note[], start: number): void {
  const out = ctx.createDynamicsCompressor();
  out.connect(ctx.destination);
  for (const n of notes) {
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    const from = start + n.at;
    osc.type = n.type;
    osc.frequency.setValueAtTime(n.freq, from);
    if (n.to) osc.frequency.exponentialRampToValueAtTime(n.to, from + n.dur);
    amp.gain.setValueAtTime(0.0001, from);
    amp.gain.exponentialRampToValueAtTime(n.gain, from + 0.008);
    amp.gain.exponentialRampToValueAtTime(0.0001, from + n.dur);
    osc.connect(amp).connect(out);
    osc.start(from);
    osc.stop(from + n.dur + 0.02);
  }
}

export interface Player {
  play(sound: Sound, o?: SoundOptions): void;
}

/** Silent until the first tap, because browsers only allow sound after one. */
export function createPlayer(on: () => boolean): Player {
  let ctx: AudioContext | null = null;
  return {
    play(sound, o) {
      if (!on()) return;
      try {
        ctx ??= new AudioContext();
        if (ctx.state === "suspended") void ctx.resume();
        schedule(ctx, recipe(sound, o), ctx.currentTime + 0.01);
      } catch {
        // No audio on this device: the game plays on in silence.
      }
    },
  };
}
