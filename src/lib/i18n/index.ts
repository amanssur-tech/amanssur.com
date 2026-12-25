import en from "./en";
import de from "./de";
import faAF from "./fa-AF";
import type { Lang } from "./locale";
import type { TranslationSchema } from "./types";

export {
  LANGUAGE_CODES,
  LOCALE_DIR,
  OG_LOCALE,
  isLang,
  localeDir,
} from "./locale";
export type { Lang } from "./locale";
export type { TranslationSchema } from "./types";

export const translations: Record<Lang, TranslationSchema> = {
  en,
  de,
  "fa-AF": faAF,
};

/**
 * Wrapper/heading anchors used by the legal page. German keeps its existing
 * translated anchors, while the privacy wrapper provides a short stable target
 * for the Persian section whose generated heading slug is longer.
 */
export const LEGAL_ANCHORS: Record<
  Lang,
  { disclaimer: string; copyright: string; privacy: string }
> = {
  en: { disclaimer: "disclaimer", copyright: "copyright", privacy: "privacy" },
  de: {
    disclaimer: "haftungsausschluss",
    copyright: "urheberrecht",
    privacy: "datenschutz",
  },
  "fa-AF": {
    disclaimer: "سلب-مسئولیت",
    copyright: "حق-نشر",
    privacy: "حریم-خصوصی",
  },
};

export type ComponentKey = keyof TranslationSchema;

export const getProps = <K extends ComponentKey>(
  lang: Lang,
  key: K,
): TranslationSchema[K] => {
  return translations[lang][key];
};
