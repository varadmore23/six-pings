import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { encode } from "../../src/rules/codec.ts";
import type { Puzzle } from "../../src/rules/types.ts";

const santiago = JSON.parse(readFileSync(new URL("../fixtures/daily-santiago.json", import.meta.url), "utf8")) as Puzzle;
const day = (date: string, number: number) => encode({ ...santiago, date, number });
const MISSES = ["Fortaleza", "Sao Paulo", "Buenos Aires", "Lima", "La Paz", "Cordoba"];

async function open(page: Page, o: { intro?: boolean; missing?: boolean; time?: string } = {}) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.clock.install({ time: new Date(o.time ?? "2027-01-04T10:00:00+13:00") });
  await page.route("**/puzzles/*.json", (r) => {
    const date = r.request().url().match(/(\d{4}-\d\d-\d\d)\.json/)![1]!;
    if (o.missing) return r.fulfill({ status: 404, body: "" });
    return r.fulfill({ body: day(date, date === "2027-01-04" ? 1 : 2) });
  });
  if (!o.intro) await page.addInitScript(() => localStorage.setItem("six-pings:intro", "true"));
  await page.goto("/");
  return errors;
}
const picker = (page: Page) => page.getByLabel("Choose a city");
const pingButton = (page: Page) => page.getByRole("button", { name: /^Ping from/ });
const rows = (page: Page) => page.getByRole("list", { name: "Your pings" }).getByRole("listitem").filter({ hasText: " ms" });
async function ping(page: Page, city: string) {
  const option = picker(page).locator("option").filter({ hasText: new RegExp(`^${city},`) });
  await picker(page).selectOption(await option.getAttribute("value"));
  await pingButton(page).click();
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
  const errors = await open(page);
  await expect(page.getByText("No. 1")).toBeVisible();
  await expect(page.getByText("Monday")).toBeVisible();
  await expect(page.getByText("Difficulty 4 of 5")).toBeVisible();
  await ping(page, "Fortaleza");
  await expect(rows(page).first()).toContainText("102 ms");
  await expect(rows(page).first()).toContainText("within 10,200 km");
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
  await page.keyboard.type("Santiago");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Found it in 1" })).toBeFocused();
});

test("tapping the map chooses a city and spends nothing until confirmed", async ({ page }) => {
  await open(page);
  const dot = page.locator('circle[data-city="lima-pe"]');
  const box = (await dot.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(pingButton(page)).toHaveText("Ping from Lima");
  await expect(picker(page)).toHaveValue("lima-pe");
  await expect(rows(page)).toHaveCount(0);
  await pingButton(page).click();
  await expect(rows(page)).toHaveCount(1);
});

test("ruled-out cities say so but stay choosable, used ones do not", async ({ page }) => {
  await open(page);
  await ping(page, "Buenos Aires");
  const option = (id: string) => picker(page).locator(`option[value="${id}"]`);
  await expect(option("tokyo-jp")).toHaveText(/ruled out/);
  await expect(option("tokyo-jp")).toBeEnabled();
  await expect(option("lima-pe")).toHaveText(/ruled out/);
  await expect(option("santiago-cl")).not.toHaveText(/ruled out/);
  await expect(option("buenos-aires-ar")).toBeDisabled();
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
  await expect(page.getByText(/^1 played/)).toBeVisible();
});

test("a missing puzzle says so and offers practice", async ({ page }) => {
  await open(page, { missing: true });
  await expect(page.getByRole("heading", { name: "Today's puzzle is late" })).toBeVisible();
  await page.getByRole("button", { name: "Play the practice game" }).click();
  await expect(pingButton(page)).toHaveText("Ping from Fortaleza");
});

test("a game running past midnight keeps its number, then offers the new one", async ({ page }) => {
  await open(page, { time: "2027-01-04T23:59:00+13:00" });
  await ping(page, "Fortaleza");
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

test("the answer's name is drawn over its neighbours", async ({ page }) => {
  await open(page);
  for (const c of ["Buenos Aires", "Lima", "Santiago"]) await ping(page, c);
  await expect(page.locator("svg.map text").last()).toHaveText("Santiago");
});

test("practice can be skipped", async ({ page }) => {
  await open(page, { intro: true });
  await page.getByRole("button", { name: "Skip practice" }).click();
  await expect(page.getByText("No. 1")).toBeVisible();
});

test("nothing spills sideways", async ({ page }) => {
  await open(page);
  await ping(page, "Fortaleza");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});
