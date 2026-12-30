// Packs the site and its one function the way Vercel expects a finished build.
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "vite";

// The host gives the build its database, so new tables are there before the function that needs them.
if (process.env.DATABASE_URL) await import("./database.ts");

const root = fileURLToPath(new URL("..", import.meta.url));
const out = `${root}.vercel/output`;
const func = `${out}/functions/api.func`;

rmSync(out, { recursive: true, force: true });
await build({ root, build: { outDir: "dist", emptyOutDir: true } });
mkdirSync(func, { recursive: true });
cpSync(`${root}dist`, `${out}/static`, { recursive: true });
await build({ root, publicDir: false, ssr: { noExternal: true }, build: { ssr: "server/vercel.ts", outDir: func, emptyOutDir: true, rollupOptions: { output: { entryFileNames: "index.mjs" } } } });
// Portland, Oregon: next to the database, which every request asks.
writeFileSync(`${func}/.vc-config.json`, JSON.stringify({ runtime: "nodejs22.x", handler: "index.mjs", launcherType: "Nodejs", shouldAddHelpers: false, maxDuration: 10, regions: ["pdx1"] }));
writeFileSync(`${out}/config.json`, JSON.stringify({
  version: 3,
  routes: [
    { src: "^/api/(.*)$", dest: "/api?path=$1" },
    { handle: "filesystem" },
  ],
}));
