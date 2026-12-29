import { geoContains } from "d3-geo";
import { describe, expect, test } from "vitest";
import { isRuledOut } from "../src/rules/geo.ts";
import { nearestCity, ringShape } from "../src/map/rings.ts";
import cities from "../src/data/cities.json" with { type: "json" };

const place = (name: string, lat: number, lon: number) => ({ id: name, name, country: "", lat, lon });
const suva = place("Suva", -18.1, 178.4);
const inside = (city: typeof suva, km: number, lat: number, lon: number) => geoContains(ringShape(city, km)!, [lon, lat]);

describe("rings", () => {
  test("continue across the date line", () => {
    expect(inside(suva, 1000, -18.1, -176)).toBe(true);
    expect(inside(suva, 1000, -18.1, 160)).toBe(false);
  });
  test("cover the pole when they reach it", () => {
    expect(inside(place("Reykjavik", 64.1, -21.9), 3000, 90, 0)).toBe(true);
    expect(inside(place("Reykjavik", 64.1, -21.9), 2500, 90, 0)).toBe(false);
  });
  test("larger than half the globe still leave out the far side", () => {
    expect(inside(suva, 15000, 0, 0)).toBe(false);
    expect(inside(suva, 15000, 35, 139)).toBe(true);
  });
  test("covering the whole globe are not drawn", () => {
    expect(ringShape(suva, 20100)).toBeNull();
    expect(ringShape(suva, 19000)).not.toBeNull();
  });
  test("agree with the rule that dims city dots", () => {
    for (const from of cities.slice(0, 30)) {
      const ring = ringShape(from, 4000)!;
      for (const c of cities) expect(geoContains(ring, [c.lon, c.lat])).toBe(!isRuledOut(c, [{ city: from, ms: 40 }]));
    }
  });
});

describe("a tap", () => {
  const dots = [{ id: "a", x: 13, y: 10 }, { id: "b", x: 16, y: 10 }];
  test("chooses the nearest dot", () => {
    expect(nearestCity([10, 10], dots, 24)).toBe("a");
    expect(nearestCity([15, 10], dots, 24)).toBe("b");
  });
  test("far from every dot chooses nothing", () => expect(nearestCity([90, 90], dots, 24)).toBeNull());
});
