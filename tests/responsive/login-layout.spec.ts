import { expect, test } from "@playwright/test";

test("login layout fits viewport and produces a screenshot", async ({ page }, testInfo) => {
  const pageErrors: string[] = [];
  page.on("pageerror", error => pageErrors.push(error.message));

  const response = await page.goto("/login", { waitUntil: "domcontentloaded" });
  expect(response, "Login page should return a response").not.toBeNull();
  expect(response!.status(), "Login page should not return a server error").toBeLessThan(500);

  await expect(page.locator("body")).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath(`${testInfo.project.name}.png`),
    fullPage: true,
  });

  const dimensions = await page.evaluate(() => ({
    viewportWidth: document.documentElement.clientWidth,
    documentWidth: document.documentElement.scrollWidth,
    viewportHeight: document.documentElement.clientHeight,
    documentHeight: document.documentElement.scrollHeight,
    viewportMeta: document.querySelector('meta[name="viewport"]')?.getAttribute("content") ?? null,
  }));

  expect(
    dimensions.documentWidth,
    `Horizontal overflow at ${testInfo.project.name}: ${JSON.stringify(dimensions)}`,
  ).toBeLessThanOrEqual(dimensions.viewportWidth + 1);

  expect(
    dimensions.viewportMeta,
    "A responsive viewport meta tag should be present",
  ).toContain("width=device-width");

  expect(pageErrors, "No uncaught browser errors should occur").toEqual([]);
});
