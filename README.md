# Six Pings

Play it at [six-pings.vercel.app](https://six-pings.vercel.app).

A server is hidden somewhere on Earth. Find it with six real pings and the speed of light.

You work an old telephone exchange. Pull up a cord, plug it into a city and see how long a ping from there took. Light
in a cable covers about 100 km and back per millisecond, so land further away goes dark on the globe. The brightest
land is where the server probably is. Plug into the city closest to it to win.

Everyone gets the same puzzle each day. Players can put a name on the leaderboard, which ranks today, this week and the
longest run of unlimited puzzles.

## Run it

```bash
npm install
npm run dev
```

This runs the game server beside the page and keeps scores in memory until you stop it. No key is needed.

`npm run test-page -- page.html` builds the whole game into one file that needs no server. Its scores stay in the browser.

## Sounds

Recordings live in `src/sounds`, made with [ElevenLabs](https://elevenlabs.io). `sh tools/add-sound.sh plug new.mp3` trims a
new one and puts it in place (it needs ffmpeg). A sound with no recording yet is made in the browser instead. The names are
`key`, `flip`, `lift`, `drop`, `plug`, `line`, `relays`, `bell`, `win` and `lose`.

## How the server works

`server/api.ts` holds the answers. The page sends one city at a time and gets one time back, so the answer reaches the
browser only with the last ping. A player is a random key made on their device; the server stores only its hash, a name
if they chose one, and their games. There is no password or email, so clearing the browser loses the account, and a
person can start again as somebody new. Someone set on cheating can use that to learn the answer first.

One connection gets 1,500 changes and 20 name changes an hour (`server/limits.ts`). These are counted in the database under a
hash of the address, which is cleared when the hour is over. Each copy of the server also refuses more than 200 requests a
minute, but a busy host starts many copies, so that alone does not stop a flood. Add a
rate limit in the Vercel project's firewall as well (paths starting with `/api/`, 300 requests a minute for each IP
address), so that a flood is stopped before the server has to wake up.

| Command | What it does |
|---|---|
| `npm run database` | Makes the Postgres tables. Needs `DATABASE_URL` |
| `npm run build:vercel` | Builds the page and its one function for Vercel |

To host it on Vercel: connect the repository and add a Neon Postgres database, which sets `DATABASE_URL`. The next
deployment makes the tables by itself. The puzzles are built into the function, so newly measured ones need a new
deployment. Check that the weekly job's push starts one.

Spoilers: `puzzles/`, `pool/` and `raw/` hold the answers of measured puzzles. Invented ones cannot be worked out from this
repository, because they also depend on a secret of the host (`server/seeds.ts`).

## Where puzzles come from

There is always a next puzzle. `server/generate.ts` learns from every full measurement in `raw/` how much slower or faster
each pair of places is than their distance suggests. It then places an invented server near a random city, predicts its
ping times, adds the quirks of one random real server, and keeps the puzzle only if it passes the same checks as a real
one. On hidden real servers its typical error was about 10%, against 20% for distance alone.

- **Unlimited** puzzles are always invented. The same round id gives the same puzzle.
- **Daily** puzzles use a measured one where `puzzles/` has it. Otherwise the server invents one on the first visit of the
  day, easier on Monday and harder towards Sunday, with no answer from the 60 days around it. It is kept in the database,
  so everybody gets the same one.

The game marks every invented puzzle as simulated.

## Measure real puzzles

Optional. The game runs without this, but each measurement gives a real daily puzzle and improves the invented ones.

Each puzzle is a real measurement: one RIPE Atlas anchor pinged from 167 cities through Globalping.

| Command | What it does |
|---|---|
| `npm run bake -- --count 20` | Measures 20 more cities into `pool/`, dropping unfair puzzles |
| `npm run bake -- --ready` | Measures until the next 30 days can be filled |
| `npm run judge` | Makes the pool again from everything measured, after a rule changes |
| `npm run publish-puzzles` | Turns pool puzzles into dated files for the next 30 days, as far as they go |
| `npm run validate` | Checks every published puzzle against every rule |

Measuring is limited to 250 tests an hour, a little over one puzzle. With a free Globalping token in `GLOBALPING_TOKEN` it
is 500. The commands wait for the limit by themselves, and a stopped run carries on where it left off. Every attempt and its
result is listed in `pool/report.csv`, and every full measurement is kept in `raw/`.

If a weekly run is missed, the next one catches up.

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
[Natural Earth](https://www.naturalearthdata.com). Set in National Park.
The bell and plug sounds were made with [ElevenLabs](https://elevenlabs.io); the others are made in the browser.
