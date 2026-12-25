import type { APIRoute } from "astro";
import { getCollection } from "astro:content";
import {
  getProjectMeta,
  projectLocale,
  projectSlug,
} from "../content/projects/metadata";
import { articleKey, publishedArticles } from "../lib/articles";

export const prerender = true;

const SITE_URL = "https://amanssur.com";

type SitemapEntry = {
  path: string;
  lastmod?: string;
  changefreq?: string;
  priority?: string;
};

// Section indexes keep their publishing cadence; no lastmod is emitted for
// pages without a reliable content date.
const STATIC_ENTRIES: SitemapEntry[] = [
  { path: "/", changefreq: "weekly", priority: "1.0" },
  { path: "/cv", changefreq: "monthly", priority: "0.3" },
  { path: "/projects", changefreq: "weekly", priority: "0.8" },
  { path: "/articles", changefreq: "monthly", priority: "0.8" },
];

const CONTENT_DEFAULTS = {
  changefreq: "monthly",
  priority: "0.7",
};

const formatDate = (date: Date) => date.toISOString().slice(0, 10);

const escapeXml = (value: string) =>
  value.replace(/[<>&'"]/g, (character) => {
    switch (character) {
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case "&":
        return "&amp;";
      case "'":
        return "&apos;";
      case '"':
        return "&quot;";
      default:
        return character;
    }
  });

const renderEntry = (entry: SitemapEntry) => {
  const lines = [
    "  <url>",
    `    <loc>${escapeXml(`${SITE_URL}${entry.path}`)}</loc>`,
  ];
  if (entry.lastmod) lines.push(`    <lastmod>${entry.lastmod}</lastmod>`);
  if (entry.changefreq)
    lines.push(`    <changefreq>${entry.changefreq}</changefreq>`);
  if (entry.priority) lines.push(`    <priority>${entry.priority}</priority>`);
  lines.push("  </url>");
  return lines.join("\n");
};

export const GET: APIRoute = async () => {
  const projects = (await getCollection("projects"))
    .filter((entry) => projectLocale(entry) === "en")
    .filter((entry) => getProjectMeta(projectSlug(entry))?.published)
    .sort((left, right) =>
      (getProjectMeta(projectSlug(left))?.copy.en.title ?? "").localeCompare(
        getProjectMeta(projectSlug(right))?.copy.en.title ?? "",
      ),
    );
  const articles = publishedArticles(await getCollection("articles"));

  const entries: SitemapEntry[] = [
    ...STATIC_ENTRIES,
    ...articles.map((entry) => ({
      path: `/articles/${articleKey(entry)}`,
      lastmod: formatDate(entry.data.updatedAt ?? entry.data.publishedAt),
      ...CONTENT_DEFAULTS,
    })),
    ...projects.map((entry) => ({
      path: `/projects/${projectSlug(entry)}`,
      ...CONTENT_DEFAULTS,
    })),
  ];

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...entries.map(renderEntry),
    "</urlset>",
    "",
  ].join("\n");

  return new Response(xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
    },
  });
};
