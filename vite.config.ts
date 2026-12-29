import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";
import cities from "./src/data/cities.json" with { type: "json" };
import { createApi } from "./server/api.ts";
import { memoryStore } from "./server/memory.ts";
import { toNode } from "./server/node.ts";
import { shelf } from "./server/puzzles.ts";
import { readPool, readPublished } from "./tools/files.ts";

/** The real game server beside the page during development. Scores last until it stops. */
const localServer = (): Plugin => ({
  name: "six-pings-server",
  configureServer(vite) {
    const now = () => new Date();
    const api = createApi({ store: memoryStore(), ...shelf(readPublished(), readPool(), now), cities: cities.map((c) => c.id), now });
    vite.middlewares.use("/api", (req, res) => void toNode(api)(req, res));
  },
});

export default defineConfig({
  base: "./",
  plugins: [localServer()],
  test: { include: ["tests/*.test.ts"] },
});
