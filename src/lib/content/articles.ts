import type { CollectionEntry } from "astro:content";

/**
 * Helpers for the articles collection. Articles are written once, in one
 * language, and never translated: the markdown, the title and the description
 * are the author's own words. Only the UI around them is localized.
 */

export type ArticleEntry = CollectionEntry<"articles">;

const KEY_RE = /\.mdx?$/;

/** Content ids are slugs for the glob loader; normalise one that still carries
 *  the markdown extension so it matches the slug the routes compare against. */
export const articleKey = (entry: { id: string }) =>
  entry.id.replace(KEY_RE, "");

/** Newest first; drafts never reach the list. */
export const publishedArticles = (entries: ArticleEntry[]) =>
  entries
    .filter((entry) => entry.data.published)
    .sort(
      (a, b) => b.data.publishedAt.getTime() - a.data.publishedAt.getTime(),
    );

/** Rounded up so even a short piece shows a minute; never zero. */
export const readingMinutes = (body?: string) => {
  const words = (body ?? "").trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words / 220));
};

/** Formatted in the reader's UI language, not the article's. The overview card
 *  uses the abbreviated month: at three columns the full month makes the
 *  dateline wrap on any card that also carries a language pill. Dates are
 *  calendar dates (parsed as UTC midnight), so they must be formatted in UTC:
 *  otherwise a reader west of UTC sees the previous day. */
export const formatArticleDate = (
  date: Date,
  uiLang: string,
  style: "long" | "short" = "long",
) =>
  new Intl.DateTimeFormat(uiLang, {
    day: "numeric",
    month: style,
    year: "numeric",
    timeZone: "UTC",
  }).format(date);

/** The language the article is written in, named in the reader's UI language.
 *  Persian/Dari variants share the inclusive `Persian`/`Persisch`/`فارسی` label
 *  rather than surfacing regional or ISO 639-3 names such as "Dari". */
export const languageName = (code: string, uiLang: string) => {
  const normalized = code.trim().toLowerCase();
  const displayCode =
    normalized === "prs" || normalized === "fa" || normalized.startsWith("fa-")
      ? "fa"
      : code;
  try {
    return (
      new Intl.DisplayNames([uiLang], { type: "language" }).of(displayCode) ??
      code.toUpperCase()
    );
  } catch {
    return code.toUpperCase();
  }
};
