import { defineConfig } from "@playwright/test";

const baseURL = process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3000";

export default defineConfig({
  testDir: "./tests/responsive",
  fullyParallel: true,
  reporter: [["list"], ["html", { outputFolder: "playwright-report", open: "never" }]],
  outputDir: "test-results/responsive",
  timeout: 30_000,
  use: {
    baseURL,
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
  projects: [
    { name: "android-small-360", use: { browserName: "chromium", viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true } },
    { name: "android-standard-393", use: { browserName: "chromium", viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true } },
    { name: "android-large-412", use: { browserName: "chromium", viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true } },
    { name: "iphone-safari-390", use: { browserName: "webkit", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
    { name: "iphone-large-430", use: { browserName: "webkit", viewport: { width: 430, height: 932 }, isMobile: true, hasTouch: true } },
    { name: "ipad-mini-768", use: { browserName: "webkit", viewport: { width: 768, height: 1024 }, isMobile: true, hasTouch: true } },
    { name: "tablet-800", use: { browserName: "chromium", viewport: { width: 800, height: 1280 }, hasTouch: true } },
    { name: "tablet-landscape-1024", use: { browserName: "chromium", viewport: { width: 1024, height: 768 }, hasTouch: true } },
    { name: "tablet-large-1180", use: { browserName: "webkit", viewport: { width: 1180, height: 820 }, hasTouch: true } },
    { name: "desktop-1366", use: { browserName: "chromium", viewport: { width: 1366, height: 768 } } },
  ],
});
