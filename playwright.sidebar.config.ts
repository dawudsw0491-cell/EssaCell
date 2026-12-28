import { defineConfig } from "@playwright/test";

const baseURL = process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3000";

export default defineConfig({
  testDir: "./tests/responsive",
  testMatch: "mobile-sidebar.spec.ts",
  reporter: [["list"], ["html", { outputFolder: "playwright-sidebar-report", open: "never" }]],
  outputDir: "test-results/sidebar",
  timeout: 30_000,
  use: {
    baseURL,
    browserName: "chromium",
    viewport: { width: 393, height: 852 },
    isMobile: true,
    hasTouch: true,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    ...(process.env.PLAYWRIGHT_STORAGE_STATE ? { storageState: process.env.PLAYWRIGHT_STORAGE_STATE } : {}),
  },
  webServer: {
    command: "npm run dev -- --hostname 127.0.0.1",
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
