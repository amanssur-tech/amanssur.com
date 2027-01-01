import { expect, test } from "@playwright/test";

for (const lang of ["en", "de", "fa-AF"]) {
  for (const storage of ["available", "blocked", "quota-exceeded"]) {
    test(`CV works with ${storage} storage (${lang})`, async ({
      page,
      context,
      baseURL,
    }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await context.addCookies([{ name: "lang", value: lang, url: baseURL! }]);
      if (storage === "blocked") {
        await page.addInitScript(() => {
          Object.defineProperty(window, "localStorage", {
            configurable: true,
            get() {
              throw new DOMException("Access is denied", "SecurityError");
            },
          });
        });
      }
      if (storage === "quota-exceeded") {
        await page.addInitScript(() => {
          Storage.prototype.setItem = () => {
            throw new DOMException(
              "Storage quota exceeded",
              "QuotaExceededError",
            );
          };
        });
      }
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto("/cv");
      const photo = page.locator(".cv-controls button[aria-pressed]").first();
      const reading = page.locator("[data-cv-reading-toggle]");
      const download = page.locator("a[download]").first();
      await expect(page.locator("html")).toHaveAttribute("lang", lang);
      await expect(photo).toHaveAttribute("aria-pressed", "false");
      const href = await download.getAttribute("href");
      // Avoid exercising the SSR markup before hydration.
      await expect(page.locator("astro-island[ssr]")).toHaveCount(0);
      await photo.click();
      await expect(photo).toHaveAttribute("aria-pressed", "true");
      await expect(download).not.toHaveAttribute("href", href!);
      await reading.click();
      await expect(page.locator("#cv-reading-view")).toBeVisible();
      await expect(page.locator(".cv-reading-photo")).toBeVisible();
      await page.reload();
      await expect(photo).toHaveAttribute(
        "aria-pressed",
        storage === "available" ? "true" : "false",
      );
      await expect(page.locator("astro-island[ssr]")).toHaveCount(0);
      expect(errors).toEqual([]);
    });
  }
}
