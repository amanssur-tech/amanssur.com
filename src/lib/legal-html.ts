import { renderAnchored } from "./markdown";
import type { Lang } from "./i18n";
import LEGAL_EN from "../content/legal/en.md?raw";
import LEGAL_DE from "../content/legal/de.md?raw";
import LEGAL_FA from "../content/legal/fa-AF.md?raw";

// One source document per language holds the disclaimer, copyright and privacy
// sections. Split before rendering so the existing wrappers, anchor ids and
// styles remain unchanged.
const PRIVACY_MARKER = "\n<!-- legal:privacy -->\n";

function splitLegal(source: string): { disclaimer: string; privacy: string } {
  const index = source.indexOf(PRIVACY_MARKER);
  if (index === -1 || source.indexOf(PRIVACY_MARKER, index + 1) !== -1) {
    throw new Error("Legal markdown must contain exactly one privacy marker");
  }
  return {
    disclaimer: source.slice(0, index),
    privacy: source.slice(index + PRIVACY_MARKER.length),
  };
}

const legalByLang: Record<Lang, { disclaimer: string; privacy: string }> = {
  en: splitLegal(LEGAL_EN as string),
  de: splitLegal(LEGAL_DE as string),
  "fa-AF": splitLegal(LEGAL_FA as string),
};

// Server-side only. The legal page renders every language variant once and
// passes the HTML into the island, so markdown-it never enters the client.
export type LocalizedHtml = Record<Lang, string>;

export const disclaimerHtml: LocalizedHtml = {
  en: renderAnchored(legalByLang.en.disclaimer),
  de: renderAnchored(legalByLang.de.disclaimer),
  "fa-AF": renderAnchored(legalByLang["fa-AF"].disclaimer),
};

export const privacyHtml: LocalizedHtml = {
  en: renderAnchored(legalByLang.en.privacy),
  de: renderAnchored(legalByLang.de.privacy),
  "fa-AF": renderAnchored(legalByLang["fa-AF"].privacy),
};
