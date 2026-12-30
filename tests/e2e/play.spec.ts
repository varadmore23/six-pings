import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import cities from "../../src/data/cities.json" with { type: "json" };
import { place } from "../../src/map/sphere.ts";
import { createApi } from "../../server/api.ts";
import { memoryStore } from "../../server/memory.ts";
import type { Puzzle } from "../../src/rules/types.ts";

const santiago = JSON.parse(readFileSync(new URL("../fixtures/daily-santiago.json", import.meta.url), "utf8")) as Puzzle;
const MISSES = ["Fortaleza", "Sao Paulo", "Buenos Aires", "Lima", "La Paz", "Cordoba"];

/** The real game server, with its own memory and clock, answering the page's requests. */
async function serve(page: Page, o: { missing?: boolean; time?: string } = {}) {
  const clock = { now: new Date(o.time ?? "2027-01-04T10:00:00+13:00") };
  const state = { offline: false, busy: false, slow: null as Promise<void> | null };
  const api = createApi({
    store: memoryStore(),
    daily: (date) => (o.missing ? null : { ...santiago, date, number: date === "2027-01-04" ? 1 : 2 }),
    make: () => ({ ...santiago, simulated: true }),
    cities: cities.map((c) => c.id),
    now: () => clock.now,
  });
  const ask = (method: string, path: string, key: string, body?: unknown) =>
    api(new Request(`http://x.test/api/${path}`, { method, headers: { authorization: `Bearer ${key.padEnd(20, "x")}` }, body: body ? JSON.stringify(body) : undefined }));
  await page.route("**/api/**", async (r) => {
    await state.slow;
    if (state.offline) return r.abort();
    if (state.busy) return r.fulfill({ status: 429, contentType: "application/json", body: '{"error":"too-fast"}' });
    const req = r.request();
    const res = await api(new Request(req.url(), { method: req.method(), headers: await req.allHeaders(), body: req.postData() ?? undefined }));
    await r.fulfill({ status: res.status, contentType: "application/json", body: await res.text() });
  });
  /** Another player, who wins today after `misses` wrong cities. */
  const rival = async (name: string, misses: number) => {
    await ask("PUT", "me", name, { name });
    for (const city of [...["lima-pe", "la-paz-bo", "tokyo-jp"].slice(0, misses), "santiago-cl"]) await ask("POST", "rounds/2027-01-04/pings", name, { city });
  };
  return { clock, state, rival };
}

async function open(page: Page, o: { intro?: boolean; missing?: boolean; time?: string } = {}) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.clock.install({ time: new Date(o.time ?? "2027-01-04T10:00:00+13:00") });
  const server = await serve(page, o);
  if (!o.intro) await page.addInitScript(() => localStorage.setItem("six-pings:intro", "true"));
  await page.goto("/");
  return { errors, ...server };
}
const picker = (page: Page) => page.getByRole("button", { name: /^Choose a city/ });
const directory = (page: Page) => page.getByRole("dialog", { name: "City directory" });
const card = (page: Page, city: string) => directory(page).getByRole("option", { name: new RegExp(`^${city},`) });
async function choose(page: Page, city: string) {
  await picker(page).click();
  await card(page, city).click();
  await expect(directory(page)).toBeHidden();
}
const pingButton = (page: Page) => page.getByRole("button", { name: /^Ping from/ });
const rows = (page: Page) => page.getByRole("list", { name: "Your pings" }).getByRole("listitem").filter({ hasText: " ms" });
async function ping(page: Page, city: string) {
  await choose(page, city);
  await pingButton(page).click();
}
const board = (page: Page) => page.locator("canvas.board");
/** How the globe is turned, and where it hangs. A slow machine may take a while to draw it for the first time. */
async function viewOf(page: Page) {
  await expect(board(page)).toHaveAttribute("data-view", /,/);
  return (await board(page).getAttribute("data-view"))!.split(",").map(Number) as [number, number, number, number, number];
}
/** Where a city's socket is on screen, worked out from the way the globe says it is turned. */
async function spot(page: Page, id: string) {
  // The globe is drawn a frame after the shelf below it has its final height.
  await expect(page.locator(".cords")).toBeVisible();
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  const [lat, lon, r, left, top] = await viewOf(page);
  const box = (await board(page).boundingBox())!;
  const [x, y, depth] = place(cities.find((c) => c.id === id)!, { lat, lon }, { x: left, y: top, r });
  return { x: box.x + x, y: box.y + y, depth };
}
/** Brightness from 0 to 255 on the globe, a little beside a point so that no socket is in the way. */
const light = (page: Page, p: { x: number; y: number }) =>
  board(page).evaluate((el, { x, y }) => {
    const c = el as HTMLCanvasElement;
    const b = c.getBoundingClientRect();
    const k = c.width / b.width;
    const [r, g, bl] = c.getContext("2d")!.getImageData((x - b.left) * k, (y - b.top) * k, 1, 1).data;
    return (r! + g! + bl!) / 3;
  }, p);
/** Pulls the first spare plug up to a point. A mouse holds it by the sleeve, 35 px below the tip. */
async function pull(page: Page, to: { x: number; y: number }) {
  const hole = (await page.locator(".spare .hole").first().boundingBox())!;
  await page.mouse.move(hole.x + hole.width / 2, hole.y + hole.height - 20);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y + 35, { steps: 6 });
}
async function copied(page: Page) {
  await page.evaluate(() => {
    Object.defineProperty(navigator, "share", { value: undefined, configurable: true });
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t: string) => { (window as any).copied = t; } }, configurable: true });
  });
  await page.getByRole("button", { name: "Share result" }).click();
  await expect(page.getByText("Copied")).toBeVisible();
  return page.evaluate(() => (window as any).copied as string);
}

test("a full win, with share text", async ({ page }) => {
  const { errors } = await open(page);
  await expect(page.getByText("No. 1")).toBeVisible();
  await expect(page.getByText("Monday")).toBeVisible();
  await expect(page.getByLabel("Difficulty 4 of 5")).toBeVisible();
  await ping(page, "Fortaleza");
  await expect(rows(page).first()).toContainText("102 ms");
  await expect(rows(page).first()).toContainText("within 10,200 km, probably about 5,900 km");
  await expect(page.getByText(/^Lukewarm\. .*cities out, \d+ left\./)).toBeVisible();
  for (const c of ["Sao Paulo", "Buenos Aires", "Santiago"]) await ping(page, c);
  await expect(page.getByRole("heading", { name: "Found it in 4" })).toBeVisible();
  await expect(page.getByText(/NIC Chile/)).toBeVisible();
  await expect(page.getByText(/may have travelled up to [\d.]+ times the straight-line distance/)).toBeVisible();
  expect(await copied(page)).toBe("Six Pings #1  4/6\n🟨🟨🟧🟩");
  expect(errors).toEqual([]);
});

test("a full loss shows the answer", async ({ page }) => {
  await open(page);
  for (const c of MISSES) await ping(page, c);
  await expect(page.getByRole("heading", { name: "It was Santiago" })).toBeVisible();
  await expect(pingButton(page)).toHaveCount(0);
  expect(await copied(page)).toBe("Six Pings #1  X/6\n🟨🟨🟧🟧🟨🟧");
});

test("can be won with the keyboard alone", async ({ page }) => {
  await open(page);
  await expect(picker(page)).toBeVisible();
  for (let i = 0; i < 12 && !(await picker(page).evaluate((e) => e === document.activeElement)); i++) await page.keyboard.press("Tab");
  await expect(picker(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.type("santi");
  await page.keyboard.press("Enter");
  await expect(pingButton(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Found it in 1" })).toBeFocused();
});

test("tapping a socket chooses a city and spends nothing until confirmed", async ({ page }) => {
  await open(page);
  const { x, y } = await spot(page, "fortaleza-br");
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 3, y + 2); // hands wobble
  await page.mouse.up();
  await expect(pingButton(page)).toHaveAccessibleName("Ping from Fortaleza");
  await expect(picker(page)).toContainText("Fortaleza");
  await expect(rows(page)).toHaveCount(0);
  await pingButton(page).click();
  await expect(rows(page)).toHaveCount(1);
});

test("ruled-out cities say so but stay choosable, used ones do not", async ({ page }) => {
  await open(page);
  await ping(page, "Buenos Aires");
  await expect(rows(page)).toHaveCount(1);
  await picker(page).click();
  const group = (name: string) => directory(page).getByRole("group", { name });
  await expect(group("Ruled out").getByRole("option", { name: /^(Tokyo|Lima),/ })).toHaveCount(2);
  await expect(group("Still possible").getByRole("option", { name: /^Santiago,/ })).toHaveCount(1);
  await expect(group("Pinged").getByRole("option")).toHaveText(/Buenos Aires.*\d+ ms/);
  await expect(card(page, "Buenos Aires")).toHaveAttribute("aria-disabled", "true");
  await card(page, "Buenos Aires").click({ force: true });
  await expect(directory(page)).toBeVisible();
  await card(page, "Tokyo").click();
  await expect(pingButton(page)).toHaveAccessibleName("Ping from Tokyo");
});

test("the directory can be searched, moved through with arrows and left without choosing", async ({ page }) => {
  await open(page);
  await picker(page).focus();
  await page.keyboard.press("ArrowDown");
  const search = directory(page).getByRole("combobox", { name: "Find a city or country" });
  await expect(search).toBeFocused();
  await page.keyboard.type("brazil");
  await expect(directory(page).getByRole("option", { selected: true })).toHaveText(/Brazil/);
  const first = await directory(page).getByRole("option", { selected: true }).textContent();
  await page.keyboard.press("ArrowDown");
  expect(await directory(page).getByRole("option", { selected: true }).textContent()).not.toBe(first);
  await search.fill("zzz");
  await expect(directory(page).getByText("No city or country begins that way")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(directory(page)).toBeHidden();
  await expect(picker(page)).toBeFocused();
  await picker(page).click();
  await page.locator(".about").click();
  await expect(directory(page)).toBeHidden();
  await expect(picker(page)).toHaveText("City directory");
});

test("the open directory fits on the screen", async ({ page }) => {
  await open(page);
  for (const size of [null, { width: 360, height: 640 }, { width: 844, height: 390 }]) {
    if (size) await page.setViewportSize(size);
    await picker(page).click();
    await expect(directory(page)).toBeInViewport({ ratio: 0.99 });
    expect((await directory(page).boundingBox())!.height).toBeGreaterThan(200);
    await page.keyboard.press("Escape");
    await expect(directory(page)).toBeHidden();
  }
});

test("a reload mid-game keeps the pings", async ({ page }) => {
  await open(page);
  await ping(page, "Fortaleza");
  await ping(page, "Lima");
  await page.reload();
  await expect(rows(page)).toHaveCount(2);
  await ping(page, "Santiago");
  await expect(page.getByRole("heading", { name: "Found it in 3" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Found it in 3" })).toBeVisible();
  await expect(page.getByText("1 played")).toBeVisible();
});

test("a missing puzzle says so and offers practice", async ({ page }) => {
  await open(page, { missing: true });
  await expect(page.getByRole("heading", { name: "Today's puzzle is late" })).toBeVisible();
  await expect(page.locator(".hole")).toHaveCount(0);
  await page.getByRole("button", { name: "Play the practice game" }).click();
  await expect(pingButton(page)).toHaveText("Ping from Fortaleza");
});

test("a game running past midnight keeps its number, then offers the new one", async ({ page }) => {
  const { clock } = await open(page, { time: "2027-01-04T23:59:00+13:00" });
  await ping(page, "Fortaleza");
  await expect(rows(page)).toHaveCount(1);
  clock.now = new Date("2027-01-05T00:04:00+13:00");
  await page.clock.fastForward("05:00");
  await expect(page.getByText("No. 1")).toBeVisible();
  await expect(page.getByRole("button", { name: "Play the new puzzle" })).toHaveCount(0);
  await ping(page, "Santiago");
  expect(await copied(page)).toContain("Six Pings #1 ");
  await page.getByRole("button", { name: "Play the new puzzle" }).click();
  await expect(page.getByText("No. 2")).toBeVisible();
  await expect(rows(page)).toHaveCount(0);
});

test("first visit teaches with three pings, then opens today's puzzle", async ({ page }) => {
  await open(page, { intro: true });
  await page.getByRole("button", { name: "Practice first" }).click();
  for (const [city, ms] of [["Fortaleza", "89 ms"], ["Sao Paulo", "49 ms"], ["Santiago", "2 ms"]] as const) {
    await expect(pingButton(page)).toHaveText(`Ping from ${city}`);
    await pingButton(page).click();
    await expect(rows(page).last()).toContainText(ms);
  }
  await page.getByRole("button", { name: "Play today's puzzle" }).click();
  await expect(page.getByText("No. 1")).toBeVisible();
  await expect(rows(page)).toHaveCount(0);
  await page.reload();
  await expect(page.getByText("No. 1")).toBeVisible();
});

test("the practice button is on screen at every step, and the puzzle opens at the top", async ({ page }) => {
  await open(page, { intro: true });
  await page.getByRole("button", { name: "Practice first" }).click();
  for (let i = 0; i < 3; i++) {
    await expect(pingButton(page)).toBeInViewport({ ratio: 1 });
    await pingButton(page).click();
  }
  await page.getByRole("button", { name: "Play today's puzzle" }).click();
  await expect(page.getByText("No. 1")).toBeInViewport({ ratio: 1 });
});

test("a ping too slow to rule anything out says so", async ({ page }) => {
  await open(page);
  await ping(page, "Tokyo");
  await expect(rows(page).first()).toContainText("could be anywhere");
});

test("practice can be skipped", async ({ page }) => {
  await open(page, { intro: true });
  await page.getByRole("button", { name: "Practice first" }).click();
  await page.getByRole("button", { name: "Skip practice" }).click();
  await expect(page.getByText("No. 1")).toBeVisible();
});

for (const [name, width, height] of [["a short phone", 360, 640], ["a phone on its side", 844, 390]] as const)
  test(`every control fits on ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    const button = page.locator("button.main");
    await expect(button).toBeInViewport({ ratio: 1 });
    await ping(page, "Tokyo");
    await expect(rows(page)).toHaveCount(1);
    await expect(button).toBeInViewport({ ratio: 1 });
    await expect(lever(page, "Unlimited")).toBeInViewport({ ratio: 1 });
  });

test("nothing spills sideways, and the result page ends with its last line", async ({ page }) => {
  await open(page);
  const spill = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  await ping(page, "Fortaleza");
  expect(await spill()).toBeLessThanOrEqual(0);
  for (const c of MISSES.slice(1)) await ping(page, c);
  await expect(page.getByRole("heading", { name: "It was Santiago" })).toBeInViewport({ ratio: 1 });
  expect(await spill()).toBeLessThanOrEqual(0);
  const below = await page.evaluate(() => Math.max(innerHeight, document.documentElement.scrollHeight) - (document.querySelector("footer")!.getBoundingClientRect().bottom + scrollY));
  expect(below).toBeLessThan(2);
});

test("pulling a cord to a city pings it", async ({ page }) => {
  const { errors } = await open(page);
  await pull(page, await spot(page, "johannesburg-za"));
  await expect(rows(page)).toHaveCount(0);
  await page.mouse.up();
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText("Johannesburg");
  expect(errors).toEqual([]);
});

test("letting a cord go over the sea spends nothing", async ({ page }) => {
  await open(page);
  const { x, y } = await spot(page, "johannesburg-za");
  await pull(page, { x: x - 90, y: y - 20 });
  await page.mouse.up();
  await page.waitForTimeout(200);
  await expect(rows(page)).toHaveCount(0);
  await expect(page.locator(".spare")).toHaveCount(6);
});

test("dragging turns the globe, and brings the far side to the front", async ({ page }) => {
  await open(page);
  expect((await spot(page, "auckland-nz")).depth).toBeLessThan(0);
  const f = (await page.locator(".frame").boundingBox())!;
  const [x, y] = [f.x + f.width / 2, f.y + f.height / 2];
  for (let i = 0; i < 3 && (await spot(page, "auckland-nz")).depth < 0.3; i++) {
    await page.mouse.move(x + 90, y);
    await page.mouse.down();
    await page.mouse.move(x - 90, y, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(60);
  }
  const p = await spot(page, "auckland-nz");
  expect(p.depth).toBeGreaterThan(0);
  await page.mouse.click(p.x, p.y);
  await expect(pingButton(page)).toHaveAccessibleName("Ping from Auckland");
});

test("choosing a city on the far side in the directory turns the globe to it", async ({ page }) => {
  await open(page);
  await choose(page, "Auckland");
  await expect.poll(async () => (await spot(page, "auckland-nz")).depth).toBeGreaterThan(0.5);
});

test("land the server cannot be on goes dark, and its cities can no longer be hit by accident", async ({ page }) => {
  await open(page);
  // Open country, far from any socket: the Congo basin and the south of Argentina.
  const land = async (lat: number, lon: number) => {
    const [vlat, vlon, r, left, top] = await viewOf(page);
    const box = (await board(page).boundingBox())!;
    const [x, y, depth] = place({ lat, lon }, { lat: vlat, lon: vlon }, { x: left, y: top, r });
    expect(depth).toBeGreaterThan(0);
    return light(page, { x: box.x + x, y: box.y + y });
  };
  await expect.poll(() => land(-2, 22)).toBeGreaterThan(110);
  await ping(page, "Buenos Aires");
  await expect(rows(page)).toHaveCount(1);
  await choose(page, "Cape Town"); // ruled out, and still allowed by hand
  await expect.poll(async () => (await spot(page, "johannesburg-za")).depth).toBeGreaterThan(0.5);
  await expect.poll(() => land(-2, 22)).toBeLessThan(60);
  const p = await spot(page, "johannesburg-za");
  await page.mouse.click(p.x, p.y);
  await expect(picker(page)).toContainText("Cape Town");
});

test("dragging moves the board without choosing a city", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Zoom in" }).click();
  const { x, y } = await spot(page, "johannesburg-za");
  await viewOf(page);
  const before = await board(page).getAttribute("data-view");
  const middle = (await page.locator(".frame").boundingBox())!;
  const from = { x: Math.min(Math.max(x, middle.x + 100), middle.x + middle.width - 100), y: Math.min(y, middle.y + middle.height - 80) };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x - 80, from.y - 10, { steps: 5 });
  await page.mouse.up();
  await expect(board(page)).not.toHaveAttribute("data-view", before!);
  await expect(picker(page)).toHaveText("City directory");
});

test("in practice only the blinking socket takes a plug", async ({ page }) => {
  await open(page, { intro: true });
  await page.getByRole("button", { name: "Practice first" }).click();
  await pull(page, await spot(page, "buenos-aires-ar"));
  await page.mouse.up();
  await page.waitForTimeout(200);
  await expect(rows(page)).toHaveCount(0);
  await pull(page, await spot(page, "fortaleza-br"));
  await page.mouse.up();
  await expect(rows(page).first()).toContainText("89 ms");
});

test("a finished game left open past midnight redraws once, keeping what is on screen", async ({ page }) => {
  await open(page, { time: "2027-01-04T23:59:00+13:00" });
  await ping(page, "Santiago");
  await page.clock.fastForward("02:00");
  await expect(page.getByRole("button", { name: "Play the new puzzle" })).toBeVisible();
  await copied(page);
  await page.clock.fastForward("02:00");
  await expect(page.getByText("Copied")).toBeVisible();
});

test("a slow connection says so, and does not interrupt practice", async ({ page }) => {
  const { state } = await open(page);
  let release = () => {};
  state.slow = new Promise((done) => (release = done));
  await page.reload();
  await expect(page.getByText("Loading today's puzzle")).toBeVisible();
  await page.getByRole("button", { name: "How to play" }).click();
  await expect(pingButton(page)).toHaveText("Ping from Fortaleza");
  const arrived = page.waitForResponse("**/api/rounds/2027-01-04");
  release();
  await arrived;
  await pingButton(page).click();
  await expect(rows(page).first()).toContainText("89 ms");
  await expect(page.getByText("No. 1")).toHaveCount(0);
});

test("a ping lost on the way costs nothing and can be sent again", async ({ page }) => {
  const { state } = await open(page);
  state.offline = true;
  await ping(page, "Fortaleza");
  await expect(page.getByText(/The line dropped/)).toBeVisible();
  await expect(rows(page)).toHaveCount(0);
  await expect(pingButton(page)).toHaveAccessibleName("Ping from Fortaleza");
  state.offline = false;
  await pingButton(page).click();
  await expect(rows(page)).toHaveCount(1);
});

test("a player who is told to slow down keeps the game and can go on", async ({ page }) => {
  const { state } = await open(page);
  await ping(page, "Lima");
  state.busy = true;
  await ping(page, "Fortaleza");
  await expect(page.getByText(/Too many calls from your connection/)).toBeVisible();
  await expect(rows(page)).toHaveCount(1);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Too many calls" })).toBeVisible();
  state.busy = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(rows(page)).toHaveCount(1);
});

test("the page never receives the answer before the end", async ({ page }) => {
  const seen: string[] = [];
  page.on("response", async (r) => { if (r.url().includes("/api/")) seen.push(await r.text().catch(() => "")); });
  await open(page);
  for (const c of MISSES.slice(0, 5)) { await ping(page, c); await expect(rows(page).filter({ hasText: c })).toHaveCount(1); }
  expect(seen.length).toBeGreaterThan(5);
  expect(seen.join()).not.toContain("santiago");
});

const lever = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const roster = (page: Page) => page.getByRole("dialog", { name: "Leaderboard" });
const places = (page: Page) => roster(page).getByRole("listitem");

test("unlimited puzzles follow one another and count wins in a row, away from the daily record", async ({ page }) => {
  await open(page);
  await lever(page, "Unlimited").click();
  await expect(page.getByText("No. 1")).toHaveCount(0);
  await ping(page, "Santiago");
  await expect(page.getByRole("heading", { name: "Found it in 1" })).toBeVisible();
  await expect(page.getByText("1 in a row")).toBeVisible();
  await expect(page.locator(".about")).toContainText("Simulated");
  await expect(page.getByText(/This server is invented/)).toBeVisible();
  await page.getByRole("button", { name: "Next puzzle" }).click();
  await expect(rows(page)).toHaveCount(0);
  await ping(page, "Lima");
  await ping(page, "Santiago");
  await expect(page.getByText("2 in a row")).toBeVisible();
  await lever(page, "Today").click();
  await expect(page.getByText("No. 1")).toBeVisible();
  await expect(rows(page)).toHaveCount(0);
  await ping(page, "Santiago");
  await expect(page.getByText("1 played")).toBeVisible();
});

test("an unfinished unlimited puzzle is still there after looking at today's", async ({ page }) => {
  await open(page);
  await lever(page, "Unlimited").click();
  await ping(page, "Lima");
  await expect(rows(page)).toHaveCount(1);
  await lever(page, "Today").click();
  await expect(rows(page)).toHaveCount(0);
  await lever(page, "Unlimited").click();
  await expect(rows(page)).toHaveCount(1);
});

test("a winner without a name adds one on the ticket and joins the leaderboard", async ({ page }) => {
  const { errors, rival } = await open(page);
  await rival("Ada", 0);
  await rival("Grace", 2);
  await ping(page, "Lima");
  await ping(page, "Santiago");
  await page.getByLabel("Your name on the leaderboard").fill("ada");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByText(/already taken/)).toBeVisible();
  await page.getByLabel("Your name on the leaderboard").fill("Zoë K");
  await page.keyboard.press("Enter");
  await expect(page.getByText("2nd today")).toBeVisible();
  await page.locator(".ticket").getByRole("button", { name: "Leaderboard" }).click();
  await expect(places(page)).toHaveCount(3);
  await expect(places(page).nth(1)).toContainText("Zoë K");
  await expect(places(page).nth(1)).toContainText("2 pings");
  await expect(places(page).nth(1)).toHaveAttribute("aria-current", "true");
  expect(errors).toEqual([]);
});

test("the leaderboard has today, this week and unlimited runs", async ({ page }) => {
  const { rival } = await open(page);
  await rival("Ada", 1);
  await page.locator("header").getByRole("button", { name: "Leaderboard" }).click();
  await expect(places(page)).toHaveText([/1.*Ada.*2 pings/]);
  await roster(page).getByRole("button", { name: "This week" }).click();
  await expect(places(page)).toHaveText([/1.*Ada.*5 points/]);
  await roster(page).getByRole("button", { name: "Unlimited" }).click();
  await expect(roster(page).getByText("No runs yet")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(roster(page)).toBeHidden();
});

test("a name can be changed, and an account deleted for good", async ({ page }) => {
  await open(page);
  await page.locator("header").getByRole("button", { name: "Leaderboard" }).click();
  await roster(page).getByLabel("Your name on the leaderboard").fill("Zoë");
  await roster(page).getByRole("button", { name: "Save name" }).click();
  await expect(roster(page).getByText("Playing as Zoë")).toBeVisible();
  await roster(page).getByRole("button", { name: "Change name" }).click();
  await roster(page).getByLabel("Your name on the leaderboard").fill("Mo");
  await roster(page).getByRole("button", { name: "Save name" }).click();
  await expect(roster(page).getByText("Playing as Mo")).toBeVisible();
  await roster(page).getByRole("button", { name: "Delete account" }).click();
  await expect(roster(page).getByText(/name and all your scores/)).toBeVisible();
  await roster(page).getByRole("button", { name: "Delete for good" }).click();
  await expect(roster(page).getByLabel("Your name on the leaderboard")).toHaveValue("");
});

test("a leaderboard that cannot be reached says so and can be asked again", async ({ page }) => {
  const { state, rival } = await open(page);
  await rival("Ada", 0);
  state.offline = true;
  await page.locator("header").getByRole("button", { name: "Leaderboard" }).click();
  await expect(roster(page).getByText(/did not answer/)).toBeVisible();
  state.offline = false;
  await roster(page).getByRole("button", { name: "Try again" }).click();
  await expect(places(page)).toHaveCount(1);
});

test("names from other players are shown as text", async ({ page }) => {
  await open(page);
  await page.route("**/api/boards/**", (r) => r.fulfill({ json: { rows: [{ rank: 1, name: "<img src=x onerror=alert(1)>", score: 1, ms: 2, you: false }] } }));
  await page.locator("header").getByRole("button", { name: "Leaderboard" }).click();
  await expect(places(page)).toContainText("<img src=x");
  await expect(roster(page).locator("img")).toHaveCount(0);
});

test("sound plays on a ping, and can be switched off for good", async ({ page }) => {
  await page.addInitScript(() => {
    (window as any).notes = 0;
    const make = AudioContext.prototype.createOscillator;
    const click = AudioContext.prototype.createBufferSource;
    AudioContext.prototype.createBufferSource = function () {
      (window as any).notes++;
      return click.call(this);
    };
    AudioContext.prototype.createOscillator = function () {
      (window as any).notes++;
      return make.call(this);
    };
  });
  const notes = () => page.evaluate(() => (window as any).notes as number);
  await open(page);
  await ping(page, "Fortaleza");
  expect(await notes()).toBeGreaterThan(0);
  const button = page.getByRole("button", { name: "Sound" });
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "false");
  const before = await notes();
  await ping(page, "Lima");
  expect(await notes()).toBe(before);
  await page.reload();
  await expect(button).toHaveAttribute("aria-pressed", "false");
});

test.describe("with motion", () => {
  test.use({ contextOptions: { reducedMotion: "no-preference" } });

  test("the globe is still while nobody touches it, with a city chosen too", async ({ page }) => {
    await open(page);
    await expect(pingButton(page).or(page.locator("button.main"))).toBeVisible();
    await choose(page, "Lima");
    const picture = () => board(page).evaluate((c) => (c as HTMLCanvasElement).toDataURL());
    const still = async () => {
      const before = await picture();
      await page.waitForTimeout(400);
      return (await picture()) === before;
    };
    await expect.poll(still, { timeout: 12_000 }).toBe(true);
    expect(await still()).toBe(true);
  });

  test("the time races up, then the ping lands", async ({ page }) => {
    const { errors } = await open(page);
    await ping(page, "Fortaleza");
    await expect(page.getByRole("button", { name: "Pinging Fortaleza" })).toBeDisabled();
    await expect(rows(page)).toHaveCount(0);
    await expect(page.locator(".gauge.live")).toHaveText(/\d+ ms$/);
    await expect(rows(page)).toHaveCount(1);
    await expect(page.locator(".gauge.landed")).toContainText("Lukewarm");
    expect(errors).toEqual([]);
  });

  test("a reload mid-flight does not give the ping back", async ({ page }) => {
    await open(page);
    const sent = page.waitForResponse("**/pings");
    await ping(page, "Fortaleza");
    await sent;
    await page.reload();
    await expect(rows(page)).toHaveCount(1);
  });
});

test("a finger can pull a cord, with the plug showing above it", async ({ page, hasTouch }) => {
  test.skip(!hasTouch, "needs a touch screen");
  await open(page);
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: string, points: { x: number; y: number }[]) => cdp.send("Input.dispatchTouchEvent", { type: type as "touchStart", touchPoints: points });
  const hole = (await page.locator(".spare .hole").first().boundingBox())!;
  const to = await spot(page, "johannesburg-za");
  await touch("touchStart", [{ x: hole.x + hole.width / 2, y: hole.y + hole.height - 20 }]);
  for (let i = 1; i <= 5; i++) await touch("touchMove", [{ x: hole.x + ((to.x - hole.x) * i) / 5, y: hole.y + 50 + ((to.y + 80 - hole.y - 50) * i) / 5 }]);
  await page.waitForTimeout(100);
  await expect(rows(page)).toHaveCount(0);
  await touch("touchEnd", []);
  await expect(rows(page).first()).toContainText("Johannesburg");
});

test.describe("the landing page", () => {
  const landing = (page: Page) => page.getByRole("main").locator(".landing");
  const play = (page: Page) => landing(page).getByRole("button", { name: "Play today's puzzle" });

  test("greets a first visitor, and its button opens today's puzzle", async ({ page }) => {
    const { errors } = await open(page, { intro: true });
    await expect(page.getByRole("heading", { level: 1, name: "Six Pings" })).toBeVisible();
    await expect(landing(page).getByText("No. 8, Monday")).toBeVisible();
    await play(page).first().click();
    await expect(landing(page)).toHaveCount(0);
    await expect(page.getByText("No. 1")).toBeVisible();
    await expect(rows(page)).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test("plays a real round on the globe as it is scrolled", async ({ page }) => {
    await open(page, { intro: true });
    const view = landing(page).locator(".view");
    await expect(view).toHaveAttribute("data-scene", "0");
    for (const [i, [heading, time]] of ([["Plug into a city", "89 ms"], ["Faster means closer", "49 ms"], ["Reach the closest city", "2 ms"], ["One server a day", ""]] as const).entries()) {
      const part = landing(page).locator("section").filter({ has: page.getByRole("heading", { name: heading }) });
      await part.evaluate((el) => el.scrollIntoView({ block: "end" }));
      await expect(view).toHaveAttribute("data-scene", String(i + 1));
      await expect(part).toContainText(time);
    }
    await page.evaluate(() => scrollTo(0, 0));
    await expect(view).toHaveAttribute("data-scene", "0");
  });

  test("shows today's best players, and says so when there are none", async ({ page }) => {
    const { rival } = await open(page, { intro: true });
    await expect(landing(page).getByText("Nobody with a name has found today's server yet")).toBeAttached();
    await rival("Ada", 1);
    await page.reload();
    await expect(landing(page).getByRole("listitem")).toHaveText([/1.*Ada.*2 pings/]);
  });

  test("still works when the server cannot be reached", async ({ page }) => {
    const { state, errors } = await open(page, { intro: true });
    state.offline = true;
    await page.reload();
    await expect(play(page).first()).toBeVisible();
    await expect(landing(page).getByRole("listitem")).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test("is skipped by returning players, and the title leads back to it without losing the game", async ({ page }) => {
    await open(page);
    await expect(landing(page)).toHaveCount(0);
    await ping(page, "Lima");
    await expect(rows(page)).toHaveCount(1);
    await page.getByRole("button", { name: "Six Pings" }).click();
    await expect(play(page).first()).toBeVisible();
    await expect(board(page)).toHaveCount(0);
    await play(page).first().click();
    await expect(rows(page)).toHaveCount(1);
  });

  for (const [width, height] of [[360, 640], [390, 844], [844, 390], [768, 1024], [1280, 800]] as const)
    test(`has its button in the first view at ${width} by ${height}, with nothing spilling sideways`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await open(page, { intro: true });
      await expect(page.getByRole("heading", { level: 1 })).toBeInViewport({ ratio: 1 });
      await expect(play(page).first()).toBeInViewport({ ratio: 1 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    });
});
