import type { CollectionEntry } from "astro:content";
import {
  articleKey,
  readingMinutes,
  type ArticleEntry,
} from "./content/articles";
import { projectSlug } from "./content/projects";

/**
 * Summaries are what the list surfaces (home, /articles, /projects) hand to the
 * hydrated island. A CollectionEntry carries the whole markdown body, and Astro
 * serialises every prop into the page, so passing entries meant shipping the
 * full text of every article to every visitor, whether they opened it or not.
 *
 * The detail routes still receive the complete entry; only the lists get these.
 */

export type ArticleSummary = {
  slug: string;
  title: string;
  description: string;
  lang: string;
  published: boolean;
  /** ISO string; the card only ever formats it */
  publishedAt: string;
  tags: string[];
  cover: string | undefined;
  /** computed here because the body no longer reaches the client */
  minutes: number;
};

export const articleSummary = (entry: ArticleEntry): ArticleSummary => ({
  slug: articleKey(entry),
  title: entry.data.title,
  description: entry.data.description,
  lang: entry.data.lang,
  published: entry.data.published,
  publishedAt: entry.data.publishedAt.toISOString(),
  tags: entry.data.tags,
  cover: entry.data.cover,
  minutes: readingMinutes(entry.body),
});

export type RelatedArticleSummary = Pick<
  ArticleSummary,
  "slug" | "title" | "description" | "lang"
>;

export const relatedArticleSummary = (
  entry: ArticleEntry,
): RelatedArticleSummary => ({
  slug: articleKey(entry),
  title: entry.data.title,
  description: entry.data.description,
  lang: entry.data.lang,
});

export type ProjectSummary = {
  slug: string;
};

export const projectSummary = (
  entry: CollectionEntry<"projects">,
): ProjectSummary => ({
  slug: projectSlug(entry),
});
