import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";
import cities from "./src/data/cities.json" with { type: "json" };
import { createApi } from "./server/api.ts";
import { memoryStore } from "./server/memory.ts";
import { toNode } from "./server/node.ts";
import { source } from "./server/puzzles.ts";
import { readPublished, readRaw } from "./tools/files.ts";

/** The real game server beside the page during development. Scores last until it stops. */
const localServer = (): Plugin => ({
  name: "six-pings-server",
  configureServer(vite) {
    const now = () => new Date();
    const api = createApi({ ...source(memoryStore(), readPublished(), cities, readRaw()), now });
    vite.middlewares.use("/api", (req, res) => void toNode(api)(req, res));
  },
});

export default defineConfig({
  base: "./",
  plugins: [localServer()],
  test: { include: ["tests/*.test.ts"] },
});
