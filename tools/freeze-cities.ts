// Grows the map: keeps every city it has and adds the busiest new ones.
// Once the game is public, cities are never moved or removed, because published puzzles depend on them.
import { writeFileSync } from "node:fs";
import old from "../src/data/cities.json" with { type: "json" };
import { anchorsFor, fetchAnchors } from "./anchors.ts";
import { pickCities } from "./cities.ts";
import { createGlobalping } from "./globalping.ts";

const GAP_KM = 300;
/** Their measuring points are somewhere else, or never reply. Found by comparing 14 full measurements. */
const UNFIT = new Set(["Spokane", "Sheridan", "Guilin"]);

const cities = pickCities((await createGlobalping().probes()).filter((p) => !UNFIT.has(p.city)), Infinity, GAP_KM, old);
writeFileSync(new URL("../src/data/cities.json", import.meta.url), JSON.stringify(cities, null, 1) + "\n");
const count = (list: typeof cities) => `${list.length} cities in ${new Set(list.map((c) => c.country)).size} countries`;
console.log(`${count(old)} before, ${count(cities)} now`);
console.log(`${anchorsFor(cities, await fetchAnchors()).size} of them can hide a server`);
