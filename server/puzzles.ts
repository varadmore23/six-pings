import type { City, DailyPuzzle } from "../src/rules/types.ts";
import { createDaily } from "./daily.ts";
import { createGenerator, type Measured } from "./generate.ts";
import type { Store } from "./store.ts";

/** One finished measurement, fair or not. */
export interface Raw {
  anchor: Measured["at"];
  pings: Measured["pings"];
}

/**
 * Everything the game plays: a puzzle for each day, and unlimited ones. Both without end. `seedOf` keeps the answers from
 * anyone who has the code: see seeds.ts. Local play can do without.
 */
export function source(store: Store, published: DailyPuzzle[], cities: City[], raw: Raw[], seedOf = (id: string): string => id) {
  const generate = createGenerator(cities, raw.map((r) => ({ at: r.anchor, pings: r.pings })));
  const make = (id: string) => generate(seedOf(id));
  return { store, make, daily: createDaily({ store, published, make }), cities: cities.map((c) => c.id) };
}
