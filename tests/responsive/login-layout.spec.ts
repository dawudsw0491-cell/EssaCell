import { expect, test } from "@playwright/test";

const paths = (process.env.PLAYWRIGHT_PATHS || "/login")
  .split(",")
  .map(path => path.trim())
  .filter(Boolean);

for (const route of paths) {
  test(`responsive layout ${route}`, async ({ page }, testInfo) => {
    const pageErrors: string[] = [];
    page.on("pageerror", error => pageErrors.push(error.message));

    const response = await page.goto(route, { waitUntil: "domcontentloaded" });
    expect(response, ` ${route} should return a response`).not.toBeNull();
    expect(response!.status(), `${route} should not return a server error`).toBeLessThan(500);
    await expect(page.locator("body")).toBeVisible();

    const safeName = route.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "root";
    await page.screenshot({
      path: testInfo.outputPath(`${safeName}-${testInfo.project.name}.png`),
      fullPage: true,
    });

    const dimensions = await page.evaluate(() => ({
      viewportWidth: document.documentElement.clientWidth,
      documentWidth: document.documentElement.scrollWidth,
      viewportMeta: document.querySelector('meta[name="viewport"]')?.getAttribute("content") ?? null,
    }));

    expect(
      dimensions.documentWidth,
      `Horizontal overflow at ${route} / ${testInfo.project.name}: ${JSON.stringify(dimensions)}`,
    ).toBeLessThanOrEqual(dimensions.viewportWidth + 1);

    expect(dimensions.viewportMeta, "Responsive viewport meta tag should be present")
      .toContain("width=device-width");
    expect(pageErrors, "No uncaught browser errors should occur").toEqual([]);
  });
}
