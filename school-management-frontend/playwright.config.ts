import { defineConfig, devices } from "@playwright/test";

/** Needs both servers running and the demo data loaded (npm run db:seed:demo in the backend). */
export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  workers: 3,
  timeout: 30_000,
  use: { baseURL: process.env.E2E_URL ?? "http://localhost:3000", actionTimeout: 10_000, contextOptions: { reducedMotion: "reduce" }, trace: "retain-on-failure", screenshot: "only-on-failure" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1366, height: 800 } } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
});
