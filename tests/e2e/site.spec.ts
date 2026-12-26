import { expect, test, type Page } from "@playwright/test";

type Lang = "en" | "de" | "fa-AF";

const cvFiles: Record<Lang, { noPhoto: string; withPhoto: string }> = {
  en: {
    noPhoto: "Amanullah_Manssur_CV.pdf",
    withPhoto: "Amanullah_Manssur_CV_with_photo.pdf",
  },
  de: {
    noPhoto: "Amanullah_Manssur_Lebenslauf.pdf",
    withPhoto: "Amanullah_Manssur_Lebenslauf_mit_Foto.pdf",
  },
  "fa-AF": {
    noPhoto: "Amanullah_Manssur_CV_fa-AF.pdf",
    withPhoto: "Amanullah_Manssur_CV_fa-AF_with_photo.pdf",
  },
};

async function selectLanguage(page: Page, code: Lang): Promise<void> {
  const toggle = page
    .locator('[data-langtoggle-root] button[aria-haspopup="listbox"]:visible')
    .first();
  const options = page.locator(
    '[data-langtoggle-root] [role="option"]:visible',
  );
  // Retry the first click: it can land before the Svelte listener is attached.
  await expect(async () => {
    await toggle.click();
    await expect(options).toHaveCount(3, { timeout: 750 });
  }).toPass({ timeout: 10_000 });
  await page
    .locator(`[data-langtoggle-root] [role="option"][lang="${code}"]:visible`)
    .first()
    .click();
  await expect(page.locator("html")).toHaveAttribute("lang", code);
}

test("core routes render, legacy URLs redirect and unknown routes return 404", async ({
  page,
  request,
}) => {
  for (const path of ["/", "/projects", "/articles", "/cv", "/legal"]) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(200);
    await expect(page.locator("body")).toBeVisible();
  }

  const redirect = await request.get("/portfolio", { maxRedirects: 0 });
  expect(redirect.status()).toBe(301);
  expect(redirect.headers().location).toBe("/projects");

  const nestedRedirect = await request.get("/portfolio/anything", {
    maxRedirects: 0,
  });
  expect(nestedRedirect.status()).toBe(301);
  expect(nestedRedirect.headers().location).toBe("/projects/anything");

  const missing = await page.goto("/does-not-exist");
  expect(missing?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("404");
});

test("language switching updates page content and RTL direction in place", async ({
  page,
}) => {
  await page.goto("/");
  const heading = page.locator("h1").first();
  const englishHeading = await heading.textContent();

  await selectLanguage(page, "de");
  const germanHeading = await heading.textContent();
  expect(germanHeading).not.toBe(englishHeading);
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");

  await selectLanguage(page, "fa-AF");
  expect(await heading.textContent()).not.toBe(germanHeading);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.locator("h1").first()).toBeVisible();

  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "fa-AF");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  expect(await page.locator("h1").first().textContent()).not.toBe(
    germanHeading,
  );
});

test("localized project detail renders in place", async ({ page }) => {
  await page.goto("/projects/case-intake-automation");
  const heading = page.locator("h1").first();
  await expect(heading).toContainText("Case Intake and Routing Automation");

  await selectLanguage(page, "de");
  await expect(heading).toContainText("Case-Intake und Routing-Automation");

  await selectLanguage(page, "fa-AF");
  await expect(heading).toContainText("ثبت، ارجاع و پیگیری خودکار درخواست‌ها");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
});

test("all six CV PDFs are reachable through the language and photo controls", async ({
  page,
  request,
}) => {
  await page.goto("/cv");
  const toggle = page.locator("button[aria-pressed]").first();
  const download = page.locator("a[download]").first();
  const seen = new Set<string>();

  for (const lang of Object.keys(cvFiles) as Lang[]) {
    await selectLanguage(page, lang);
    if ((await toggle.getAttribute("aria-pressed")) === "true")
      await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await expect(download).toHaveAttribute(
      "href",
      `/docs/${cvFiles[lang].noPhoto}`,
    );
    seen.add(cvFiles[lang].noPhoto);

    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await expect(download).toHaveAttribute(
      "href",
      `/docs/${cvFiles[lang].withPhoto}`,
    );
    seen.add(cvFiles[lang].withPhoto);
  }

  expect(seen.size).toBe(6);
  for (const file of seen) {
    const response = await request.get(`/docs/${file}`);
    expect(response.status(), file).toBe(200);
    expect(response.headers()["content-type"], file).toContain(
      "application/pdf",
    );
    expect((await response.body()).subarray(0, 4).toString(), file).toBe(
      "%PDF",
    );
  }
});

test("language picker and mobile menu work by keyboard", async ({ page }) => {
  await page.goto("/");
  const toggle = page
    .locator('[data-langtoggle-root] button[aria-haspopup="listbox"]:visible')
    .first();

  let reachedToggle = false;
  for (let index = 0; index < 12; index += 1) {
    await page.keyboard.press("Tab");
    if (
      await toggle.evaluate((element) => element === document.activeElement)
    ) {
      reachedToggle = true;
      break;
    }
  }
  expect(reachedToggle).toBe(true);

  await page.keyboard.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  const options = page.locator(
    '[data-langtoggle-root] [role="option"]:visible',
  );
  await expect(options).toHaveCount(3);
  await page.keyboard.press("ArrowDown");
  await expect(options.first()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(options.nth(1)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(toggle).toBeFocused();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  const menuButton = page
    .locator("nav.sticky button[aria-expanded]:visible")
    .first();
  await menuButton.focus();
  await page.keyboard.press("Enter");
  await expect(menuButton).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("#mobile-nav-menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menuButton).toHaveAttribute("aria-expanded", "false");
  await expect(menuButton).toBeFocused();
});

test("reduced motion skips the featured card reveal animation", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const card = page.locator("#projects a.group").first();
  await card.scrollIntoViewIfNeeded();
  await expect(card).toBeVisible();

  const state = await card.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      opacity: style.opacity,
      transform: style.transform,
      animations: element.getAnimations().length,
    };
  });
  expect(state.opacity).toBe("1");
  expect(state.transform).toBe("none");
  expect(state.animations).toBe(0);
});
