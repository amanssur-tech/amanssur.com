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

test("skip link is the first focusable control and moves focus to main content", async ({
  page,
}) => {
  await page.goto("/");
  const skip = page.locator('body > a[href="#main-content"]');
  await expect(skip).toHaveText("Skip to main content");
  const hiddenBox = await skip.boundingBox();
  expect(hiddenBox?.width ?? 0).toBeLessThanOrEqual(2);

  await page.keyboard.press("Tab");
  await expect(skip).toBeFocused();
  const visibleBox = await skip.boundingBox();
  expect(visibleBox?.width).toBeGreaterThan(60);
  const position = await skip.evaluate(
    (element) => getComputedStyle(element).position,
  );
  expect(position).toBe("fixed");

  await page.keyboard.press("Enter");
  await expect(page.locator("#main-content")).toBeFocused();
  await expect(skip).not.toBeFocused();
  const blurredBox = await skip.boundingBox();
  expect(blurredBox?.width ?? 0).toBeLessThanOrEqual(2);
});

test("mobile CV reading view is optional and keeps the A4 sheet as default", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/cv");
  const toggle = page.locator("[data-cv-reading-toggle]");
  const sheet = page.locator(".cv-scale-wrapper");
  const reading = page.locator("#cv-reading-view");

  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(sheet).toBeVisible();
  await expect(reading).toBeHidden();

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(sheet).toBeHidden();
  await expect(reading).toBeVisible();
  await expect(reading.locator("h1")).toContainText("Amanullah Manssur");

  const layout = await reading.evaluate((element) => {
    const main = element
      .querySelector(".cv-reading-main")
      ?.getBoundingClientRect();
    const aside = element
      .querySelector(".cv-reading-aside")
      ?.getBoundingClientRect();
    const card = element
      .querySelector(".cv-reading-card")
      ?.getBoundingClientRect();
    return main && aside && card
      ? {
          mainBottom: main.bottom,
          asideTop: aside.top,
          mainLeft: main.left,
          asideLeft: aside.left,
          cardWidth: card.width,
        }
      : null;
  });
  expect(layout).not.toBeNull();
  expect(layout!.asideTop).toBeGreaterThanOrEqual(layout!.mainBottom - 1);
  expect(Math.abs(layout!.mainLeft - layout!.asideLeft)).toBeLessThan(8);
  expect(layout!.cardWidth).toBeLessThanOrEqual(390);

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(sheet).toBeVisible();
  await expect(reading).toBeHidden();

  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(toggle).toBeHidden();
  await expect(sheet).toBeVisible();
  await expect(reading).toBeHidden();
});

test("CV metadata is localized and /cv uses ProfilePage structured data", async ({
  page,
}) => {
  await page.goto("/cv");
  await expect(page).toHaveTitle("CV | Amanullah Manssur");
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    "content",
    /solutions engineering/,
  );

  const structuredData = async () =>
    page.locator('script[type="application/ld+json"]').evaluateAll((nodes) =>
      nodes
        .map((node) => node.textContent)
        .filter(Boolean)
        .map((text) => JSON.parse(text!)),
    );

  let ld = await structuredData();
  const profile = ld.find((item) => item["@type"] === "ProfilePage");
  expect(profile).toBeTruthy();
  expect(profile.mainEntity).toMatchObject({
    "@type": "Person",
    "@id": "https://amanssur.com/#person",
    name: "Amanullah Manssur",
  });
  expect(profile).not.toHaveProperty("primaryEntity");
  expect(ld.some((item) => item["@type"] === "Person")).toBe(true);

  await selectLanguage(page, "de");
  await expect(page).toHaveTitle("Lebenslauf | Amanullah Manssur");
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    "content",
    /Solutions Engineering/,
  );

  await selectLanguage(page, "fa-AF");
  await expect(page).toHaveTitle("سوابق حرفه‌ای | امان‌الله منصور");
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    "content",
    /انجنیری راه‌حل‌ها/,
  );
  await expect(page.locator('nav a[href="/cv"]:visible').first()).toContainText(
    "سی‌وی",
  );
  await page.reload();
  await expect(page).toHaveTitle("سوابق حرفه‌ای | امان‌الله منصور");
  ld = await structuredData();
  const localizedProfile = ld.find((item) => item["@type"] === "ProfilePage");
  expect(localizedProfile).toBeTruthy();
  expect(localizedProfile.inLanguage).toBe("fa-AF");
});

test("in-place language switches refresh title, description and social metadata", async ({
  page,
}) => {
  await page.goto("/projects/case-intake-automation");
  await expect(page).toHaveTitle(
    "Case Intake and Routing Automation | Projects | Amanullah Manssur",
  );
  const initialTitle = await page.title();
  const navigationCount = await page.evaluate(
    () => performance.getEntriesByType("navigation").length,
  );

  await selectLanguage(page, "de");
  await expect(page).toHaveTitle(
    "Case-Intake und Routing-Automation | Projekte | Amanullah Manssur",
  );
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    "content",
    /verstreuten, unvollständigen Anfragen/,
  );
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute(
    "content",
    "Case-Intake und Routing-Automation | Projekte | Amanullah Manssur",
  );
  await expect(page.locator('meta[property="og:description"]')).toHaveAttribute(
    "content",
    /verstreuten, unvollständigen Anfragen/,
  );
  await expect(page.locator('meta[property="og:locale"]')).toHaveAttribute(
    "content",
    "de_DE",
  );
  await expect(page.locator('meta[property="og:image:alt"]')).toHaveAttribute(
    "content",
    "Case-Intake und Routing-Automation",
  );
  await expect(page.locator('meta[name="twitter:title"]')).toHaveAttribute(
    "content",
    "Case-Intake und Routing-Automation | Projekte | Amanullah Manssur",
  );
  await expect(page.locator('meta[name="twitter:image:alt"]')).toHaveAttribute(
    "content",
    "Case-Intake und Routing-Automation",
  );

  await selectLanguage(page, "fa-AF");
  await expect(page).toHaveTitle(
    "ثبت، ارجاع و پیگیری خودکار درخواست‌ها | پروژه‌ها | امان‌الله منصور",
  );
  await expect(page.locator('meta[property="og:locale"]')).toHaveAttribute(
    "content",
    "fa_AF",
  );
  await expect(page.locator('meta[name="language"]')).toHaveAttribute(
    "content",
    "fa-AF",
  );
  expect(await page.title()).not.toBe(initialTitle);
  expect(
    await page.evaluate(
      () => performance.getEntriesByType("navigation").length,
    ),
  ).toBe(navigationCount);
});

test("project detail shows executive summary, architecture diagram and related work", async ({
  page,
}) => {
  await page.goto("/projects/case-intake-automation");
  await expect(page.locator("#executive-summary-heading")).toHaveText(
    "Executive summary",
  );
  const summary = page.locator(
    'section[aria-labelledby="executive-summary-heading"]',
  );
  await expect(summary).toContainText("Challenge");
  await expect(summary).toContainText("Role");
  await expect(summary).toContainText("Solution");
  await expect(summary).toContainText("Outcome");
  await expect(summary).toContainText("about three seconds");

  const diagram = page.locator("article.prose figure.diagram img").first();
  await expect(diagram).toHaveAttribute(
    "src",
    "/images/projects/case-intake-automation/architecture.svg",
  );
  await expect(diagram).toHaveAttribute("alt", /Architecture diagram/);
  await expect
    .poll(() =>
      diagram.evaluate((image: HTMLImageElement) => image.naturalWidth),
    )
    .toBeGreaterThan(0);

  const related = page.locator('aside[aria-labelledby="related-work-heading"]');
  await expect(related).toBeVisible();
  await expect(
    related.locator('a[href="/projects/tree-markdown"]'),
  ).toBeVisible();
  await expect(
    related.locator('a[href="/projects/viz-dashboard"]'),
  ).toBeVisible();
  await expect(
    related.locator('a[href="/articles/mcp-before-you-trust-ai"]'),
  ).toBeVisible();

  await selectLanguage(page, "de");
  await expect(page.locator("#executive-summary-heading")).toHaveText(
    "Kurzüberblick",
  );
  await expect(page.locator("#related-work-heading")).toHaveText(
    "Weitere Arbeiten",
  );
  await expect(
    related.locator('a[href="/projects/tree-markdown"]'),
  ).toContainText("Verwandelt zerbrechliche");

  await page.goto("/projects/tree-markdown");
  await expect(
    page.locator("article.prose figure.diagram img"),
  ).toHaveAttribute("src", "/images/projects/tree-markdown/architecture.svg");
  await page.goto("/projects/viz-dashboard");
  await expect(
    page.locator("article.prose figure.diagram img"),
  ).toHaveAttribute("src", "/images/projects/viz-dashboard/architecture.svg");
});

test("sitemap lists canonical URLs without priority or changefreq", async ({
  request,
}) => {
  const response = await request.get("/sitemap.xml");
  expect(response.status()).toBe(200);
  const body = await response.text();
  expect(body).toContain("<loc>https://amanssur.com/cv</loc>");
  expect(body).toContain(
    "<loc>https://amanssur.com/projects/case-intake-automation</loc>",
  );
  expect(body).toContain(
    "<loc>https://amanssur.com/articles/mcp-before-you-trust-ai</loc>",
  );
  expect(body).not.toContain("<priority>");
  expect(body).not.toContain("<changefreq>");
  expect(body).toMatch(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
});
