import { renderAnchored } from './markdown';
import type { Lang } from './i18n';
import LEGAL_EN from '../content/legal.md?raw';
import LEGAL_DE from '../content/legal-de.md?raw';
import PRIVACY_EN from '../content/privacy.md?raw';
import PRIVACY_DE from '../content/privacy-de.md?raw';

// Server-side only. The legal page renders both language variants once and
// passes the HTML into the island, so markdown-it never enters the client.
export type LocalizedHtml = Record<Lang, string>;

export const disclaimerHtml: LocalizedHtml = {
  en: renderAnchored(LEGAL_EN as string),
  de: renderAnchored(LEGAL_DE as string),
};

export const privacyHtml: LocalizedHtml = {
  en: renderAnchored(PRIVACY_EN as string),
  de: renderAnchored(PRIVACY_DE as string),
};
