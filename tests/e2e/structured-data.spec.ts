import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";

type Lang = "en" | "de" | "fa-AF";
type StructuredNode = {
  id: string | null;
  data: Record<string, unknown>;
};

const routes = [
  "/",
  "/projects",
  "/projects/case-intake-automation",
  "/projects/tree-markdown",
  "/projects/viz-dashboard",
  "/articles",
  "/articles/mcp-before-you-trust-ai",
  "/cv",
  "/legal",
];

async function selectLanguage(page: Page, code: Lang): Promise<void> {
  const toggle = page
    .locator('[data-langtoggle-root] button[aria-haspopup="listbox"]:visible')
    .first();
  const options = page.locator(
    '[data-langtoggle-root] [role="option"]:visible',
  );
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

async function structuredDataFromDom(page: Page): Promise<StructuredNode[]> {
  return page
    .locator('script[type="application/ld+json"]')
    .evaluateAll((nodes) =>
      nodes.map((node) => ({
        id: node.getAttribute("id"),
        data: JSON.parse(node.textContent ?? "") as Record<string, unknown>,
      })),
    );
}

function parseStructuredDataFromHtml(html: string): StructuredNode[] {
  const nodes: StructuredNode[] = [];
  for (const match of html.matchAll(
    /<script\b([^>]*)>([\s\S]*?)<\/script>/gi,
  )) {
    const attributes = match[1] ?? "";
    if (!/\btype=["']application\/ld\+json["']/i.test(attributes)) continue;
    const id = attributes.match(/\bid=["']([^"']+)["']/i)?.[1] ?? null;
    nodes.push({
      id,
      data: JSON.parse(match[2] ?? "") as Record<string, unknown>,
    });
  }
  return nodes;
}

async function freshSsrStructuredData(
  request: APIRequestContext,
  route: string,
  lang: Lang,
): Promise<StructuredNode[]> {
  const response = await request.get(route, {
    headers: { "Accept-Language": lang },
  });
  expect(response.status(), route).toBe(200);
  return parseStructuredDataFromHtml(await response.text());
}

for (const route of routes) {
  test(`localized structured data matches fresh SSR after switches on ${route}`, async ({
    page,
    request,
  }) => {
    await page.goto(route);
    const navigationCount = await page.evaluate(
      () => performance.getEntriesByType("navigation").length,
    );
    const scriptCount = await page
      .locator('script[type="application/ld+json"]')
      .count();

    expect(await structuredDataFromDom(page)).toEqual(
      await freshSsrStructuredData(request, route, "en"),
    );

    for (const lang of ["de", "fa-AF", "en"] as const) {
      await selectLanguage(page, lang);
      expect(await structuredDataFromDom(page), lang).toEqual(
        await freshSsrStructuredData(request, route, lang),
      );
      expect(
        await page.locator('script[type="application/ld+json"]').count(),
        lang,
      ).toBe(scriptCount);
    }

    expect(
      await page.evaluate(
        () => performance.getEntriesByType("navigation").length,
      ),
    ).toBe(navigationCount);
  });
}

test("article BlogPosting keeps its authored language, dates and graph references", async ({
  page,
}) => {
  await page.goto("/articles/mcp-before-you-trust-ai");
  const before = await structuredDataFromDom(page);
  const blogBefore = before.find(
    (node) => node.data["@type"] === "BlogPosting",
  );
  expect(blogBefore).toBeTruthy();
  expect(blogBefore!.data.inLanguage).toBe("en");
  expect(blogBefore!.data.headline).toBe(
    "MCP: Before You Trust AI With Your Business Systems",
  );
  expect(blogBefore!.data.datePublished).toEqual(expect.any(String));
  expect(blogBefore!.data.author).toEqual({
    "@id": "https://amanssur.com/#person",
  });

  await selectLanguage(page, "de");
  await selectLanguage(page, "fa-AF");
  const after = await structuredDataFromDom(page);
  expect(after).toHaveLength(before.length);
  const blogAfter = after.find((node) => node.data["@type"] === "BlogPosting");
  expect(blogAfter).toEqual(blogBefore);
  const pageAfter = after.find((node) => node.data["@type"] === "WebPage");
  expect(pageAfter?.data.url).toBe(
    "https://amanssur.com/articles/mcp-before-you-trust-ai",
  );
  expect(
    after.find((node) => node.data["@type"] === "Person")?.data["@id"],
  ).toBe("https://amanssur.com/#person");
});

test("missing localized structured-data payload leaves the graph intact and switching working", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/projects/case-intake-automation");
  const before = await structuredDataFromDom(page);

  await page.evaluate(() => {
    document.getElementById("localized-structured-data")?.remove();
  });
  await selectLanguage(page, "de");

  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  await expect(page).toHaveTitle(
    "Case-Intake und Routing-Automation | Projekte | Amanullah Manssur",
  );
  expect(await structuredDataFromDom(page)).toEqual(before);
  expect(errors).toEqual([]);
});

test("malformed or failed localized structured-data payload is rejected atomically", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/projects/case-intake-automation");
  const before = await structuredDataFromDom(page);

  await page.evaluate(() => {
    const source = document.getElementById("localized-structured-data");
    if (!source?.textContent) throw new Error("missing payload");
    const payload = JSON.parse(source.textContent) as Record<
      string,
      Record<string, unknown>
    >;
    const german = payload.de;
    if (!german) throw new Error("missing German variant");
    const invalidId = Object.keys(german).find((id) => id !== "ld-person");
    if (!invalidId) throw new Error("missing node");
    german[invalidId] = null;
    source.textContent = JSON.stringify(payload);
  });
  await selectLanguage(page, "de");

  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  expect(await structuredDataFromDom(page)).toEqual(before);

  await page.reload();
  const germanGraph = await structuredDataFromDom(page);
  await page.evaluate(() => {
    const source = document.getElementById("localized-structured-data");
    if (source) source.textContent = "{not-json";
  });
  await selectLanguage(page, "fa-AF");

  await expect(page.locator("html")).toHaveAttribute("lang", "fa-AF");
  expect(await structuredDataFromDom(page)).toEqual(germanGraph);
  expect(errors).toEqual([]);
});

test("repeated switches and reloads keep structured data equal to fresh SSR", async ({
  page,
  request,
}) => {
  const route = "/projects/case-intake-automation";
  await page.goto(route);
  for (const lang of ["de", "fa-AF", "en", "fa-AF", "de", "en"] as const) {
    await selectLanguage(page, lang);
    expect(await structuredDataFromDom(page), lang).toEqual(
      await freshSsrStructuredData(request, route, lang),
    );
  }
  await page.reload();
  expect(await structuredDataFromDom(page)).toEqual(
    await freshSsrStructuredData(request, route, "en"),
  );
});

test("language switching keeps the contact form present", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#contact")).toBeVisible();
  await selectLanguage(page, "de");
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  await expect(page.locator("#contact")).toBeVisible();
  await expect(page.locator("#contact #firstName")).toBeVisible();
});

test.describe("structured data without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("SSR renders localized structured data without hydration", async ({
    page,
    context,
    baseURL,
    request,
  }) => {
    const route = "/projects/case-intake-automation";
    await context.addCookies([{ name: "lang", value: "de", url: baseURL! }]);
    const response = await request.get(route, {
      headers: { "Accept-Language": "de" },
    });
    expect(response.status()).toBe(200);
    const ssr = parseStructuredDataFromHtml(await response.text());
    await page.goto(route);
    const rendered = parseStructuredDataFromHtml(await page.content());
    expect(rendered).toEqual(ssr);
    const pageNode = rendered.find((node) => node.data["@type"] === "WebPage");
    expect(pageNode?.data.inLanguage).toBe("de");
    const person = rendered.find((node) => node.data["@type"] === "Person");
    expect(person?.data.description).toMatch(/Solutions Engineer/);
  });
});
