// Chooses the map's cities once. Run again only to redraw the map on purpose: published puzzles depend on it.
import { writeFileSync } from "node:fs";
import { anchorsFor, fetchAnchors } from "./anchors.ts";
import { pickCities } from "./cities.ts";
import { createGlobalping } from "./globalping.ts";

const MAX = 109;
/** Measuring points come and go, so a few cities fewer is normal. Far fewer means something is wrong. */
const MIN = 100;
const GAP_KM = 500;

const cities = pickCities(await createGlobalping().probes(), MAX, GAP_KM);
if (cities.length < MIN) {
  console.error(`Only ${cities.length} suitable cities online, need ${MIN}. Nothing written.`);
  process.exit(1);
}
writeFileSync(new URL("../src/data/cities.json", import.meta.url), JSON.stringify(cities, null, 1) + "\n");
const withAnchor = anchorsFor(cities, await fetchAnchors());
console.log(`${cities.length} cities written, ${withAnchor.size} have an anchor within 150 km`);
