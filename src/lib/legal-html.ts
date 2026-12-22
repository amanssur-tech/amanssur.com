import { renderAnchored } from "./markdown";
import type { Lang } from "./i18n";
import LEGAL_EN from "../content/legal.md?raw";
import LEGAL_DE from "../content/legal-de.md?raw";
import LEGAL_FA from "../content/legal-fa-AF.md?raw";
import PRIVACY_EN from "../content/privacy.md?raw";
import PRIVACY_DE from "../content/privacy-de.md?raw";
import PRIVACY_FA from "../content/privacy-fa-AF.md?raw";

// Server-side only. The legal page renders every language variant once and
// passes the HTML into the island, so markdown-it never enters the client.
export type LocalizedHtml = Record<Lang, string>;

export const disclaimerHtml: LocalizedHtml = {
  en: renderAnchored(LEGAL_EN as string),
  de: renderAnchored(LEGAL_DE as string),
  "fa-AF": renderAnchored(LEGAL_FA as string),
};

export const privacyHtml: LocalizedHtml = {
  en: renderAnchored(PRIVACY_EN as string),
  de: renderAnchored(PRIVACY_DE as string),
  "fa-AF": renderAnchored(PRIVACY_FA as string),
};
