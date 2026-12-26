import { expect, test, type Page } from "@playwright/test";

const turnstileBaseURL =
  process.env.PLAYWRIGHT_TURNSTILE_BASE_URL ?? "http://127.0.0.1:4326";
const turnstileStub = `
window.turnstile = {
  render(_element, options) {
    window.__turnstileRenders = (window.__turnstileRenders || 0) + 1;
    options.callback("test-token");
    return "test-widget";
  },
  reset() {},
  remove() {},
};
`;
const contactIds = [
  "firstName",
  "lastName",
  "email",
  "phone",
  "company",
  "website",
  "reason",
  "message",
  "consent",
];

async function expectContactFieldsVisible(page: Page): Promise<void> {
  for (const id of contactIds) {
    await expect(page.locator(`#${id}`), id).toBeVisible();
  }
}

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

async function fillContactForm(page: Page): Promise<void> {
  await page.locator("#firstName").fill("Ada");
  await page.locator("#lastName").fill("Lovelace");
  await page.locator("#email").fill("ada@example.org");
  await page.locator("#reason").selectOption("collaboration");
  await page
    .locator("#message")
    .fill("A test message that should survive a verification retry.");
  await page.locator("#consent").check();
}

test("contact form fields stay visible and fit on a phone viewport", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.locator("#contact").scrollIntoViewIfNeeded();
  await expectContactFieldsVisible(page);

  // Retry: the first interaction can land before the Svelte listener attaches.
  await expect(async () => {
    await page.locator("#reason").selectOption("other");
    await expect(page.locator("#subject")).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 10_000 });

  await expectNoHorizontalOverflow(page);
});

test("contact form stays usable in RTL on a phone viewport", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const origin = new URL(page.url()).origin;
  await context.addCookies([{ name: "lang", value: "fa-AF", url: origin }]);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "fa-AF");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");

  await page.locator("#contact").scrollIntoViewIfNeeded();
  await expectContactFieldsVisible(page);
  await expectNoHorizontalOverflow(page);
});

test("missing Turnstile key shows feedback and never enables submit", async ({
  page,
}) => {
  await page.goto("/");
  await page.locator("#contact").scrollIntoViewIfNeeded();

  const error = page.locator("#turnstile-error");
  await expect(error).toBeVisible({ timeout: 15_000 });
  await expect(error.getByRole("button")).toHaveCount(0);
  await expect(page.locator('button[type="submit"]')).toBeDisabled();

  await fillContactForm(page);
  await expect(page.locator("#firstName")).toHaveValue("Ada");
  await expect(page.locator("#email")).toHaveValue("ada@example.org");
  await expect(page.locator("#message")).toHaveValue(
    "A test message that should survive a verification retry.",
  );
  await expect(page.locator("#consent")).toBeChecked();
  await expect(page.locator('button[type="submit"]')).toBeDisabled();
});

test.describe("configured Turnstile", () => {
  test.use({ baseURL: turnstileBaseURL });

  test("Turnstile failure can be retried and recovers", async ({ page }) => {
    let scriptRequests = 0;
    await page.route("https://challenges.cloudflare.com/**", async (route) => {
      scriptRequests += 1;
      if (scriptRequests === 1) return route.abort();
      return route.fulfill({
        status: 200,
        contentType: "application/javascript",
        body: turnstileStub,
      });
    });

    await page.goto("/");
    await page.locator("#contact").scrollIntoViewIfNeeded();
    const error = page.locator("#turnstile-error");
    await expect(error).toBeVisible({ timeout: 15_000 });
    const retry = error.getByRole("button");
    await expect(retry).toBeVisible();
    await expect(page.locator('button[type="submit"]')).toBeDisabled();

    await fillContactForm(page);
    await retry.click();

    await expect(
      page.locator('input[name="cf-turnstile-response"]'),
    ).toHaveValue("test-token");
    await expect(error).toBeHidden();
    await expect(page.locator('button[type="submit"]')).toBeEnabled();
    expect(scriptRequests).toBe(2);

    await expect(page.locator("#firstName")).toHaveValue("Ada");
    await expect(page.locator("#email")).toHaveValue("ada@example.org");
    await expect(page.locator("#message")).toHaveValue(
      "A test message that should survive a verification retry.",
    );
    await expect(page.locator("#consent")).toBeChecked();
  });

  test("contact input survives a failed submission", async ({ page }) => {
    await page.route("https://challenges.cloudflare.com/**", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/javascript",
        body: turnstileStub,
      }),
    );
    await page.route("**/api/contact", (route) =>
      route.fulfill({
        status: 502,
        contentType: "text/plain",
        body: "Test delivery failure",
      }),
    );

    await page.goto("/");
    await page.locator("#contact").scrollIntoViewIfNeeded();
    await fillContactForm(page);
    const submit = page.locator('button[type="submit"]');
    await expect(submit).toBeEnabled({ timeout: 15_000 });
    await submit.click();

    await expect(page.locator("#contact-error")).toContainText(
      "Test delivery failure",
    );
    await expect(page.locator("#firstName")).toHaveValue("Ada");
    await expect(page.locator("#lastName")).toHaveValue("Lovelace");
    await expect(page.locator("#email")).toHaveValue("ada@example.org");
    await expect(page.locator("#message")).toHaveValue(
      "A test message that should survive a verification retry.",
    );
    await expect(page.locator("#consent")).toBeChecked();
  });
});
