import data from "./data/practice.json";
import type { City, Puzzle } from "./rules/types.ts";

/** A real measurement from 29 December 2026, played with hints. */
export const practiceCities: City[] = data.cities;

export const practicePuzzle: Puzzle = {
  v: 1,
  answer: data.answer,
  pings: data.pings,
  server: { ...data.server, city: "Santiago", company: "a public test host" },
  successRate: 1,
  difficulty: 1,
  measuredAt: "2026-12-29",
};

/** The city to ping next, and what to say before it. */
export const practiceSteps = [
  {
    city: "fortaleza-br",
    title: "Find the hidden server",
    text: "It is somewhere on this map. Ping it from Fortaleza and see how long the reply takes.",
  },
  {
    city: "sao-paulo-br",
    title: "The reply took 89 ms",
    text: "Light in a cable gets no further than 9,000 km and back in that time, so the server is inside the solid ring. The grey part of the map is ruled out. The dashed ring marks where it probably is.",
  },
  {
    city: "santiago-cl",
    title: "Faster, so you are closer",
    text: "The server has to be inside both solid rings. Real cables take detours, so trust the dashed ring as a hint, not as proof. One more, from Santiago.",
  },
] as const;

export const practiceDone = {
  title: "2 ms. That is the one",
  text: "Each day has a new server, six pings and no hints. Win by pinging the city closest to it.",
};
