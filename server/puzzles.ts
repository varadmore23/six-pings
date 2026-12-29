import type { City, DailyPuzzle } from "../src/rules/types.ts";
import { createDaily } from "./daily.ts";
import { createGenerator, type Measured } from "./generate.ts";
import type { Store } from "./store.ts";

/** One finished measurement, fair or not. */
export interface Raw {
  anchor: Measured["at"];
  pings: Measured["pings"];
}

/** Everything the game plays: a puzzle for each day, and unlimited ones. Both without end. */
export function source(store: Store, published: DailyPuzzle[], cities: City[], raw: Raw[]) {
  const make = createGenerator(cities, raw.map((r) => ({ at: r.anchor, pings: r.pings })));
  return { store, make, daily: createDaily({ store, published, make }), cities: cities.map((c) => c.id) };
}
