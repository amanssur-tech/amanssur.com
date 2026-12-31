import { LANGUAGE_CODES, OG_LOCALE, type Lang } from "./i18n/locale";

type PageMeta = {
  title: string;
  description: string;
  imageAlt: string;
};

/**
 * Updates the server-rendered document metadata after an in-place language
 * switch. BaseLayout serialises every supported language into #localized-meta
 * so hydrating a page never needs a second request just to rename the tab or
 * refresh a link preview.
 */
export function applyPageMetadata(lang: Lang): void {
  if (typeof document === "undefined") return;
  const source = document.getElementById("localized-meta");
  if (!source?.textContent) return;

  let localized: Record<string, PageMeta>;
  try {
    localized = JSON.parse(source.textContent) as Record<string, PageMeta>;
  } catch {
    return;
  }

  const meta = localized[lang];
  if (!meta) return;

  const setContent = (selector: string, value: string) => {
    const element = document.querySelector(selector);
    if (element) element.setAttribute("content", value);
  };

  document.title = meta.title;
  setContent('meta[name="description"]', meta.description);
  setContent('meta[name="language"]', lang);
  setContent('meta[property="og:title"]', meta.title);
  setContent('meta[property="og:description"]', meta.description);
  setContent('meta[property="og:image:alt"]', meta.imageAlt);
  setContent('meta[property="og:locale"]', OG_LOCALE[lang]);
  setContent('meta[name="twitter:title"]', meta.title);
  setContent('meta[name="twitter:description"]', meta.description);
  setContent('meta[name="twitter:image:alt"]', meta.imageAlt);

  const alternateLocales = LANGUAGE_CODES.filter((code) => code !== lang).map(
    (code) => OG_LOCALE[code],
  );
  document
    .querySelectorAll('meta[property="og:locale:alternate"]')
    .forEach((element, index) => {
      const locale = alternateLocales[index];
      if (locale) element.setAttribute("content", locale);
    });
}
