import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

// Bodies only. All metadata lives in ./projects.ts, so every language file has
// the same shape and there is one place to edit titles, descriptions and tags.
const projects = defineCollection({
  loader: glob({ pattern: "*.md", base: "./src/content/projects" }),
});
const projectsDe = defineCollection({
  loader: glob({ pattern: "*.md", base: "./src/content/projectsDe" }),
});
const projectsFaAf = defineCollection({
  loader: glob({ pattern: "*.md", base: "./src/content/projectsFaAf" }),
});

// Articles carry their metadata in frontmatter: a piece is written once, in one
// language, and never translated, so there is no second copy to keep in sync
// the way there is for projects.
const articles = defineCollection({
  loader: glob({ pattern: "*.md", base: "./src/content/articles" }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    // ISO 639-1 (or a BCP 47 tag) of the language the piece is written in.
    // Required: defaulting to "en" silently publishes a German piece as English.
    // Only the UI around an article is localized, never the article itself.
    lang: z
      .string()
      .regex(
        /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/,
        'Use a language code such as "en", "de" or "fa"',
      ),
    publishedAt: z.coerce.date(),
    updatedAt: z.coerce.date().optional(),
    tags: z.array(z.string()).default([]),
    cover: z.string().optional(),
    published: z.boolean().default(false),
  }),
});

export const collections = {
  projects,
  projectsDe,
  projectsFaAf,
  articles,
};
