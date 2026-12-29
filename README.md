# Six Pings

A server is hidden somewhere on Earth. Find it with six real pings and the speed of light.

Pick a city and see how long a ping from there took. Light in a cable covers about 100 km and back per millisecond, so
the server must be inside the solid ring. The dashed ring marks where it probably is. Ping the city closest to the
server to win. Everyone gets the same puzzle each day.

## Run it

```bash
npm install
npm run dev
```

There is no server, account or key. If today has no puzzle file, the page offers the practice game.

## Make puzzles

Each puzzle is a real measurement: one RIPE Atlas anchor pinged from 108 cities through Globalping.

| Command | What it does |
|---|---|
| `npm run bake -- --count 20` | Measures 20 more cities into `pool/`, dropping unfair puzzles |
| `npm run bake -- --ready 7` | Measures until the next unpublished week can be filled |
| `npm run publish-puzzles` | Turns pool puzzles into dated files until 30 days are ready |
| `npm run validate` | Checks every published puzzle against every rule |

Measuring is limited to 250 tests an hour, about two puzzles. With a free Globalping token in `GLOBALPING_TOKEN` it is
500. The commands wait for the limit by themselves, and a stopped run carries on where it left off. Every attempt and its
result is listed in `pool/report.csv`.

The weekly job in `.github/workflows/puzzles.yml` runs the last three commands. It needs the token as a repository secret
named `GLOBALPING_TOKEN`.

`FIRST_DAY` in `src/rules/day.ts` is the date of puzzle number 1. Set it to a Monday before launch, not after.

## Test

```bash
npm test
npm run test:browser
```

## Credits

Measurements by [Globalping](https://globalping.io) against [RIPE Atlas](https://atlas.ripe.net) anchors. Map from
[Natural Earth](https://www.naturalearthdata.com). Set in Alegreya Sans.
