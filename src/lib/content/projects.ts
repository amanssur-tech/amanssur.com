import { projectMeta, type ProjectMeta } from "../../content/projects/metadata";
import { isLang, type Lang } from "../i18n/locale";

export type ProjectLocale = Lang;

function projectParts(entry: { id: string }): {
  slug: string;
  locale: ProjectLocale;
} {
  const id = entry.id.replace(/\.mdx?$/, "");
  const [slug, locale, ...rest] = id.split("/");
  if (!slug || rest.length > 0 || !isLang(locale)) {
    throw new Error(`Unexpected project content id: ${entry.id}`);
  }
  return { slug, locale };
}

export const projectSlug = (entry: { id: string }) => projectParts(entry).slug;

export const projectLocale = (entry: { id: string }) =>
  projectParts(entry).locale;

export const getProjectMeta = (slug: string): ProjectMeta | undefined =>
  projectMeta[slug];

/**
 * Projects publish once from their English entry, with metadata supplying both
 * the publication flag and the stable list order.
 */
export const publishedProjects = <Entry extends { id: string }>(
  entries: readonly Entry[],
): Entry[] => {
  const titleFor = (entry: { id: string }) =>
    getProjectMeta(projectSlug(entry))?.copy.en.title ?? "";

  return entries
    .filter(
      (entry) =>
        projectLocale(entry) === "en" &&
        getProjectMeta(projectSlug(entry))?.published === true,
    )
    .sort((left, right) => titleFor(left).localeCompare(titleFor(right)));
};

export type ProjectLocaleEntries<Entry> = Record<
  ProjectLocale,
  Entry | undefined
>;

/**
 * Detail routes need every localized body for one slug; one pass keeps the
 * locale lookups from diverging as routes change.
 */
export const projectEntriesFor = <Entry extends { id: string }>(
  entries: readonly Entry[],
  slug: string,
): ProjectLocaleEntries<Entry> => {
  const found: ProjectLocaleEntries<Entry> = {
    en: undefined,
    de: undefined,
    "fa-AF": undefined,
  };

  for (const entry of entries) {
    const parts = projectParts(entry);
    if (parts.slug !== slug || found[parts.locale]) continue;
    found[parts.locale] = entry;
  }

  return found;
};
