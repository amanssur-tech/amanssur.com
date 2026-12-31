import { expect, test, type Page } from "@playwright/test";

const turnstileBaseURL =
  process.env.PLAYWRIGHT_TURNSTILE_BASE_URL ?? "http://127.0.0.1:4326";
type Lang = "en" | "de" | "fa-AF";
async function selectLanguage(page: Page, lang: Lang) {
  await page
    .locator('[data-langtoggle-root] button[aria-haspopup="listbox"]:visible')
    .first()
    .click();
  await page
    .locator(`[data-langtoggle-root] [role="option"][lang="${lang}"]:visible`)
    .first()
    .click();
  await expect(page.locator("html")).toHaveAttribute("lang", lang);
}
async function setup(page: Page, lang: Lang) {
  await page.setExtraHTTPHeaders({ "accept-language": lang });
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === "challenges.cloudflare.com") {
      return route.fulfill({
        contentType: "text/javascript",
        body: `window.turnstile={render(el,o){setTimeout(()=>o.callback('synthetic-token'),25);return 'mock'},reset(){},remove(){}}`,
      });
    }
    if (
      url.origin === new URL(turnstileBaseURL).origin &&
      route.request().method() === "GET"
    )
      return route.continue();
    return route.abort();
  });
  await page.goto(new URL("/#contact", turnstileBaseURL).href);
  await expect(page.locator("astro-island[ssr]")).toHaveCount(0);
  if ((await page.locator("html").getAttribute("lang")) !== lang)
    await selectLanguage(page, lang);
  const send = page.locator("#contact button[type=submit]");
  await expect(send).toBeEnabled();
  await send.click();
  await expect(page.locator("#firstName-error")).toBeVisible();
}
for (const target of ["de", "fa-AF"] as const) {
  test(`visible field errors follow English → ${target}`, async ({
    page,
    context,
  }) => {
    const fields = [
      "firstName",
      "lastName",
      "email",
      "reason",
      "message",
      "consent",
    ];
    const refs = await context.newPage();
    await setup(refs, target);
    const expected = await Promise.all(
      fields.map((f) => refs.locator(`#${f}-error`).innerText()),
    );
    await refs.close();
    await setup(page, "en");
    const actualBefore = await Promise.all(
      fields.map((f) => page.locator(`#${f}-error`).innerText()),
    );
    expect(actualBefore).not.toEqual(expected);
    await selectLanguage(page, target);
    const actualAfter = await Promise.all(
      fields.map((f) => page.locator(`#${f}-error`).innerText()),
    );
    expect(actualAfter).toEqual(expected);
  });
}

test("visible message counter follows language without editing", async ({
  page,
}) => {
  await setup(page, "en");
  await page.locator("#message").fill("a".repeat(900));
  const counter = page.locator("#message-counter");
  await expect(counter).toBeVisible();
  const en = await counter.innerText();
  await selectLanguage(page, "de");
  await expect(counter).toHaveText("900 / 1.000");
  await selectLanguage(page, "fa-AF");
  await expect(counter).not.toHaveText(en);
  await expect(counter).toContainText(
    new Intl.NumberFormat("fa-AF").format(900),
  );
  await expect(page.locator("#message")).toHaveValue("a".repeat(900));
  await selectLanguage(page, "en");
  await expect(counter).toHaveText(en);
});
