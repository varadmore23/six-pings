# Six Pings: design

29 December 2026. Status: approved by the user on 29 December 2026.
Four corrections made while planning are marked **[corrected]**.

## What it is and why

A daily browser puzzle. A server is hidden somewhere on Earth. Tap a city and see how long a real ping from there took.
Nothing travels faster than light in fibre, so each time draws a circle the server must be inside. Find the city next to
it within six pings. Everyone gets the same puzzle each day.

Assumed purpose (mine, not confirmed): something people play daily and share, and that shows off its builder.

**Success:** a stranger finishes a first game without help, understands why the circles work, and wants tomorrow's puzzle.

**Goals:** one kind of tap; real measurements; the same puzzle for everyone; a result worth sharing; almost no upkeep.

**Not in version 1:** live pings while playing, typing in your own address, accounts, leaderboards, a pin-drop mode,
government-website puzzles.

**It has failed if:** winning feels like luck, the game states something physically false, or it burdens the volunteers
who run the servers.

## Approaches considered

| | Trade-off | Decision |
|---|---|---|
| **Hit the city** | One tap, shares like Wordle. A hard day can end in a miss | **Chosen by the user** |
| Drop a pin after six pings | Fairer where cities are close together. Extra step, untested | Rejected |
| Live pings while playing | Feels alive. Scores not comparable, answer visible in the browser, hourly limits | Ruled out earlier |

## How a game goes

```
+----------------------------------------------------------+
|  SIX PINGS   #12   Tuesday   difficulty 2/5        ?  =  |
|                                                          |
|      [ world map: 109 city dots, land not yet ruled      |
|        out stays bright, everything else dims ]          |
|                                                          |
|  1  Fortaleza      89 ms   within 9,000 km               |
|  2  São Paulo      49 ms   within 4,900 km               |
|  3  Buenos Aires   20 ms   within 2,100 km               |
|  _  tap a city, or search [__________]                   |
+----------------------------------------------------------+
```

1. Tap a dot, or find it by search. A second tap on "Ping from here" confirms, so nobody wastes a ping by accident.
2. The ping appears with two rings:
   - **Solid, the hard limit:** milliseconds x 100 km. The server cannot be outside it. Land outside any one solid ring dims.
     **[corrected]** Distances shown are rounded up to the next 100 km, so the limit is never understated.
   - **Dashed, the likely distance:** milliseconds x 48 km, never under 300 km. Labelled "probably about here", never as proof.
3. Pinging the answer city wins. After six misses the answer is shown.
4. The end screen shows the city, all rings, and one plain explanation, for example how much further than a straight
   line the slowest ping probably travelled.
5. Share text has no spoilers. Colours show how fast each ping was:

```
Six Pings #12  4/6
🟨🟧🟧🟩
```

Bands: 🟦 120 ms or more, 🟨 50-119, 🟧 15-49, 🟥 under 15, 🟩 found.

- **First visit:** a guided three-ping practice game using the Santiago data. It teaches both rings, then opens today's puzzle.
- **Kept on the device only:** today's progress, streak, spread of results. No accounts and no tracking.
- **New puzzle:** at midnight in the player's own time zone.
- **Phones: [corrected]** on a phone, cities 500 km apart are about 5 pixels apart, so the map must zoom and pan.
- **Accessible:** fully playable by keyboard and search; every ping is also written as text; colour is never the only signal.

## Where puzzles come from

A scheduled job runs weekly and keeps 30 days of puzzles ready. If it breaks, there is a month to notice.

1. **Map cities:** 109 cities at least 500 km apart, each with two or more Globalping measuring points. The list is frozen
   for launch, so the map does not shift from day to day.
2. **Hidden server:** a RIPE Atlas anchor (a public server that exists to be measured) within 150 km of a map city. That
   city is the answer. No answer repeats within 60 days.
   **[corrected]** If fewer than 67 answers survive the rules, that window shrinks to the number of answers minus 14.
3. **Measure:** ping it once from every map city, three packets each, keeping the fastest. Retry the missing ones once.
4. **Reject the puzzle if any of these is true:**
   - any time is faster than light allows, with 100 km of slack (a location is wrong);
   - the answer city's ping is 10 ms or more, or is not the fastest on the map;
   - **[corrected]** any solid ring would dim the answer city itself (the server can be 150 km away from it);
   - more than 10 cities gave no answer, or any city within 1,500 km of the answer gave none;
   - the simulated careful player solves it in six less than 40% of the time.
5. **Rate difficulty** by that player's success rate, and run the week from easy on Monday to hard on Sunday.
6. **Publish** one small file per day. A city with no answer that day is greyed out and cannot be tapped.

## What was measured on 29 December 2026

- Globalping: 5,738 measuring points in 1,136 cities.
- 48 cities pinged servers in Santiago, Johannesburg and Falkenstein: 143 of 144 answered, none beat light speed.
- A careful simulated player solved them in six 100%, 89% and 24% of the time; random play managed 10%. Falkenstein would
  be rejected by the rule above.
- Real distance per millisecond: median 48 km, middle half 37-56 km (140 pings). This sets the dashed ring.
- Ordinary cloud test servers gave only 31 different answers. RIPE Atlas has 1,130 active anchors in 117 countries, near 84 of
  the 109 cities. In a sample of 40, 35 answered and 32 were under 10 ms.

**Not yet known:** how hard the 109-city map is (the trial used 48), and how many of the 84 survive every rule.

## How it is built (my calls)

- **Website:** TypeScript and Vite, no framework. d3-geo draws the map, because circles on a globe must be bent
  correctly on a flat map. Land shapes from Natural Earth (public domain).
- **Hosting:** static, on Vercel or GitHub Pages. No server and no database.
- **Puzzle job:** a GitHub Actions schedule. It uses a free Globalping account token, kept as a repository secret,
  because shared build machines may use up the 250-an-hour anonymous limit. Players never need a key.
- **Parts:** (1) puzzle maker, (2) game rules with no screen code, (3) map and rings, (4) page, storage and sharing. The
  simulated player uses the same rules code as the game.
- **Cheating:** the answer is lightly scrambled in the file, but can be dug out. Accepted; preventing it needs a server.

## When things go wrong

- Today's file is missing: offer the practice game and say today's puzzle is late.
- The device blocks storage: the game still works, without a streak.
- The weekly job makes too few puzzles: it fails loudly by email and never publishes a rejected one.

## Tests

- Rules: ring sizes, win and loss, share text, day change, no double pings.
- Puzzle maker: runs on recorded data; every rejection rule has a case that triggers it.
- Every published file is checked against all rules before release.
- A browser test plays one full win and one full loss, on phone and desktop sizes.
- Five people who have not seen it play a first game while someone watches silently.

## Order of work and gates

1. **Puzzle maker first.** Make 20 real puzzles on the 109-city map. **Gate:** at least 12 pass and they span easy to hard. If
   not, adjust the map before building any screens.
2. Rules, map and rings, playable with one puzzle.
3. Practice game, sharing, streaks, accessibility.
4. Scheduled job and hosting.
5. **Gate before launch:** ask Globalping and RIPE NCC whether publishing these results in a game is acceptable. I found no rule
   either way. The game credits both.

## Left to the builder

Visual style, wording, animation, exact file format, and the simulated player's method, as long as it uses only what a
real player can see.

## Changed after the first playable versions (29 December 2026)

Two looks were rejected: a chart that felt dull, and a cartoon globe that looked like any other game. These replace the matching parts above.

- The player is the operator of an old telephone exchange. Six pings are six cords on a shelf. Pulling a plug to a city's socket and letting go sends the ping. Letting go anywhere else spends nothing. Tapping a socket or using the city directory, then pressing Ping, still works.
- The map is a flat board of lamps set into black land. A lamp goes dead when the server cannot be there. The others burn brighter the better they fit every ping so far: 48 km per millisecond is typical, and the middle half of 140 real pings fell between 37 and 56. This replaces the rings. The words "probably about here" stay, beside the board and in every ping's text.
- A gauge needle starts at hot and falls while the reply is on its way. Cords and labels then take the colour of the heat, the same colours as the share squares. Colour never means anything else.
- A ping is saved when it is sent, so a reload cannot win it back.
- Sounds are an exchange: plugs, relays, a bell that rings higher when hotter, a ringing telephone for a win and the busy tone for a loss. They are made in the browser, with no audio files. One key switches them off for good.
- The result is a paper ticket with a stamped rank, streaks and a countdown.
- With reduced motion set, everything lands at once and nothing moves.

## Names, leaderboards and unlimited play (29 December 2026)

These replace "no accounts" and "progress on this device" above.

- **Map.** 167 cities at least 300 km apart. Of these, about 120 can hide a server. Cities whose measuring points are not where they claim to be are left out, and up to three such replies in one measurement count as silent.
- **Likely distance.** Fitted to 1,164 real pings: about 57 km per millisecond at 50 ms, less for very quick and very slow ones. The fairness check now plays by the same lamps the player sees. A puzzle is fair when that player wins at least 40% of games.
- **Server.** The answer stays on the server until the game ends. Each ping is one request, and sending it twice costs nothing, so a dropped connection never loses a cord.
- **Daily.** A date can be opened while it is that date somewhere on Earth. A game begun in time can be finished later. Number 1 was Monday 28 December 2026.
- **Players.** A random key on the device is the account. A name is optional, 2 to 16 characters, unique without regard to capitals, accents or spaces, and checked for slurs. A player can delete everything.
- **Leaderboards.** Named players only. Today: fewest pings, then least total time. This week: 6 points for a win in one ping down to 1 for six, from Monday. Unlimited: longest run of wins. Everyone sees the top 50 and their own place.
- **Unlimited.** Always invented, so it never runs out, and an answer stays away for 30 puzzles where possible. An unfinished one has to be finished before the next, so a hard one cannot be skipped to save a run. It never touches the daily record.

## A puzzle generator (29 December 2026)

Measuring makes a little over one puzzle an hour, so a generator now makes the rest.

- It learns the detours between places from real measurements: 14 servers and 2,273 pings so far. New measurements improve it by themselves.
- An invented puzzle has to pass the same fairness checks as a real one. In 600 of them the speeds matched the real ones closely, 131 cities were an answer, and every difficulty came up.
- Daily puzzles use a measured one when there is one, and otherwise an invented one, made on the first visit and kept for everybody. Weeks run from easy to hard. No job has to run for the game to go on.
- Invented puzzles are marked as simulated in the header and on the ticket. The game never calls them real.

## A globe, a card index and recorded sounds (30 December 2026)

These replace the flat board of lamps, the system list of cities and "with no audio files" above.

- **Globe.** A solid enamel globe in a brass ring, turned by dragging, a flick, the wheel or a pinch. There are no lamps and nothing on it moves by itself. The land carries the hint: bright where the server probably is, dark where it cannot be. A single line spreads from the city while a ping is under way, and the dark begins where it stops.
- **Cities.** Small brass studs. Cities that are ruled out leave the globe but can still be chosen in the directory. A plug held at the edge of the globe turns it, so every city can be reached in one pull. A cord to a city on the far side goes over the rim.
- **Without a graphics chip** the same facts are drawn in flat colours.
- **City directory.** A drawer of cards that rises over the shelf, grouped into still possible, ruled out, pinged and no reply, with a line to search by city or country. It works by touch, mouse and keyboard.
- **Sounds** are ElevenLabs recordings where there is one, and made in the browser otherwise. One bell recording is played higher the hotter the ping.

## A landing page (30 December 2026)

This replaces "a first visit starts with practice".

- A first visit opens a landing page. Beside the text hangs the same globe, and scrolling plays the practice round on it: Fortaleza, Sao Paulo, Santiago, with the times that were really measured. The last part shows today's best five players.
- Its main button opens today's puzzle at once. Practice is one press away.
- Returning players go straight to the game. The title in the game leads back to the landing page, and an unfinished game waits.
