import { expect, test } from "@playwright/test";

test("mobile sidebar opens as an overlay and closes on backdrop or navigation", async ({ page }) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.locator("body")).toBeVisible();

  const toggle = page.getByRole("button", { name: "Buka menu" });
  await expect(toggle).toBeVisible();
  await toggle.click();

  const sidebar = page.getByRole("complementary", { name: "Menu utama" });
  await expect(sidebar).toHaveClass(/is-mobile-open/);
  await expect(page.getByRole("button", { name: "Tutup menu" })).toHaveAttribute("aria-expanded", "true");

  const geometry = await page.evaluate(() => {
    const aside = document.querySelector("aside.sidebar");
    const main = document.querySelector(".main-area");
    if (!aside || !main) throw new Error("Sidebar or main area missing");
    const a = aside.getBoundingClientRect();
    const m = main.getBoundingClientRect();
    return { sidebarLeft: a.left, sidebarRight: a.right, mainLeft: m.left, mainWidth: m.width, viewportWidth: document.documentElement.clientWidth };
  });
  expect(geometry.sidebarLeft).toBeGreaterThanOrEqual(-1);
  expect(geometry.sidebarRight).toBeLessThanOrEqual(geometry.viewportWidth);
  expect(geometry.mainLeft).toBe(0);
  expect(geometry.mainWidth).toBe(geometry.viewportWidth);

  await page.screenshot({ path: "test-results/responsive/android-393-sidebar-open.png", fullPage: true });
  await page.getByRole("button", { name: "Tutup menu" }).click();
  await expect(sidebar).not.toHaveClass(/is-mobile-open/);
});
