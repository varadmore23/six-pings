// Builds the test page into one file: npm run test-page -- <file>
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build, type Rollup } from "vite";

const to = process.argv[2];
if (!to) throw new Error("Say where the page should go");
const root = fileURLToPath(new URL("..", import.meta.url));
const made = (await build({
  root, configFile: false, base: "./", logLevel: "warn",
  build: { write: false, cssCodeSplit: false, assetsInlineLimit: Infinity, target: "es2022", rollupOptions: { input: `${root}tools/test-page/main.ts` } },
})) as Rollup.RollupOutput;
const js = made.output.filter((o) => o.type === "chunk").map((o) => o.code).join("\n");
const css = made.output.filter((o) => o.type === "asset" && o.fileName.endsWith(".css")).map((o) => String((o as Rollup.OutputAsset).source)).join("\n");
const about = "Six Pings, a daily geography puzzle game played on an old telephone switchboard. A server is hidden near one city; the player pulls cords into sockets on a lamp-lit world map, reads real ping times on a needle gauge, and has six tries to find it. With a leaderboard, player names and unlimited puzzles. Similar in spirit to Wordle and GeoGuessr.";
const page = readFileSync(`${root}index.html`, "utf8")
  .replace(/^<!doctype html>/i, "<!DOCTYPE html>")
  .replace("</title>", () => `</title>\n    <meta name="claude:search" content="${about}" />`)
  .replace(/\s*<script type="module"[^>]*><\/script>/, "")
  .replace("</head>", () => `<style>${css}</style></head>`)
  .replace("</body>", () => `<script type="module">${js.replaceAll("</script", "<\\/script")}</script></body>`);
writeFileSync(to, page);
console.log(`${Math.round(page.length / 1024)} KB`);
