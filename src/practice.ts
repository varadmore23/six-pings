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
    text: "It is somewhere on this globe. Send a ping from Fortaleza and time the reply.",
  },
  {
    city: "sao-paulo-br",
    title: "89 ms is lukewarm",
    text: "Not even light could get further than 9,000 km and back in that time, so the dark part is ruled out. Pink is probably about here.",
  },
  {
    city: "santiago-cl",
    title: "Faster means hotter",
    text: "Go where the pinks overlap. Cables take detours, so pink is a hint and only the dark is certain.",
  },
] as const;

export const practiceDone = {
  title: "You found it",
  text: "Each day hides a new server. You get six pings and no hints. Ping the city closest to it to win.",
};
