// Supported locale codes and their presentation metadata; translation copy stays
// in the per-language dictionaries.
export const LANGUAGE_CODES = ["en", "de", "fa-AF"] as const;
export type Lang = (typeof LANGUAGE_CODES)[number];

/** Text direction used for the page and for direction-aware localized chrome. */
export const LOCALE_DIR: Record<Lang, "ltr" | "rtl"> = {
  en: "ltr",
  de: "ltr",
  "fa-AF": "rtl",
};

/** Open Graph uses underscores where BCP 47 uses hyphens. */
export const OG_LOCALE: Record<Lang, string> = {
  en: "en_US",
  de: "de_DE",
  "fa-AF": "fa_AF",
};

export const isLang = (value: unknown): value is Lang =>
  typeof value === "string" &&
  (LANGUAGE_CODES as readonly string[]).includes(value);

export const localeDir = (lang: Lang): "ltr" | "rtl" => LOCALE_DIR[lang];
