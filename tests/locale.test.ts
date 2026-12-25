import assert from "node:assert/strict";
import test from "node:test";
import {
  LANGUAGE_CODES,
  LEGAL_ANCHORS,
  LOCALE_DIR,
  OG_LOCALE,
  getProps,
  localeDir,
  translations,
} from "../src/lib/i18n";
import {
  detectLangFromHeader,
  normalizeLang,
  resolveLang,
} from "../src/lib/i18n/lang";
import { formatArticleDate, languageName } from "../src/lib/articles";
import { parseAndValidate } from "../src/lib/contact/schema";

type Dict = Record<string, unknown>;

function keyPaths(value: unknown, prefix = ""): string[] {
  if (Array.isArray(value) || value === null || typeof value !== "object") {
    return [prefix];
  }
  return Object.entries(value as Dict).flatMap(([key, child]) =>
    keyPaths(child, prefix ? `${prefix}.${key}` : key),
  );
}

function formData(overrides: Record<string, string> = {}): FormData {
  const body = new FormData();
  const values: Record<string, string> = {
    firstName: "Ada",
    lastName: "Lovelace",
    email: "ada@example.org",
    phone: "",
    company: "",
    website: "",
    message: "Hello there, I would like to talk about a project.",
    reason: "collaboration",
    lang: "en",
    consent: "on",
    contactGuard: "",
    ...overrides,
  };
  for (const [key, value] of Object.entries(values)) body.set(key, value);
  return body;
}

test("all locale dictionaries expose the same keys", () => {
  const baseline = keyPaths(translations.en).sort();
  for (const code of LANGUAGE_CODES) {
    assert.deepEqual(keyPaths(translations[code]).sort(), baseline, code);
  }
  assert.equal(localeDir("fa-AF"), "rtl");
  assert.equal(LOCALE_DIR.de, "ltr");
  assert.equal(OG_LOCALE["fa-AF"], "fa_AF");
  assert.equal(OG_LOCALE.en, "en_US");
  assert.equal(OG_LOCALE.de, "de_DE");
});

test("Persian labels are inclusive and localized copy is populated", () => {
  assert.equal(languageName("fa-AF", "en"), "Persian");
  assert.equal(languageName("fa-AF", "de"), "Persisch");
  assert.equal(languageName("fa-AF", "fa-AF"), "فارسی");
  assert.equal(languageName("prs", "en"), "Persian");
  assert.equal(languageName("fa", "en"), "Persian");
  assert.match(getProps("fa-AF", "navlinks").about.name, /^درباره/);
  assert.equal(getProps("de", "seo").caseStudy, "Fallstudie");
  assert.match(
    getProps("fa-AF", "meta").description,
    /انجنیر راه‌حل‌های تخنیکی/,
  );
  assert.match(getProps("fa-AF", "contact").autoreply.regards, /احترام/);
  assert.equal(LEGAL_ANCHORS["fa-AF"].privacy, "حریم-خصوصی");
});

test("language picker has a localized accessible name", () => {
  assert.equal(getProps("en", "ui").language, "Language");
  assert.equal(getProps("de", "ui").language, "Sprache");
  assert.equal(getProps("fa-AF", "ui").language, "زبان");
});

test("Persian dates use the Afghan locale in UTC", () => {
  const date = new Date("2026-12-08T00:00:00Z");
  assert.equal(formatArticleDate(date, "fa-AF"), "۱۷ قوس ۱۴۰۵");
  assert.equal(formatArticleDate(date, "en", "short"), "Dec 8, 2026");
});

test("language tags normalize Persian aliases and weights", () => {
  for (const tag of ["fa", "fa-AF", "fa-ir", "prs", "prs-AF", "pes"]) {
    assert.equal(normalizeLang(tag), "fa-AF", tag);
  }
  for (const tag of [
    "fa-Cyrl",
    "fa-Cyrl-TJ",
    "fa-Latn",
    "prs-Cyrl",
    "tg",
    "tg-TJ",
    "tg-Cyrl",
    "tg-Latn",
  ]) {
    assert.equal(normalizeLang(tag), null, tag);
  }
  assert.equal(normalizeLang("fa-Arab"), "fa-AF");
  assert.equal(normalizeLang("fa-Arab-IR"), "fa-AF");
  // Region-only fa defaults to Arabic script in BCP 47; Tajik is `tg`, whose
  // default script is Cyrillic. Explicit Perso-Arabic Tajik is readable.
  assert.equal(normalizeLang("fa-TJ"), "fa-AF");
  assert.equal(normalizeLang("tg-Arab"), "fa-AF");
  assert.equal(normalizeLang("tg-Arab-TJ"), "fa-AF");
  assert.equal(normalizeLang("de-AT"), "de");
  assert.equal(normalizeLang("de-CH"), "de");
  assert.equal(normalizeLang("en-GB"), "en");
  assert.equal(normalizeLang("fr"), null);

  assert.equal(detectLangFromHeader("fa-AF,en;q=0.8"), "fa-AF");
  assert.equal(detectLangFromHeader("fa"), "fa-AF");
  assert.equal(detectLangFromHeader("fa-IR,fa;q=0.9"), "fa-AF");
  assert.equal(detectLangFromHeader("prs,en;q=0.5"), "fa-AF");
  assert.equal(detectLangFromHeader("fr-FR,de;q=0.8,en;q=0.5"), "de");
  assert.equal(detectLangFromHeader("fr,fa;q=0.7,de;q=0.6"), "fa-AF");
  assert.equal(detectLangFromHeader("de-DE;q=0.8,fa-IR;q=0.9"), "fa-AF");
  assert.equal(detectLangFromHeader("fa-AF;q=0.8,de-DE;q=0.9"), "de");
  assert.equal(detectLangFromHeader("fa;q=0,en;q=0.5"), null);
  assert.equal(detectLangFromHeader("fr,es;q=0.8"), null);

  // English is only the fallback; it is never a header match, even first.
  assert.equal(detectLangFromHeader("en-US,en;q=0.9"), null);
  assert.equal(detectLangFromHeader("en-US,en;q=0.9,fa;q=0.8"), "fa-AF");
  assert.equal(detectLangFromHeader("en-GB,en;q=0.9,de-AT;q=0.5"), "de");

  assert.equal(detectLangFromHeader("de-AT,de;q=0.9"), "de");
  assert.equal(detectLangFromHeader("de-CH,fr;q=0.9"), "de");
  assert.equal(detectLangFromHeader("fr-CH,de-CH;q=0.7"), "de");
  assert.equal(detectLangFromHeader("fa-Arab"), "fa-AF");
  assert.equal(detectLangFromHeader("fa-Arab-IR,fa;q=0.9"), "fa-AF");
  assert.equal(detectLangFromHeader("prs-AF"), "fa-AF");
  assert.equal(detectLangFromHeader("pes"), "fa-AF");
  assert.equal(detectLangFromHeader("fa-TJ"), "fa-AF");
  assert.equal(detectLangFromHeader("fa-Cyrl"), null);
  assert.equal(detectLangFromHeader("fa-Latn"), null);
  assert.equal(detectLangFromHeader("prs-Cyrl"), null);
  assert.equal(detectLangFromHeader("tg"), null);
  assert.equal(detectLangFromHeader("tg-TJ,de;q=0.5"), "de");
  assert.equal(detectLangFromHeader("tg-Arab"), "fa-AF");
  assert.equal(detectLangFromHeader("tg-Arab-TJ,de;q=0.5"), "fa-AF");
  assert.equal(detectLangFromHeader("tg-TJ,tg-Arab;q=0.8"), "fa-AF");
  assert.equal(detectLangFromHeader("fr-FR,fa-Cyrl;q=0.9,de;q=0.5"), "de");
});

test("an explicit language cookie beats browser preferences", () => {
  type Cookies = NonNullable<Parameters<typeof resolveLang>[0]["cookies"]>;
  const cookies = {
    get: () => ({ value: "fa-AF" }),
  } as unknown as Cookies;
  assert.equal(
    resolveLang({ cookies, acceptLanguage: "de-DE,de;q=0.9" }),
    "fa-AF",
  );
  const invalid = {
    get: () => ({ value: "fa" }),
  } as unknown as Cookies;
  assert.equal(
    resolveLang({ cookies: invalid, acceptLanguage: "de-DE,de;q=0.9" }),
    "fa-AF",
  );
  const empty = {
    get: () => ({ value: "xx" }),
  } as unknown as Cookies;
  assert.equal(
    resolveLang({ cookies: empty, acceptLanguage: "fr, fa-IR;q=0.8" }),
    "fa-AF",
  );
  const english = {
    get: () => ({ value: "en" }),
  } as unknown as Cookies;
  assert.equal(
    resolveLang({ cookies: english, acceptLanguage: "fa-AF,de;q=0.8" }),
    "en",
  );
  const cyrillic = {
    get: () => ({ value: "fa-Cyrl" }),
  } as unknown as Cookies;
  assert.equal(
    resolveLang({ cookies: cyrillic, acceptLanguage: "de-AT" }),
    "de",
  );
});

test("contact validation accepts the canonical Persian locale only", () => {
  assert.equal(parseAndValidate(formData({ lang: "fa-AF" })).lang, "fa-AF");
  assert.throws(() => parseAndValidate(formData({ lang: "fa-IR" })));
  assert.throws(() => parseAndValidate(formData({ lang: "prs" })));
});
