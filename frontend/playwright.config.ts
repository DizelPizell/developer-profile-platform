import { defineConfig, devices } from "@playwright/test";

// e2e (step 8.2, ADR-0033): the backend runs in Compose; the frontend is started
// here — `next dev` locally (or one already running), in CI the standalone server
// the image runs, with .next/static copied next to it by the build step.
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: "http://localhost:3000",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
  ],
  webServer: {
    command: process.env.CI ? "node .next/standalone/server.js" : "npm run dev",
    url: "http://localhost:3000/terms",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
