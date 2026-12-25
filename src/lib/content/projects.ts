import { projectMeta, type ProjectMeta } from "../../content/projects/metadata";

/**
 * Nested collection ids are "<slug>/<locale>" (for example
 * "case-intake-automation/en"). Keep the split in one place so metadata,
 * routes and sitemap URLs continue to use the public slug only.
 */
const PROJECT_ENTRY_RE = /^([^/]+)\/(en|de|fa-AF)$/;

export type ProjectLocale = "en" | "de" | "fa-AF";

function projectParts(entry: { id: string }): {
  slug: string;
  locale: ProjectLocale;
} {
  const id = entry.id.replace(/\.mdx?$/, "");
  const match = PROJECT_ENTRY_RE.exec(id);
  if (!match) {
    throw new Error(`Unexpected project content id: ${entry.id}`);
  }
  return {
    slug: match[1]!,
    locale: match[2] as ProjectLocale,
  };
}

export const projectSlug = (entry: { id: string }) => projectParts(entry).slug;

export const projectLocale = (entry: { id: string }) =>
  projectParts(entry).locale;

export const getProjectMeta = (slug: string): ProjectMeta | undefined =>
  projectMeta[slug];
