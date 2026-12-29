import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  use: { baseURL: "http://localhost:4173", timezoneId: "Pacific/Auckland", trace: "off", contextOptions: { reducedMotion: "reduce" } },
  webServer: { command: "node node_modules/vite/bin/vite.js --port 4173 --strictPort", port: 4173, reuseExistingServer: false },
  projects: [
    { name: "phone", use: { viewport: { width: 390, height: 844 }, hasTouch: true } },
    { name: "desktop", use: { viewport: { width: 1280, height: 800 } } },
  ],
});
