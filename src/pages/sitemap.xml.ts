import type { APIRoute } from "astro";
import { getCollection } from "astro:content";
import { projectSlug, publishedProjects } from "../lib/content/projects";
import { articleKey, publishedArticles } from "../lib/content/articles";

export const prerender = true;

const SITE_URL = "https://amanssur.com";

type SitemapEntry = {
  path: string;
  lastmod?: string;
};

// No lastmod is emitted for pages without a reliable content date.
const STATIC_ENTRIES: SitemapEntry[] = [
  { path: "/" },
  { path: "/cv" },
  { path: "/projects" },
  { path: "/articles" },
];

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
  lines.push("  </url>");
  return lines.join("\n");
};

export const GET: APIRoute = async () => {
  const projects = publishedProjects(await getCollection("projects"));
  const articles = publishedArticles(await getCollection("articles"));

  const entries: SitemapEntry[] = [
    ...STATIC_ENTRIES,
    ...articles.map((entry) => ({
      path: `/articles/${articleKey(entry)}`,
      lastmod: formatDate(entry.data.updatedAt ?? entry.data.publishedAt),
    })),
    ...projects.map((entry) => ({
      path: `/projects/${projectSlug(entry)}`,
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
