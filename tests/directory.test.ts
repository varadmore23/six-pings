import { describe, expect, test } from "vitest";
import { find, type Entry } from "../src/directory.ts";

const entry = (id: string, name: string, country: string, kind: Entry["kind"] = "open"): Entry => ({ id, name, country, kind });
const all = [
  entry("gva", "Geneva", "Switzerland"), entry("ist", "Istanbul", "Türkiye"), entry("lim", "Lima", "Peru", "out"),
  entry("lon", "London", "United Kingdom"), entry("sao", "São Paulo", "Brazil"), entry("tyo", "Tokyo", "Japan", "used"),
  entry("zag", "Zagreb", "Croatia", "silent"), entry("abj", "Abidjan", "Côte d’Ivoire"),
];
const ids = (q: string) => find(all, q).flatMap((g) => g.entries.map((e) => e.id));

describe("the city directory", () => {
  test("groups cities by what can still be done with them, each in order of name", () => {
    expect(find(all, "").map((g) => [g.kind, g.entries.map((e) => e.id)])).toEqual([
      ["open", ["abj", "gva", "ist", "lon", "sao"]], ["out", ["lim"]], ["used", ["tyo"]], ["silent", ["zag"]],
    ]);
  });
  test("finds by city or country, without regard to capitals and accents", () => {
    expect(ids("sao p")).toEqual(["sao"]);
    expect(ids("TURK")).toEqual(["ist"]);
    expect(ids("cote")).toEqual(["abj"]);
    expect(ids("kingdom")).toEqual(["lon"]);
  });
  test("puts names that begin with the letters typed before other matches", () => {
    expect(ids("l")[0]).toBe("lon");
    expect(ids("an")).toEqual(["abj", "ist"]);
  });
  test("says nothing when nothing fits", () => expect(find(all, "xyz")).toEqual([]));
});
